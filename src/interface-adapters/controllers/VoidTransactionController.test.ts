import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { VoidTransactionController } from './VoidTransactionController.js';
import { VoidTransactionUseCase } from '../../use-cases/VoidTransactionUseCase.js';
import { TransactionNotFoundError } from '../../use-cases/errors/TransactionNotFoundError.js';

describe('VoidTransactionController', () => {
  let app: express.Express;
  let mockUseCase: VoidTransactionUseCase;

  beforeEach(() => {
    mockUseCase = {
      execute: vi.fn()
    } as unknown as VoidTransactionUseCase;

    const controller = new VoidTransactionController(mockUseCase);
    
    app = express();
    app.use(express.json());
    app.post('/void', (req, res, next) => {
      req.headers['x-timestamp'] = Date.now().toString();
      controller.handle(req, res).catch(next);
    });
  });

  it('deve retornar 400 se o payload não casar com nenhuma forma', async () => {
    const res = await request(app)
      .post('/void')
      .send({ nsu: '123' }); // falta terminalId

    expect(res.status).toBe(400);
    expect(mockUseCase.execute).not.toHaveBeenCalled();
  });

  it('deve retornar 204 com Forma A (transactionId)', async () => {
    (mockUseCase.execute as any).mockResolvedValue(undefined);

    const res = await request(app)
      .post('/void')
      .send({ transactionId: 'uuid-123' });

    expect(res.status).toBe(204);
    expect(mockUseCase.execute).toHaveBeenCalledWith({ transactionId: 'uuid-123' }, expect.any(Object));
  });

  it('deve retornar 204 com Forma B (nsu + terminalId)', async () => {
    (mockUseCase.execute as any).mockResolvedValue(undefined);

    const res = await request(app)
      .post('/void')
      .send({ nsu: '123', terminalId: 'T-1' });

    expect(res.status).toBe(204);
    expect(mockUseCase.execute).toHaveBeenCalledWith({ nsu: '123', terminalId: 'T-1' }, expect.any(Object));
  });

  it('deve retornar 404 se a transação não existir', async () => {
    (mockUseCase.execute as any).mockRejectedValue(new TransactionNotFoundError('Not found'));

    const res = await request(app)
      .post('/void')
      .send({ transactionId: 'uuid-123' });

    expect(res.status).toBe(404);
  });
});
