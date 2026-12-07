import type { CacheService } from '../../../cache/cache.service';
import { cacheKeys } from '../../../cache/cache-keys';
import type { Account, NewAccount } from '../domain/account';
import { AccountRepository } from '../domain/ports';
import { accountListCodec } from './account-list.codec';

/**
 * Caches ONLY the list of a user's accounts. Everything that decides access stays uncached:
 * `findByIdAndOwner` is the authorization source of truth, so it always asks PostgreSQL.
 *
 * Opening an account invalidates the list AFTER the insert has committed. Balance changes made by
 * the ledger invalidate it too (see RedisLedgerCacheInvalidator).
 */
export class CachedAccountRepository extends AccountRepository {
  constructor(
    private readonly inner: AccountRepository,
    private readonly cache: CacheService,
  ) {
    super();
  }

  async create(account: NewAccount): Promise<Account> {
    const created = await this.inner.create(account); // committed here (a single INSERT)
    await this.cache.invalidate([cacheKeys.userAccounts(account.ownerId)]); // never throws
    return created;
  }

  async findAllByOwner(ownerId: string): Promise<Account[]> {
    const accounts = await this.cache.getOrLoad(
      cacheKeys.userAccounts(ownerId),
      accountListCodec(ownerId),
      () => this.inner.findAllByOwner(ownerId),
    );
    return accounts ?? [];
  }

  findByIdAndOwner(id: string, ownerId: string): Promise<Account | null> {
    return this.inner.findByIdAndOwner(id, ownerId); // authorization: never cached
  }
}
