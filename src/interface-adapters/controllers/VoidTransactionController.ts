import { Request, Response } from 'express';
import { z } from 'zod';
import { VoidTransactionUseCase } from '../../use-cases/VoidTransactionUseCase.js';
import { logger } from '../../frameworks-drivers/logger/Logger.js';
import { isTimedOut } from '../../frameworks-drivers/http/express/middlewares/transactionTimeout.js';
import { CircuitBreakerError } from '../../frameworks-drivers/resilience/CircuitBreakerError.js';
import { BulkheadError } from '../../frameworks-drivers/resilience/BulkheadError.js';
import { TransactionNotFoundError } from '../../use-cases/errors/TransactionNotFoundError.js';
import { withTimeoutSignal } from '../../utils/withTimeoutSignal.js';

// Schema que permite Forma A (transactionId) OU Forma B (nsu + terminalId)
const voidSchema = z.object({
  transactionId: z.string().optional(),
  nsu: z.string().optional(),
  terminalId: z.string().optional()
}).superRefine((data, ctx) => {
  const hasTransactionId = !!data.transactionId;
  const hasNsuAndTerminal = !!data.nsu && !!data.terminalId;

  if (!hasTransactionId && !hasNsuAndTerminal) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Você deve fornecer "transactionId" OU a dupla ("nsu" + "terminalId").'
    });
  }
});

export class VoidTransactionController {
  constructor(private voidTransactionUseCase: VoidTransactionUseCase) {}

  public async handle(req: Request, res: Response): Promise<void> {
    const reqLogger = (req as any).logger || logger;

    await withTimeoutSignal(req, res, async (signal) => {
      try {
        const parseResult = voidSchema.safeParse(req.body);

        if (!parseResult.success) {
          const errorMessages = parseResult.error.errors.map(err => ({
            field: err.path.join('.') || 'payload',
            message: err.message
          }));

          reqLogger.warn({ errors: errorMessages }, 'Falha de validação no payload de void.');

          if (isTimedOut(req) || res.headersSent) return;
          res.status(400).json({ errors: errorMessages });
          return;
        }

        await this.voidTransactionUseCase.execute(parseResult.data, signal);

        if (isTimedOut(req) || res.headersSent) return;

        // Retorna 204 No Content
        res.status(204).send();
      } catch (error: any) {
        if (signal.aborted) return;

        if (error instanceof TransactionNotFoundError) {
          reqLogger.warn({ err: error.message }, 'Transação não encontrada para void.');
          if (isTimedOut(req) || res.headersSent) return;
          res.status(404).json({ error: 'Not Found', message: error.message });
          return;
        }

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

        reqLogger.error({ err: error.message }, 'Erro de negócio ao desfazer transação.');

        if (isTimedOut(req) || res.headersSent) return;
        res.status(422).json({
          statusCode: 422,
          error: 'Unprocessable Entity',
          message: error.message
        });
      }
    });
  }
}
