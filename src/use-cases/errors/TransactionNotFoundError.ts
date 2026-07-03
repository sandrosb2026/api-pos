export class TransactionNotFoundError extends Error {
  constructor(transactionId: string) {
    super(`Transação não encontrada: ${transactionId}`);
    this.name = 'TransactionNotFoundError';
  }
}
