import { AsyncLocalStorage } from 'node:async_hooks';
import type { RlsTransactionClient } from './rls-client.js';

const rlsStorage = new AsyncLocalStorage<RlsTransactionClient>();

export function getActiveRlsClient(): RlsTransactionClient | undefined {
  return rlsStorage.getStore();
}

export function runWithRlsStore<T>(
  tx: RlsTransactionClient,
  callback: () => Promise<T>,
): Promise<T> {
  return rlsStorage.run(tx, callback);
}
