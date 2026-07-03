import { Transaction } from '../../domain/entities/Transaction.js';

export interface ITransactionGateway {
  authorize(transaction: Transaction, signal?: AbortSignal): Promise<void>;
  confirm(transactionId: string, signal?: AbortSignal): Promise<void>;
  voidTransaction(transactionId: string, signal?: AbortSignal): Promise<void>;
}
