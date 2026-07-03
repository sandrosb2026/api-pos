import { Request, Response, NextFunction } from 'express';
import timeout from 'connect-timeout';

const DEFAULT_TIMEOUT_MS = 200;

export function getTransactionTimeoutMs(): number {
  const configured = Number(process.env.TRANSACTION_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS);
  return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_TIMEOUT_MS;
}

export function isTimedOut(req: Request): boolean {
  return Boolean(req.timedout);
}

export function sendGatewayTimeoutResponse(req: Request, res: Response): void {
  if (res.headersSent) return;

  const timeoutMs = getTransactionTimeoutMs();
  const reqLogger = (req as Request & { logger?: { warn: (obj: object, msg: string) => void } }).logger;

  reqLogger?.warn({ timeoutMs }, 'Tempo limite da transação atingido.');

  res.status(504).json({
    statusCode: 504,
    error: 'Gateway Timeout',
    message: `O tempo limite de ${timeoutMs}ms para processar a transação foi atingido.`
  });
}

export function transactionTimeout() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const delayMs = getTransactionTimeoutMs();
    const timeoutMiddleware = timeout(delayMs, { respond: false });

    req.on('timeout', () => {
      sendGatewayTimeoutResponse(req, res);
    });

    timeoutMiddleware(req, res, next);
  };
}

export function haltOnTimedout(req: Request, res: Response, next: NextFunction): void {
  if (isTimedOut(req)) {
    sendGatewayTimeoutResponse(req, res);
    return;
  }

  next();
}
