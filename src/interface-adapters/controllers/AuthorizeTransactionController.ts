import { Request, Response } from 'express';
import { z } from 'zod';
import { AuthorizeTransactionUseCase } from '../../use-cases/AuthorizeTransactionUseCase.js';
import { logger } from '../../frameworks-drivers/logger/Logger.js';
import { isTimedOut } from '../../frameworks-drivers/http/express/middlewares/transactionTimeout.js';
import { CircuitBreakerError } from '../../frameworks-drivers/resilience/CircuitBreakerError.js';
import { BulkheadError } from '../../frameworks-drivers/resilience/BulkheadError.js';
import { withTimeoutSignal } from '../../utils/withTimeoutSignal.js';

// Schema de validação do input utilizando Zod (Clean Code / SOLID)
const authorizeSchema = z.object({
  nsu: z.string({
    required_error: 'O campo nsu é obrigatório.',
    invalid_type_error: 'O campo nsu deve ser uma string.'
  }).min(1, 'O campo nsu não pode ser vazio.'),
  
  amount: z.number({
    required_error: 'O campo amount é obrigatório.',
    invalid_type_error: 'O campo amount deve ser um número.'
  }).positive('O campo amount deve ser um valor positivo.'),
  
  terminalId: z.string({
    required_error: 'O campo terminalId é obrigatório.',
    invalid_type_error: 'O campo terminalId deve ser uma string.'
  }).min(1, 'O campo terminalId não pode ser vazio.')
});

export class AuthorizeTransactionController {
  constructor(private authorizeTransactionUseCase: AuthorizeTransactionUseCase) {}

  public async handle(req: Request, res: Response): Promise<void> {
    const reqLogger = (req as any).logger || logger;

    await withTimeoutSignal(req, res, async (signal) => {
      try {
        // 1. Validação sintática do Request Body
        const parseResult = authorizeSchema.safeParse(req.body);

        if (!parseResult.success) {
          const errorMessages = parseResult.error.errors.map(err => ({
            field: err.path.join('.'),
            message: err.message
          }));

          reqLogger.warn({ errors: errorMessages }, 'Falha de validação no payload de transação.');

          if (isTimedOut(req) || res.headersSent) return;
          res.status(400).json({ errors: errorMessages });
          return;
        }

        // 2. Executa o Caso de Uso (com sinal de cancelamento)
        const output = await this.authorizeTransactionUseCase.execute(parseResult.data, signal);

        if (isTimedOut(req) || res.headersSent) return;

        // 3. Retorna a resposta de sucesso 200 OK com os dados
        res.status(200).json(output);
      } catch (error: any) {
        // Se a operação foi cancelada por timeout, o middleware já enviou a resposta 504
        if (signal.aborted) return;

        // Bulkhead / Limite de Concorrência → 429 Too Many Requests
        if (error instanceof BulkheadError) {
          reqLogger.warn({ err: error.message }, 'Requisição rejeitada pelo Bulkhead (sobrecarga).');

          if (isTimedOut(req) || res.headersSent) return;
          res.status(429).json({
            statusCode: 429,
            error: 'Too Many Requests',
            message: error.message
          });
          return;
        }

        // Circuit Breaker aberto → 503 Service Unavailable (fail-fast)
        if (error instanceof CircuitBreakerError) {
          reqLogger.warn({ err: error.message }, 'Requisição rejeitada pelo Circuit Breaker.');

          if (isTimedOut(req) || res.headersSent) return;
          res.status(503).json({
            statusCode: 503,
            error: 'Service Unavailable',
            message: error.message
          });
          return;
        }

        reqLogger.error({ err: error.message }, 'Erro de negócio ao autorizar transação.');

        if (isTimedOut(req) || res.headersSent) return;
        res.status(422).json({ error: error.message || 'Erro ao processar transação.' });
      }
    });
  }
}
