import { ITransactionGateway } from '../../use-cases/ports/ITransactionGateway.js';
import { Transaction } from '../../domain/entities/Transaction.js';
import { CircuitBreaker } from '../resilience/CircuitBreaker.js';

/**
 * Decorator que envolve qualquer implementação de ITransactionGateway
 * com a proteção do Circuit Breaker.
 *
 * Padrão: Decorator (GoF) — transparente para o Use Case, que continua
 * dependendo apenas da abstração ITransactionGateway.
 *
 * Quando o circuito está OPEN, a chamada é rejeitada imediatamente
 * com CircuitBreakerError (fail-fast), sem chegar ao gateway real.
 */
export class CircuitBreakerTransactionGateway implements ITransactionGateway {
  constructor(
    private readonly innerGateway: ITransactionGateway,
    private readonly circuitBreaker: CircuitBreaker
  ) {}

  public async authorize(transaction: Transaction, signal?: AbortSignal): Promise<void> {
    return this.circuitBreaker.execute(() =>
      this.innerGateway.authorize(transaction, signal)
    );
  }

  public async confirm(transactionId: string, signal?: AbortSignal): Promise<void> {
    return this.circuitBreaker.execute(() =>
      this.innerGateway.confirm(transactionId, signal)
    );
  }

  public async voidTransaction(transactionId: string, signal?: AbortSignal): Promise<void> {
    return this.circuitBreaker.execute(() =>
      this.innerGateway.voidTransaction(transactionId, signal)
    );
  }
}
