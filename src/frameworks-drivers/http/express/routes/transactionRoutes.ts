import { Router } from 'express';
import { AuthorizeTransactionController } from '../../../../interface-adapters/controllers/AuthorizeTransactionController.js';
import { haltOnTimedout, transactionTimeout } from '../middlewares/transactionTimeout.js';

import { ConfirmTransactionController } from '../../../../interface-adapters/controllers/ConfirmTransactionController.js';

import { VoidTransactionController } from '../../../../interface-adapters/controllers/VoidTransactionController.js';

export function createTransactionRouter(
  authorizeController: AuthorizeTransactionController,
  confirmController: ConfirmTransactionController,
  voidController: VoidTransactionController
): Router {
  const router = Router();

  // Endpoint: POST /v1/pos/transactions/authorize
  router.post(
    '/pos/transactions/authorize',
    transactionTimeout(),
    haltOnTimedout,
    (req, res) => {
      authorizeController.handle(req, res).catch((err) => {
        const reqLogger = (req as any).logger;
        reqLogger?.error({ err }, 'Erro não tratado no controller.');
        if (!res.headersSent) {
          res.status(500).json({ error: 'Erro interno do servidor.' });
        }
      });
    }
  );

  // Endpoint: POST /v1/pos/transactions/confirm
  router.post(
    '/pos/transactions/confirm',
    transactionTimeout(),
    haltOnTimedout,
    (req, res) => {
      confirmController.handle(req, res).catch((err) => {
        const reqLogger = (req as any).logger;
        reqLogger?.error({ err }, 'Erro não tratado no controller.');
        if (!res.headersSent) {
          res.status(500).json({ error: 'Erro interno do servidor.' });
        }
      });
    }
  );

  // Endpoint: POST /v1/pos/transactions/void
  router.post(
    '/pos/transactions/void',
    transactionTimeout(),
    haltOnTimedout,
    (req, res) => {
      voidController.handle(req, res).catch((err) => {
        const reqLogger = (req as any).logger;
        reqLogger?.error({ err }, 'Erro não tratado no controller.');
        if (!res.headersSent) {
          res.status(500).json({ error: 'Erro interno do servidor.' });
        }
      });
    }
  );

  return router;
}
