import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { AuthorizeTransactionController } from './AuthorizeTransactionController.js';
import { AuthorizeTransactionUseCase } from '../../use-cases/AuthorizeTransactionUseCase.js';
import { CircuitBreakerError } from '../../frameworks-drivers/resilience/CircuitBreakerError.js';
import { BulkheadError } from '../../frameworks-drivers/resilience/BulkheadError.js';

describe('AuthorizeTransactionController', () => {
  let app: express.Express;
  let mockUseCase: AuthorizeTransactionUseCase;

  beforeEach(() => {
    mockUseCase = {
      execute: vi.fn()
    } as unknown as AuthorizeTransactionUseCase;

    const controller = new AuthorizeTransactionController(mockUseCase);
    
    app = express();
    app.use(express.json());
    // Criamos uma rota fake apenas para testar o handler do controller isolado
    app.post('/authorize', (req, res, next) => {
      // Mock de headers necessarios pro middleware de timeout nao quebrar
      req.headers['x-timestamp'] = Date.now().toString();
      controller.handle(req, res).catch(next);
    });
  });

  it('deve retornar 400 se o payload for inválido', async () => {
    const res = await request(app)
      .post('/authorize')
      .send({ nsu: '123' }); // faltando amount e terminalId

    expect(res.status).toBe(400);
    expect(res.body.errors).toBeDefined();
    expect(mockUseCase.execute).not.toHaveBeenCalled();
  });

  it('deve retornar 200 com os dados autorizados em caso de sucesso', async () => {
    const mockOutput = {
      transactionId: '123',
      nsu: '123',
      amount: 100,
      terminalId: 'T-1'
    };
    (mockUseCase.execute as any).mockResolvedValue(mockOutput);

    const res = await request(app)
      .post('/authorize')
      .send({ nsu: '123', amount: 100, terminalId: 'T-1' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(mockOutput);
    expect(mockUseCase.execute).toHaveBeenCalled();
  });

  it('deve retornar 503 se o Circuit Breaker estiver aberto', async () => {
    (mockUseCase.execute as any).mockRejectedValue(new CircuitBreakerError('Gateway is OPEN'));

    const res = await request(app)
      .post('/authorize')
      .send({ nsu: '123', amount: 100, terminalId: 'T-1' });

    expect(res.status).toBe(503);
    expect(res.body.error).toBe('Service Unavailable');
  });

  it('deve retornar 429 se exceder limite do Bulkhead', async () => {
    (mockUseCase.execute as any).mockRejectedValue(new BulkheadError('Limite excedido'));

    const res = await request(app)
      .post('/authorize')
      .send({ nsu: '123', amount: 100, terminalId: 'T-1' });

    expect(res.status).toBe(429);
    expect(res.body.error).toBe('Too Many Requests');
  });
});
