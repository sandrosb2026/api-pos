// ⚠️ dotenv DEVE ser o primeiro a rodar, antes de qualquer import que leia process.env
import dotenv from 'dotenv';
dotenv.config();

import './tracing.js'; // Inicializa OpenTelemetry
import { MockTransactionGateway } from './frameworks-drivers/gateways/MockTransactionGateway.js';
import { CircuitBreakerTransactionGateway } from './frameworks-drivers/gateways/CircuitBreakerTransactionGateway.js';
import { CircuitBreaker } from './frameworks-drivers/resilience/CircuitBreaker.js';
import { RedisTransactionRepository } from './frameworks-drivers/persistence/RedisTransactionRepository.js';
import { AuthorizeTransactionUseCase } from './use-cases/AuthorizeTransactionUseCase.js';
import { ConfirmTransactionUseCase } from './use-cases/ConfirmTransactionUseCase.js';
import { VoidTransactionUseCase } from './use-cases/VoidTransactionUseCase.js';
import { AuthorizeTransactionController } from './interface-adapters/controllers/AuthorizeTransactionController.js';
import { ConfirmTransactionController } from './interface-adapters/controllers/ConfirmTransactionController.js';
import { VoidTransactionController } from './interface-adapters/controllers/VoidTransactionController.js';
import { createTransactionRouter } from './frameworks-drivers/http/express/routes/transactionRoutes.js';
import { createExpressApp } from './frameworks-drivers/http/express/app.js';
import { logger } from './frameworks-drivers/logger/Logger.js';

const PORT = process.env.PORT || 3000;

async function start() {
  logger.info('Iniciando API ASA-POS...');

  // 1. Instanciação dos componentes (Injeção de Dependência manual - SOLID / Clean Arch)
  const innerGateway = new MockTransactionGateway();
  const circuitBreaker = new CircuitBreaker({ name: 'TransactionGateway', logger });
  const transactionGateway = new CircuitBreakerTransactionGateway(innerGateway, circuitBreaker);

  const transactionRepository = new RedisTransactionRepository();
  await transactionRepository.connect();

  const authorizeUseCase = new AuthorizeTransactionUseCase(transactionGateway, transactionRepository);
  const authorizeController = new AuthorizeTransactionController(authorizeUseCase);

  const confirmUseCase = new ConfirmTransactionUseCase(transactionGateway, transactionRepository);
  const confirmController = new ConfirmTransactionController(confirmUseCase);

  const voidUseCase = new VoidTransactionUseCase(transactionGateway, transactionRepository);
  const voidController = new VoidTransactionController(voidUseCase);

  // 2. Configuração do HTTP Express
  const transactionRouter = createTransactionRouter(authorizeController, confirmController, voidController);
  const app = createExpressApp(transactionRouter);

  // 3. Inicialização do servidor HTTP
  const server = app.listen(PORT, () => {
    logger.info(`[START] Servidor rodando na porta ${PORT} no modo [${process.env.NODE_ENV}]`);
  });

  // 4. Graceful Shutdown (Melhor prática para execução em containers / PODs)
  const shutdown = (signal: string) => {
    logger.info(`Recebido sinal ${signal}. Fechando conexões do servidor...`);
    server.close(async () => {
      logger.info('Servidor HTTP encerrado com sucesso. Desconectando repositórios...');
      await transactionRepository.disconnect();
      logger.info('Finalizando processo.');
      process.exit(0);
    });

    // Forçar encerramento após timeout de segurança (ex: 10 segundos)
    setTimeout(() => {
      logger.error('Timeout de segurança atingido. Forçando encerramento.');
      process.exit(1);
    }, 10000);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((err) => {
  logger.error(err, 'Erro fatal durante a inicialização');
  process.exit(1);
});
