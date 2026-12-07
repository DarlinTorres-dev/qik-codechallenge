import type { CacheService } from '../../../cache/cache.service';
import { cacheKeys } from '../../../cache/cache-keys';
import { TransactionReadRepository } from '../domain/ports';
import type {
  BalanceSummary,
  PageRequest,
  TransactionFilter,
  TransactionPage,
} from '../domain/transaction';
import { balanceSummaryCodec } from './balance-summary.codec';

/**
 * Caches the balance summary of an account (the expensive aggregation). It is only ever called
 * AFTER the caller has been verified as the account's owner, in PostgreSQL, so a cached summary
 * is never reachable by somebody who does not own the account.
 *
 * The entry listing is not cached: it is paginated and filtered, so it has no single key.
 */
export class CachedTransactionReadRepository extends TransactionReadRepository {
  constructor(
    private readonly inner: TransactionReadRepository,
    private readonly cache: CacheService,
  ) {
    super();
  }

  findPage(
    accountId: string,
    filter: TransactionFilter,
    page: PageRequest,
  ): Promise<TransactionPage> {
    return this.inner.findPage(accountId, filter, page);
  }

  summarize(accountId: string): Promise<BalanceSummary | null> {
    return this.cache.getOrLoad(cacheKeys.accountSummary(accountId), balanceSummaryCodec, () =>
      this.inner.summarize(accountId),
    );
  }
}
