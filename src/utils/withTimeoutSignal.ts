import { Request, Response } from 'express';
import { isTimedOut } from '../frameworks-drivers/http/express/middlewares/transactionTimeout.js';

/**
 * Cria um wrapper que gerencia o ciclo de vida do AbortSignal amarrado
 * ao evento de timeout do Express. Evita duplicação de boilerplate nos controllers.
 */
export async function withTimeoutSignal(
  req: Request,
  res: Response,
  callback: (signal: AbortSignal) => Promise<void>
): Promise<void> {
  const abortController = new AbortController();

  const onTimeout = () => abortController.abort();
  req.on('timeout', onTimeout);

  if (isTimedOut(req) || res.headersSent) {
    req.removeListener('timeout', onTimeout);
    return;
  }

  try {
    await callback(abortController.signal);
  } finally {
    req.removeListener('timeout', onTimeout);
  }
}
