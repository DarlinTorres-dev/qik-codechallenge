import type { CacheCodec, CacheService } from '../../../cache/cache.service';
import { cacheKeys } from '../../../cache/cache-keys';
import { Money } from '../../../common/money/money';
import { Currency } from '../../accounts/domain/account';
import type { BalanceSummary } from '../domain/transaction';
import { SpyTransactionReadRepository } from '../testing/in-memory-ledger';
import { CachedTransactionReadRepository } from './cached-transaction-read.repository';

const ACCOUNT = '3f0d1b2c-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const summary: BalanceSummary = {
  accountId: ACCOUNT,
  currency: Currency.DOP,
  balance: Money.parse('10.00'),
  totalCredits: Money.parse('10.00'),
  totalDebits: Money.ZERO,
  transactionCount: 1,
};

describe('CachedTransactionReadRepository', () => {
  let inner: SpyTransactionReadRepository;
  let getOrLoad: jest.Mock;
  let repository: CachedTransactionReadRepository;

  beforeEach(() => {
    inner = new SpyTransactionReadRepository();
    inner.summary = summary;
    getOrLoad = jest.fn((_key: string, _codec: CacheCodec<unknown>, load: () => Promise<unknown>) =>
      load(),
    );
    repository = new CachedTransactionReadRepository(inner, {
      getOrLoad,
    } as unknown as CacheService);
  });

  it('caches the summary under the ACCOUNT key and loads it from the inner repository on a miss', async () => {
    const result = await repository.summarize(ACCOUNT);

    expect(getOrLoad).toHaveBeenCalledWith(
      cacheKeys.accountSummary(ACCOUNT),
      expect.any(Object),
      expect.any(Function),
    );
    expect(result).toEqual(summary);
    expect(inner.summaryCalls).toEqual([ACCOUNT]);
  });

  it('keys different accounts separately', async () => {
    await repository.summarize(ACCOUNT);
    await repository.summarize('4a1e2c3d-5f60-4b7c-9d8e-0f1a2b3c4d5e');

    const keys = getOrLoad.mock.calls.map((call: unknown[]) => call[0]);
    expect(new Set(keys).size).toBe(2);
  });

  it('passes the entry listing straight through: it is never cached', async () => {
    await repository.findPage(ACCOUNT, {}, { page: 1, pageSize: 20 });

    expect(inner.pageCalls).toHaveLength(1);
    expect(getOrLoad).not.toHaveBeenCalled();
  });

  it('returns null for a vanished account (and the cache layer never stores a null)', async () => {
    inner.summary = null;

    expect(await repository.summarize(ACCOUNT)).toBeNull();
  });
});
