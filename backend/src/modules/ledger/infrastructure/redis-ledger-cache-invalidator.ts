import { Injectable } from '@nestjs/common';
import { CacheService } from '../../../cache/cache.service';
import { cacheKeys } from '../../../cache/cache-keys';
import { LedgerCacheInvalidator } from '../domain/ports';

@Injectable()
export class RedisLedgerCacheInvalidator extends LedgerCacheInvalidator {
  constructor(private readonly cache: CacheService) {
    super();
  }

  entryRecorded(ownerId: string, accountId: string): Promise<void> {
    // A new entry changes this account's summary and the balance shown in the owner's account list.
    return this.cache.invalidate([
      cacheKeys.accountSummary(accountId),
      cacheKeys.userAccounts(ownerId),
    ]);
  }
}
