import type { CacheCodec, CacheService } from '../../../cache/cache.service';
import { cacheKeys } from '../../../cache/cache-keys';
import { type Account, AccountType, Currency } from '../domain/account';
import { InMemoryAccountRepository } from '../testing/in-memory-account.repository';
import { CachedAccountRepository } from './cached-account.repository';

const ANA = '11111111-1111-4111-8111-111111111111';
const BRUNO = '22222222-2222-4222-8222-222222222222';

interface FakeCache {
  getOrLoad: jest.Mock;
  invalidate: jest.Mock;
}

function buildFakeCache(): FakeCache {
  return {
    // pass-through: the cache is not under test here, how the repository uses it is
    getOrLoad: jest.fn((_key: string, _codec: CacheCodec<unknown>, load: () => Promise<unknown>) =>
      load(),
    ),
    invalidate: jest.fn().mockResolvedValue(undefined),
  };
}

describe('CachedAccountRepository', () => {
  let inner: InMemoryAccountRepository;
  let cache: FakeCache;
  let repository: CachedAccountRepository;

  const newAccount = (ownerId: string, accountNumber: string) => ({
    ownerId,
    accountNumber,
    name: 'Main',
    type: AccountType.CHECKING,
    currency: Currency.DOP,
  });

  beforeEach(() => {
    inner = new InMemoryAccountRepository();
    cache = buildFakeCache();
    repository = new CachedAccountRepository(inner, cache as unknown as CacheService);
  });

  describe('findAllByOwner (cached)', () => {
    it("caches under the OWNER's key and loads from the inner repository on a miss", async () => {
      await inner.create(newAccount(ANA, '100000000001'));

      const accounts = await repository.findAllByOwner(ANA);

      expect(cache.getOrLoad).toHaveBeenCalledWith(
        cacheKeys.userAccounts(ANA),
        expect.any(Object),
        expect.any(Function),
      );
      expect(accounts).toHaveLength(1);
    });

    it('uses a different key per user, so one user can never read another user’s entry', async () => {
      await repository.findAllByOwner(ANA);
      await repository.findAllByOwner(BRUNO);

      const keys = cache.getOrLoad.mock.calls.map((call: unknown[]) => call[0]);
      expect(new Set(keys).size).toBe(2);
      expect(keys).toEqual([cacheKeys.userAccounts(ANA), cacheKeys.userAccounts(BRUNO)]);
    });

    it('answers an empty list when the cache layer returns null', async () => {
      cache.getOrLoad.mockResolvedValueOnce(null);

      expect(await repository.findAllByOwner(ANA)).toEqual([]);
    });

    it('decodes with the owner of the REQUEST, whatever the stored payload says', async () => {
      let usedCodec: CacheCodec<Account[]> | undefined;
      cache.getOrLoad.mockImplementationOnce((_key: string, codec: CacheCodec<Account[]>) => {
        usedCodec = codec;
        return Promise.resolve([]);
      });

      await repository.findAllByOwner(ANA);
      const stored = JSON.stringify({
        v: 1,
        accounts: [
          {
            id: '3f0d1b2c-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
            accountNumber: '500000000001',
            name: 'x',
            type: 'SAVINGS',
            currency: 'DOP',
            balance: '0',
            status: 'ACTIVE',
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      });

      expect(usedCodec?.decode(stored)?.[0]?.ownerId).toBe(ANA);
    });
  });

  describe('findByIdAndOwner (authorization: NEVER cached)', () => {
    it('always goes to the inner repository and never touches the cache', async () => {
      const created = await inner.create(newAccount(ANA, '100000000001'));

      const mine = await repository.findByIdAndOwner(created.id, ANA);
      const notMine = await repository.findByIdAndOwner(created.id, BRUNO);

      expect(mine?.id).toBe(created.id);
      expect(notMine).toBeNull();
      expect(cache.getOrLoad).not.toHaveBeenCalled();
    });
  });

  describe('create', () => {
    it('invalidates the owner’s list AFTER the account was stored', async () => {
      const order: string[] = [];
      const originalCreate = inner.create.bind(inner);
      inner.create = async (account) => {
        const created = await originalCreate(account);
        order.push('inserted');
        return created;
      };
      cache.invalidate.mockImplementation(() => {
        order.push('invalidated');
        return Promise.resolve();
      });

      await repository.create(newAccount(ANA, '100000000001'));

      expect(order).toEqual(['inserted', 'invalidated']);
      expect(cache.invalidate).toHaveBeenCalledWith([cacheKeys.userAccounts(ANA)]);
    });

    it('does NOT invalidate when the insert fails (nothing changed)', async () => {
      await inner.create(newAccount(ANA, '100000000001'));

      await expect(repository.create(newAccount(ANA, '100000000001'))).rejects.toThrow();

      expect(cache.invalidate).not.toHaveBeenCalled();
    });
  });
});
