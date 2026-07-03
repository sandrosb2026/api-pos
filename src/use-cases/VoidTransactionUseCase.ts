import { ITransactionGateway } from './ports/ITransactionGateway.js';
import { ITransactionRepository, TransactionRecord } from './ports/ITransactionRepository.js';
import { TransactionNotFoundError } from './errors/TransactionNotFoundError.js';

export interface VoidTransactionInput {
  transactionId?: string;
  nsu?: string;
  terminalId?: string;
}

export class VoidTransactionUseCase {
  constructor(
    private transactionGateway: ITransactionGateway,
    private transactionRepository: ITransactionRepository
  ) {}

  public async execute(input: VoidTransactionInput, signal?: AbortSignal): Promise<void> {
    let transaction: TransactionRecord | null = null;

    // 1. Busca a transação pelo transactionId ou pela chave (terminalId + nsu)
    if (input.transactionId) {
      transaction = await this.transactionRepository.findByTransactionId(input.transactionId);
    } else if (input.terminalId && input.nsu) {
      transaction = await this.transactionRepository.findByKey(input.terminalId, input.nsu);
    }

    // 2. Se não existir, falha pois não há o que cancelar
    if (!transaction) {
      throw new TransactionNotFoundError(input.transactionId || `${input.terminalId}-${input.nsu}`);
    }

    // 3. Idempotência: Se já estiver cancelada, não faz nada (no-op)
    if (transaction.status === 'VOIDED') {
      return;
    }

    // 4. Chama o gateway externo para cancelar (protegido por circuit breaker, bulkhead e signal)
    await this.transactionGateway.voidTransaction(transaction.transactionId, signal);

    // 5. Atualiza o status no repositório para VOIDED
    await this.transactionRepository.updateStatus(transaction.transactionId, 'VOIDED');
  }
}
