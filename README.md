# ASA POS - Orquestrador de Transações

O ASA POS é uma API orquestradora desenvolvida em Node.js e TypeScript com o objetivo de intermediar transações de POS (Point of Sale) seguindo rigorosos padrões de engenharia de software: **Clean Architecture** e **SOLID**. 

O foco deste serviço não é apenas rotear tráfego, mas sim garantir altíssima **resiliência, idempotência e observabilidade**, protegendo a nossa infraestrutura e o ecossistema externo de anomalias (lentidões e degradações da rede).

---

## 🚀 Como Rodar o Projeto

### Requisitos
- Node.js versão 20+
- Redis (para gerenciar idempotência entre instâncias)

### Instalação

```bash
# 1. Instalar as dependências
npm install

# 2. Subir o Redis via Docker (necessário para controle de idempotência)
docker run -d --name asa-redis -p 6379:6379 redis:alpine

# 3. Configurar o arquivo de variáveis de ambiente
cp .env.example .env

# 4. Rodar a bateria completa de Testes Unitários
npm run test

# 5. Iniciar o servidor em ambiente de desenvolvimento
npm run dev
```

---

## 🛡️ Padrões de Resiliência Implementados

Dado que esta API atua como um "Gatekeeper" conectando terminais de POS a adquirentes externas financeiras, implementamos uma tríade de proteção: **Timeout**, **Circuit Breaker** e **Bulkhead**.

### 1. Timeouts nas Chamadas Externas
Nenhuma requisição na nossa API fica "pendurada" infinitamente. 
- **Middlewares AbortSignal:** Usamos o padrão `AbortController` atrelado ao ciclo de vida da requisição HTTP (`express`).
- Se a requisição atingir o limite estipulado (ex: 5 segundos), o sinal de aborto propaga-se de cima a baixo, desde a camada de rotas até o **Gateway**, interrompendo sumariamente requisições de IO em andamento.
- **Resultado:** A API responde com **HTTP 504 Gateway Timeout**.

### 2. Limite de Concorrência (Bulkhead)
Para impedir que uma dependência externa repentinamente lenta enfileire todas as requisições e esgote os recursos locais do nosso servidor (threads do libuv, file descriptors, memória, CPU, e pool de conexões do banco de dados), implementamos o **padrão Bulkhead**.
- Estipulamos um número máximo de requisições concorrentes permitidas que podem cruzar o Gateway de uma vez (ex: `maxConcurrentRequests = 50`).
- **Como protege os recursos:** Se atingirmos o teto de conexões em andamento com a API parceira, não colocamos as novas requisições em uma fila de espera (isso causaria estouro de memória e *thread starvation*).
- **Fail Fast:** Ao invés disso, a requisição é negada instantaneamente na entrada do controller com um erro `BulkheadError`.
- **Resultado da API:** O cliente recebe **HTTP 429 Too Many Requests**.

### 3. Circuit Breaker
Para falhar rápido e dar tempo da adquirente externa respirar quando estiver sofrendo instabilidades.
- **Como o circuito Abre (OPEN):** O circuito monitora o volume absoluto de falhas e timeouts nas integrações de rede através de uma janela. Se um limite sequencial de falhas contínuas for atingido (ex: `failureThreshold = 5`), a chave de proteção "desarma".
- **Comportamento quando Aberto:** A API paralisa imediatamente **todas** as requisições a esse Gateway específico. Nem a CPU, nem a rede perdem tempo tentando resolver o impossível. A requisição retorna, em frações de milissegundo, um **HTTP 503 Service Unavailable**.
- **Como o circuito Fecha (CLOSED):** Após uma janela de tempo de resfriamento (`resetTimeoutMs`, ex: 30 segundos), o circuito transita para `HALF_OPEN`. Ele deixa **uma** única requisição cobaia passar. Se der certo, ele desarma a proteção (`CLOSED`), julgando a dependência saudável novamente. Se a cobaia falhar, ele retorna a travar a API em estado `OPEN` por mais 30 segundos.

```mermaid
stateDiagram-v2
    [*] --> CLOSED: Inicialização
    CLOSED --> OPEN: Atingiu limite de falhas
    OPEN --> HALF_OPEN: Timeout de resfriamento expirou
    HALF_OPEN --> OPEN: Requisição cobaia falhou
    HALF_OPEN --> CLOSED: Requisição cobaia teve sucesso
    
    state CLOSED {
        direction LR
        A1[Tráfego Livre] --> B1(Falha)
        A1 --> C1(Sucesso)
    }
    
    state OPEN {
        direction LR
        A2[Requisição Bloqueada] --> B2(Erro 503 Imediato)
    }
    
    state HALF_OPEN {
        direction LR
        A3[Requisição Cobaia] --> B3(Sucesso ou Falha)
    }
```

---

## 🚫 Prevenção contra "Retry Storms"

Um dos maiores problemas no design de integrações financeiras é quando a adquirente recobra suas forças e, imediatamente, todos os milhares de PDVs retentam as compras falhadas ao mesmo tempo (ataque de negação de serviço não intencional).

- **Jitter e Backoff recomendados no cliente:** Os clientes (terminais POS) devem seguir políticas de *backoff exponencial* e não tentar reconectar todos instantaneamente.
- **Como evitamos no lado do Servidor:** Como os requests passam pelo mecanismo duplo de proteção (**Bulkhead** e **Circuit Breaker**), a recuperação de tráfego ocorre de maneira natural. Quando o CB volta ao estado de `HALF_OPEN` e subsequentemente de `CLOSED`, uma tempestade de requisições em massa engasgaria no Gargalo imposto pelo nosso Bulkhead, bloqueando as conexões mortíferas com **429 Too Many Requests**, agindo como um "para-quedas" na carga de requisições.

---

## 🏗️ Clean Architecture e Design
Toda a nossa base está estruturada garantindo baixo acoplamento:
- **Camada de Domínio (`src/domain`):** Contém puramente lógicas estritas e agnósticas a tecnologia (como validação de transações).
- **Casos de Uso (`src/use-cases`):** Orquestram o negócio via "Portas" (`ITransactionGateway`, `ITransactionRepository`), abstraindo de onde vêm os dados.
- **Adaptadores e Gateways (`src/frameworks-drivers` & `src/interface-adapters`):** O Express (Controllers), o Redis e os Circuit Breakers residem nas extremidades, interligando a infraestrutura pesada ao núcleo limpo do sistema.

Todos os métodos de mutação (`/confirm`, `/void`, `/authorize`) operam sob os princípios de Idempotência baseadas em NSU e TerminalID, garantindo que reconexões naturais na rede não gerem transações repetidas em duplicidade no faturamento.

```mermaid
sequenceDiagram
    participant POS as Terminal POS
    participant API as ASA POS API
    participant Cache as Redis (Repositório)
    participant Gateway as Adquirente Externa
    
    POS->>API: POST /authorize (NSU: 123, Terminal: T-1)
    API->>Cache: Busca Transação (Chave: T-1:123)
    
    alt Registro Encontrado (Idempotência)
        Cache-->>API: Retorna Transação Existente
        API-->>POS: HTTP 200 (Sem acionar Gateway)
    else Registro Não Encontrado
        API->>Gateway: Autorizar Transação
        Gateway-->>API: Sucesso (Retorna ID Gateway)
        API->>Cache: Salva Nova Transação (Atomic)
        API-->>POS: HTTP 200 (Dados da Transação)
    end
```
