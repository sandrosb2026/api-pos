import { ITransactionGateway } from './ports/ITransactionGateway.js';
import { ITransactionRepository } from './ports/ITransactionRepository.js';
import { TransactionNotFoundError } from './errors/TransactionNotFoundError.js';

export interface ConfirmTransactionInput {
  transactionId: string;
}

export class ConfirmTransactionUseCase {
  constructor(
    private transactionGateway: ITransactionGateway,
    private transactionRepository: ITransactionRepository
  ) {}

  public async execute(input: ConfirmTransactionInput, signal?: AbortSignal): Promise<void> {
    // 1. Busca a transação no repositório
    const transaction = await this.transactionRepository.findByTransactionId(input.transactionId);
    
    // 2. Se não existir, a transação nunca foi autorizada
    if (!transaction) {
      throw new TransactionNotFoundError(input.transactionId);
    }

    // 3. Idempotência: Se já estiver confirmada, não faz nada (no-op)
    if (transaction.status === 'CONFIRMED') {
      return;
    }

    // 4. Chama o gateway externo para confirmar (protegido por circuit breaker e signal)
    await this.transactionGateway.confirm(input.transactionId, signal);

    // 5. Atualiza o status no repositório
    await this.transactionRepository.updateStatus(input.transactionId, 'CONFIRMED');
  }
}
