export interface TransactionRecord {
  transactionId: string;
  terminalId: string;
  nsu: string;
  status: 'AUTHORIZED' | 'CONFIRMED' | 'VOIDED';
}

export interface ITransactionRepository {
  /**
   * Busca um registro por chave de idempotência (terminalId, nsu).
   */
  findByKey(terminalId: string, nsu: string): Promise<TransactionRecord | null>;

  /**
   * Busca um registro pelo seu ID gerado internamente.
   */
  findByTransactionId(transactionId: string): Promise<TransactionRecord | null>;

  /**
   * Salva um registro atomicamente usando a chave de idempotência e a chave do transactionId.
   * Retorna true se o registro foi salvo (novo), false se já existia (race condition).
   */
  save(record: TransactionRecord): Promise<boolean>;

  /**
   * Atualiza o status de uma transação.
   */
  updateStatus(transactionId: string, status: 'AUTHORIZED' | 'CONFIRMED' | 'VOIDED'): Promise<void>;
}
