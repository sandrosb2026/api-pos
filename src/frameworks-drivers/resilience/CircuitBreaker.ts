import { logger as defaultLogger } from '../logger/Logger.js';
import { CircuitBreakerError } from './CircuitBreakerError.js';
import { BulkheadError } from './BulkheadError.js';

// ─── Estados do Circuit Breaker ───────────────────────────────────────────────
export enum CircuitState {
  /** ✅ Requisições passam normalmente. Falhas consecutivas são contadas. */
  CLOSED = 'CLOSED',

  /** 🔴 Rejeita IMEDIATAMENTE com CircuitBreakerError. Nenhuma chamada chega ao gateway. */
  OPEN = 'OPEN',

  /** 🟡 Permite 1 chamada de teste. Se OK → CLOSED. Se falha → OPEN. */
  HALF_OPEN = 'HALF_OPEN'
}

// ─── Configuração ─────────────────────────────────────────────────────────────
export interface CircuitBreakerOptions {
  /** Nome do circuito (para logs). */
  name: string;

  /** Número de falhas consecutivas para abrir o circuito. Default: 5 */
  failureThreshold?: number;

  /** Tempo (ms) que o circuito permanece OPEN antes de testar recovery. Default: 30000 */
  resetTimeoutMs?: number;

  /** Número máximo de requisições concorrentes permitidas simultaneamente. Default: 50 */
  maxConcurrentRequests?: number;

  /** Logger Pino (ou compatível). Default: logger global da aplicação */
  logger?: typeof defaultLogger;
}

// ─── Implementação ────────────────────────────────────────────────────────────
export class CircuitBreaker {
  private state: CircuitState = CircuitState.CLOSED;
  private consecutiveFailures = 0;
  private lastFailureTime = 0;
  private inflightRequests = 0;

  private readonly name: string;
  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;
  private readonly maxConcurrentRequests: number;
  private readonly log: typeof defaultLogger;

  constructor(options: CircuitBreakerOptions) {
    this.name = options.name;
    this.log = options.logger ?? defaultLogger;

    // Leitura de env vars com fallback para opções do construtor e defaults
    const envThreshold = Number(process.env.CB_FAILURE_THRESHOLD);
    this.failureThreshold = Number.isFinite(envThreshold) && envThreshold > 0
      ? envThreshold
      : (options.failureThreshold ?? 5);

    const envResetMs = Number(process.env.CB_RESET_TIMEOUT_MS);
    this.resetTimeoutMs = Number.isFinite(envResetMs) && envResetMs > 0
      ? envResetMs
      : (options.resetTimeoutMs ?? 30_000);

    const envMaxConcurrent = Number(process.env.CB_MAX_CONCURRENT_REQUESTS);
    this.maxConcurrentRequests = Number.isFinite(envMaxConcurrent) && envMaxConcurrent > 0
      ? envMaxConcurrent
      : (options.maxConcurrentRequests ?? 50);

    this.log.info({
      circuitBreaker: this.name,
      failureThreshold: this.failureThreshold,
      resetTimeoutMs: this.resetTimeoutMs,
      maxConcurrentRequests: this.maxConcurrentRequests
    }, `[CB-INIT] Circuit Breaker [${this.name}] inicializado.`);
  }

  // ─── API Pública ──────────────────────────────────────────────────────────

  /**
   * Envolve uma operação assíncrona com a lógica do Circuit Breaker.
   * - CLOSED: executa normalmente; conta falhas consecutivas.
   * - OPEN: rejeita imediatamente com CircuitBreakerError.
   * - HALF_OPEN: permite 1 chamada de teste para verificar recovery.
   */
  public async execute<T>(fn: () => Promise<T>): Promise<T> {
    // 1. Bulkhead (Limite de Concorrência)
    if (this.inflightRequests >= this.maxConcurrentRequests) {
      this.log.warn({ circuitBreaker: this.name, inflightRequests: this.inflightRequests }, 'Bulkhead rejeitou requisição.');
      throw new BulkheadError(
        `Bulkhead [${this.name}]: Limite de ${this.maxConcurrentRequests} requisições simultâneas excedido.`
      );
    }

    // 2. Avalia se deve fazer transição OPEN → HALF_OPEN
    if (this.state === CircuitState.OPEN) {
      if (this.shouldAttemptReset()) {
        this.transitionTo(CircuitState.HALF_OPEN);
      } else {
        throw new CircuitBreakerError(
          `Circuit Breaker [${this.name}] está OPEN. Rejeitando chamada para fail-fast.`
        );
      }
    }

    // 3. Tenta executar a operação (estados CLOSED ou HALF_OPEN)
    this.inflightRequests++;
    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    } finally {
      this.inflightRequests--;
    }
  }

  /** Retorna o estado atual do Circuit Breaker (útil para health checks). */
  public getState(): CircuitState {
    return this.state;
  }

  // ─── Lógica Interna ───────────────────────────────────────────────────────

  private onSuccess(): void {
    if (this.state === CircuitState.HALF_OPEN) {
      // Chamada de teste bem-sucedida → circuito se recupera
      this.consecutiveFailures = 0;
      this.transitionTo(CircuitState.CLOSED);
    } else {
      // Em CLOSED, sucesso reseta o contador de falhas
      this.consecutiveFailures = 0;
    }
  }

  private onFailure(): void {
    this.consecutiveFailures++;
    this.lastFailureTime = Date.now();

    if (this.state === CircuitState.HALF_OPEN) {
      // Chamada de teste falhou → volta para OPEN
      this.transitionTo(CircuitState.OPEN);
    } else if (this.consecutiveFailures >= this.failureThreshold) {
      // Em CLOSED, atingiu o threshold → abre o circuito
      this.transitionTo(CircuitState.OPEN);
    }
  }

  /** Verifica se o tempo de reset expirou e podemos tentar uma chamada de teste. */
  private shouldAttemptReset(): boolean {
    return Date.now() - this.lastFailureTime >= this.resetTimeoutMs;
  }

  /** Transiciona o estado e loga a mudança. */
  private transitionTo(newState: CircuitState): void {
    const previousState = this.state;
    this.state = newState;

    const logData = {
      circuitBreaker: this.name,
      from: previousState,
      to: newState,
      consecutiveFailures: this.consecutiveFailures
    };

    if (newState === CircuitState.OPEN) {
      this.log.warn(logData, `[CB-OPEN] Circuit Breaker [${this.name}]: ${previousState} -> OPEN`);
    } else if (newState === CircuitState.HALF_OPEN) {
      this.log.info(logData, `[CB-HALF_OPEN] Circuit Breaker [${this.name}]: OPEN -> HALF_OPEN (testando recovery)`);
    } else {
      this.log.info(logData, `[CB-CLOSED] Circuit Breaker [${this.name}]: ${previousState} -> CLOSED (recuperado)`);
    }
  }
}
