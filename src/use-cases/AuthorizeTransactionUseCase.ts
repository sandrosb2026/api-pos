import crypto from 'crypto';
import { Transaction } from '../domain/entities/Transaction.js';
import { ITransactionGateway } from './ports/ITransactionGateway.js';
import { ITransactionRepository } from './ports/ITransactionRepository.js';

export interface AuthorizeTransactionInput {
  nsu: string;
  amount: number;
  terminalId: string;
}

export interface AuthorizeTransactionOutput {
  nsu: string;
  amount: number;
  terminalId: string;
  transactionId: string;
}

export class AuthorizeTransactionUseCase {
  constructor(
    private transactionGateway: ITransactionGateway,
    private transactionRepository: ITransactionRepository
  ) {}

  public async execute(input: AuthorizeTransactionInput, signal?: AbortSignal): Promise<AuthorizeTransactionOutput> {
    // 1. Verificar idempotência no repositório (cache/BD)
    const existingRecord = await this.transactionRepository.findByKey(input.terminalId, input.nsu);
    if (existingRecord) {
      return {
        nsu: input.nsu,
        amount: input.amount,
        terminalId: input.terminalId,
        transactionId: existingRecord.transactionId
      };
    }

    // 2. Criar entidade de domínio e validar dados
    // Aqui geramos o ID na nossa aplicação
    const transactionId = crypto.randomUUID();
    const transaction = Transaction.create({
      nsu: input.nsu,
      amount: input.amount,
      terminalId: input.terminalId,
      transactionId: transactionId
    });

    // 3. Comunicar com a API externa através do Gateway (Porta)
    // Se a API externa suportar idempotência, podemos passar nosso ID.
    // O mock atual apenas retorna o ID fake, mas podemos ignorá-lo 
    // ou passar o transactionId para ele se a porta for alterada depois.
    await this.transactionGateway.authorize(transaction, signal);

    // 4. Persistir o registro atomicamente (para evitar race conditions com concorrência)
    const saved = await this.transactionRepository.save({
      transactionId: transactionId,
      terminalId: input.terminalId,
      nsu: input.nsu,
      status: 'AUTHORIZED'
    });

    if (!saved) {
      // Se não salvou (retornou false), significa que outra instância "ganhou" a corrida 
      // e salvou primeiro. Retornamos o registro do outro processamento.
      const raceExistingRecord = await this.transactionRepository.findByKey(input.terminalId, input.nsu);
      if (raceExistingRecord) {
        return {
          nsu: input.nsu,
          amount: input.amount,
          terminalId: input.terminalId,
          transactionId: raceExistingRecord.transactionId
        };
      }
    }

    // 5. Atualiza (neste caso já passamos na criação) e retorna
    // A entidade já foi instanciada com o transactionId
    return {
      nsu: transaction.nsu,
      amount: transaction.amount,
      terminalId: transaction.terminalId,
      transactionId: transactionId
    };
  }
}
