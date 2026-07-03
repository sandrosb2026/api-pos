import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuthorizeTransactionUseCase } from './AuthorizeTransactionUseCase.js';
import { ITransactionGateway } from './ports/ITransactionGateway.js';
import { ITransactionRepository } from './ports/ITransactionRepository.js';

describe('AuthorizeTransactionUseCase', () => {
  let mockGateway: ITransactionGateway;
  let mockRepository: ITransactionRepository;
  let useCase: AuthorizeTransactionUseCase;

  beforeEach(() => {
    mockGateway = {
      authorize: vi.fn().mockResolvedValue(undefined),
      confirm: vi.fn(),
      voidTransaction: vi.fn(),
    };

    mockRepository = {
      save: vi.fn().mockResolvedValue(true),
      updateStatus: vi.fn(),
      findByKey: vi.fn().mockResolvedValue(null),
      findById: vi.fn(),
      connect: vi.fn(),
      disconnect: vi.fn()
    };

    useCase = new AuthorizeTransactionUseCase(mockGateway, mockRepository);
  });

  it('deve autorizar uma nova transação e salvar no repositório', async () => {
    const input = {
      nsu: '1234',
      amount: 50.0,
      terminalId: 'T-1'
    };

    const output = await useCase.execute(input);

    expect(output.nsu).toBe('1234');
    expect(output.amount).toBe(50.0);
    expect(output.terminalId).toBe('T-1');
    expect(output.transactionId).toBeDefined();

    expect(mockRepository.findByKey).toHaveBeenCalledWith('T-1', '1234');
    expect(mockGateway.authorize).toHaveBeenCalled();
    expect(mockRepository.save).toHaveBeenCalled();
  });

  it('deve retornar idempotência se a transação já existir (findByKey)', async () => {
    const existing = {
      transactionId: 'uuid-existente',
      terminalId: 'T-1',
      nsu: '1234',
      status: 'AUTHORIZED'
    };

    mockRepository.findByKey = vi.fn().mockResolvedValue(existing);

    const input = {
      nsu: '1234',
      amount: 50.0,
      terminalId: 'T-1'
    };

    const output = await useCase.execute(input);

    expect(output.transactionId).toBe('uuid-existente');
    expect(mockGateway.authorize).not.toHaveBeenCalled();
    expect(mockRepository.save).not.toHaveBeenCalled();
  });

  it('deve retornar registro de race condition se save retornar false', async () => {
    mockRepository.save = vi.fn().mockResolvedValue(false);
    mockRepository.findByKey = vi.fn()
      .mockResolvedValueOnce(null) // primeira checagem
      .mockResolvedValueOnce({
        transactionId: 'race-uuid',
        terminalId: 'T-1',
        nsu: '1234',
        status: 'AUTHORIZED'
      }); // checagem após corrida

    const input = {
      nsu: '1234',
      amount: 50.0,
      terminalId: 'T-1'
    };

    const output = await useCase.execute(input);

    expect(output.transactionId).toBe('race-uuid');
    expect(mockGateway.authorize).toHaveBeenCalled();
    expect(mockRepository.save).toHaveBeenCalled();
  });
});
