import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ConfirmTransactionUseCase } from './ConfirmTransactionUseCase.js';
import { ITransactionGateway } from './ports/ITransactionGateway.js';
import { ITransactionRepository } from './ports/ITransactionRepository.js';
import { TransactionNotFoundError } from './errors/TransactionNotFoundError.js';

describe('ConfirmTransactionUseCase', () => {
  let mockGateway: ITransactionGateway;
  let mockRepository: ITransactionRepository;
  let useCase: ConfirmTransactionUseCase;

  beforeEach(() => {
    mockGateway = {
      authorize: vi.fn(),
      confirm: vi.fn().mockResolvedValue(undefined),
      voidTransaction: vi.fn(),
    };

    mockRepository = {
      save: vi.fn(),
      updateStatus: vi.fn().mockResolvedValue(true),
      findByKey: vi.fn(),
      findByTransactionId: vi.fn(),
      connect: vi.fn(),
      disconnect: vi.fn()
    };

    useCase = new ConfirmTransactionUseCase(mockGateway, mockRepository);
  });

  it('deve confirmar uma transação existente', async () => {
    mockRepository.findByTransactionId = vi.fn().mockResolvedValue({
      transactionId: '123',
      status: 'AUTHORIZED'
    });

    await useCase.execute({ transactionId: '123' });

    expect(mockRepository.findByTransactionId).toHaveBeenCalledWith('123');
    expect(mockGateway.confirm).toHaveBeenCalledWith('123', undefined);
    expect(mockRepository.updateStatus).toHaveBeenCalledWith('123', 'CONFIRMED');
  });

  it('deve retornar idempotência se a transação já estiver CONFIRMED', async () => {
    mockRepository.findByTransactionId = vi.fn().mockResolvedValue({
      transactionId: '123',
      status: 'CONFIRMED'
    });

    await useCase.execute({ transactionId: '123' });

    expect(mockGateway.confirm).not.toHaveBeenCalled();
    expect(mockRepository.updateStatus).not.toHaveBeenCalled();
  });

  it('deve lançar TransactionNotFoundError se a transação não existir', async () => {
    mockRepository.findByTransactionId = vi.fn().mockResolvedValue(null);

    await expect(useCase.execute({ transactionId: '123' })).rejects.toThrow(TransactionNotFoundError);
  });
});
