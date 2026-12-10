import type { BalanceHistory, BalanceHistoryRequest } from '../domain/balance-history';
import { BalanceHistoryRepository } from '../domain/ports';

/** Records how it was called; returns a canned history. */
export class SpyBalanceHistoryRepository extends BalanceHistoryRepository {
  calls: { accountId: string; request: BalanceHistoryRequest }[] = [];
  history: BalanceHistory | null = null;
  failWith?: Error;

  find(accountId: string, request: BalanceHistoryRequest): Promise<BalanceHistory | null> {
    this.calls.push({ accountId, request });
    return this.failWith ? Promise.reject(this.failWith) : Promise.resolve(this.history);
  }
}
