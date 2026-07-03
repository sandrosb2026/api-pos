import { describe, it, expect } from 'vitest';
import { Transaction } from './Transaction.js';

describe('Transaction Entity', () => {
  it('deve criar uma transação com os dados informados', () => {
    const data = {
      terminalId: 'T-100',
      nsu: '999999',
      amount: 150.50
    };

    const transaction = Transaction.create(data);

    expect(transaction.terminalId).toBe(data.terminalId);
    expect(transaction.nsu).toBe(data.nsu);
    expect(transaction.amount).toBe(data.amount);
    expect(transaction.transactionId).toBeUndefined();
  });

  it('deve associar um transactionId via authorize', () => {
    const transaction = Transaction.create({
      terminalId: 'T-1',
      nsu: '123',
      amount: 100
    });

    transaction.authorize('id-gerado-123');
    expect(transaction.transactionId).toBe('id-gerado-123');
  });

  it('deve lançar erro se o nsu for vazio', () => {
    expect(() => {
      Transaction.create({ terminalId: 'T-1', nsu: '', amount: 100 });
    }).toThrow('O campo NSU é obrigatório.');
  });

  it('deve lançar erro se o amount for menor ou igual a zero', () => {
    expect(() => {
      Transaction.create({ terminalId: 'T-1', nsu: '123', amount: 0 });
    }).toThrow('O valor da transação deve ser maior que zero.');
  });

  it('deve lançar erro se o terminalId for vazio', () => {
    expect(() => {
      Transaction.create({ terminalId: '  ', nsu: '123', amount: 100 });
    }).toThrow('O campo Terminal ID é obrigatório.');
  });
});
