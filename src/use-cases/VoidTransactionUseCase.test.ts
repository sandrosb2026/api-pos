import { describe, it, expect, vi, beforeEach } from 'vitest';
import { VoidTransactionUseCase } from './VoidTransactionUseCase.js';
import { ITransactionGateway } from './ports/ITransactionGateway.js';
import { ITransactionRepository } from './ports/ITransactionRepository.js';
import { TransactionNotFoundError } from './errors/TransactionNotFoundError.js';

describe('VoidTransactionUseCase', () => {
  let mockGateway: ITransactionGateway;
  let mockRepository: ITransactionRepository;
  let useCase: VoidTransactionUseCase;

  beforeEach(() => {
    mockGateway = {
      authorize: vi.fn(),
      confirm: vi.fn(),
      voidTransaction: vi.fn().mockResolvedValue(undefined),
    };

    mockRepository = {
      save: vi.fn(),
      updateStatus: vi.fn().mockResolvedValue(true),
      findByKey: vi.fn(),
      findByTransactionId: vi.fn(),
      connect: vi.fn(),
      disconnect: vi.fn()
    };

    useCase = new VoidTransactionUseCase(mockGateway, mockRepository);
  });

  it('deve desfazer por transactionId (Forma A)', async () => {
    mockRepository.findByTransactionId = vi.fn().mockResolvedValue({
      transactionId: '123',
      status: 'AUTHORIZED'
    });

    await useCase.execute({ transactionId: '123' });

    expect(mockRepository.findByTransactionId).toHaveBeenCalledWith('123');
    expect(mockGateway.voidTransaction).toHaveBeenCalledWith('123', undefined);
    expect(mockRepository.updateStatus).toHaveBeenCalledWith('123', 'VOIDED');
  });

  it('deve desfazer por nsu e terminalId (Forma B)', async () => {
    mockRepository.findByKey = vi.fn().mockResolvedValue({
      transactionId: 'abc',
      status: 'AUTHORIZED'
    });

    await useCase.execute({ nsu: '123', terminalId: 'T-1' });

    expect(mockRepository.findByKey).toHaveBeenCalledWith('T-1', '123');
    expect(mockGateway.voidTransaction).toHaveBeenCalledWith('abc', undefined);
    expect(mockRepository.updateStatus).toHaveBeenCalledWith('abc', 'VOIDED');
  });

  it('deve retornar idempotência se a transação já estiver VOIDED', async () => {
    mockRepository.findByTransactionId = vi.fn().mockResolvedValue({
      transactionId: '123',
      status: 'VOIDED'
    });

    await useCase.execute({ transactionId: '123' });

    expect(mockGateway.voidTransaction).not.toHaveBeenCalled();
    expect(mockRepository.updateStatus).not.toHaveBeenCalled();
  });

  it('deve lançar erro se a transação não for encontrada (Forma B)', async () => {
    mockRepository.findByKey = vi.fn().mockResolvedValue(null);

    await expect(useCase.execute({ nsu: '123', terminalId: 'T-1' })).rejects.toThrow(TransactionNotFoundError);
  });
});
