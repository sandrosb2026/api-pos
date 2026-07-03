import { ITransactionGateway } from '../../use-cases/ports/ITransactionGateway.js';
import { Transaction } from '../../domain/entities/Transaction.js';
import { delayWithSignal } from '../../utils/delayWithSignal.js';
import crypto from 'crypto';

function getMockGatewayDelayMs(): number {
  const configured = Number(process.env.MOCK_GATEWAY_DELAY_MS ?? 100);
  return Number.isFinite(configured) && configured >= 0 ? configured : 100;
}

export class MockTransactionGateway implements ITransactionGateway {
  public async authorize(_transaction: Transaction, signal?: AbortSignal): Promise<void> {
    const delayMs = getMockGatewayDelayMs();
    await delayWithSignal(delayMs, signal);
  }

  public async confirm(transactionId: string, signal?: AbortSignal): Promise<void> {
    const delayMs = getMockGatewayDelayMs();
    await delayWithSignal(delayMs, signal);
  }

  public async voidTransaction(transactionId: string, signal?: AbortSignal): Promise<void> {
    const delayMs = getMockGatewayDelayMs();
    await delayWithSignal(delayMs, signal);
  }
}
