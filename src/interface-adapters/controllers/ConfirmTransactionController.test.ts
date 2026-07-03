import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { ConfirmTransactionController } from './ConfirmTransactionController.js';
import { ConfirmTransactionUseCase } from '../../use-cases/ConfirmTransactionUseCase.js';
import { TransactionNotFoundError } from '../../use-cases/errors/TransactionNotFoundError.js';

describe('ConfirmTransactionController', () => {
  let app: express.Express;
  let mockUseCase: ConfirmTransactionUseCase;

  beforeEach(() => {
    mockUseCase = {
      execute: vi.fn()
    } as unknown as ConfirmTransactionUseCase;

    const controller = new ConfirmTransactionController(mockUseCase);
    
    app = express();
    app.use(express.json());
    app.post('/confirm', (req, res, next) => {
      req.headers['x-timestamp'] = Date.now().toString();
      controller.handle(req, res).catch(next);
    });
  });

  it('deve retornar 400 se o payload for inválido', async () => {
    const res = await request(app)
      .post('/confirm')
      .send({}); // faltando transactionId

    expect(res.status).toBe(400);
    expect(res.body.errors).toBeDefined();
    expect(mockUseCase.execute).not.toHaveBeenCalled();
  });

  it('deve retornar 204 em caso de sucesso', async () => {
    (mockUseCase.execute as any).mockResolvedValue(undefined);

    const res = await request(app)
      .post('/confirm')
      .send({ transactionId: 'uuid-123' });

    expect(res.status).toBe(204);
    expect(res.body).toEqual({});
    expect(mockUseCase.execute).toHaveBeenCalled();
  });

  it('deve retornar 404 se a transação não existir', async () => {
    (mockUseCase.execute as any).mockRejectedValue(new TransactionNotFoundError('Not found'));

    const res = await request(app)
      .post('/confirm')
      .send({ transactionId: 'uuid-123' });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Not Found');
  });
});
