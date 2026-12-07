import { INestApplication } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import Redis from 'ioredis';
import { DataSource, Repository } from 'typeorm';
import { CacheService } from '../src/cache/cache.service';
import { cacheKeys } from '../src/cache/cache-keys';
import { REDIS_CLIENT } from '../src/cache/redis.constants';
import { AccountEntity } from '../src/modules/accounts/infrastructure/account.entity';
import { TypeOrmAccountRepository } from '../src/modules/accounts/infrastructure/typeorm-account.repository';
import { TransactionEntity } from '../src/modules/ledger/infrastructure/transaction.entity';
import { TypeOrmTransactionReadRepository } from '../src/modules/ledger/infrastructure/typeorm-transaction-read.repository';
import { createApp, flushCache, resetDatabase } from './helpers/create-app';
import { createFlakyRedis } from './helpers/flaky-redis';
import { Gate, GatedAccountRepository, GatedTransactionReadRepository } from './helpers/gates';
import { graphql, type Session, signUp } from './helpers/graphql';
import { dbBalance, entryOf, errorCode, lit, record } from './helpers/ledger';

interface SummaryView {
  balance: string;
  totalCredits: string;
  totalDebits: string;
  transactionCount: number;
}
interface AccountView {
  id: string;
  balance: string;
  name: string;
}

const SUMMARY = (accountId: string): string =>
  `{ balanceSummary(accountId: ${lit(accountId)}) { balance totalCredits totalDebits transactionCount } }`;
const ACCOUNTS = '{ accounts { id name balance } }';

describe('Redis read cache, end to end (real PostgreSQL + real Redis)', () => {
  let app: INestApplication;
  let db: DataSource;
  let redis: Redis;
  let cache: CacheService;
  let ana: Session;
  let bruno: Session;
  /** Extra apps created by a test: closed in afterEach, so a failing assertion cannot leave one running. */
  const extraApps: INestApplication[] = [];
  const track = (extra: INestApplication): INestApplication => {
    extraApps.push(extra);
    return extra;
  };

  const openAccount = async (token: string, name = 'Cached'): Promise<string> => {
    const response = await graphql<{ createAccount: { id: string } }>(
      app,
      `mutation { createAccount(input: { name: ${lit(name)}, type: CHECKING }) { id } }`,
      token,
    );
    const id = response.data?.createAccount.id;
    if (!id) {
      throw new Error(`createAccount failed: ${JSON.stringify(response.errors)}`);
    }
    return id;
  };
  const credit = (accountId: string, amount: string, token = ana.accessToken) =>
    record(app, token, { accountId, type: 'CREDIT', amount });
  const debit = (accountId: string, amount: string, token = ana.accessToken) =>
    record(app, token, { accountId, type: 'DEBIT', amount });
  const summary = async (accountId: string, token = ana.accessToken): Promise<SummaryView> => {
    const response = await graphql<{ balanceSummary: SummaryView }>(app, SUMMARY(accountId), token);
    if (!response.data) {
      throw new Error(`balanceSummary failed: ${JSON.stringify(response.errors)}`);
    }
    return response.data.balanceSummary;
  };
  const accountList = async (token = ana.accessToken): Promise<AccountView[]> => {
    const response = await graphql<{ accounts: AccountView[] }>(app, ACCOUNTS, token);
    return response.data?.accounts ?? [];
  };
  const stored = (key: string): Promise<string | null> => redis.get(key);

  beforeAll(async () => {
    app = await createApp();
    db = app.get(DataSource);
    redis = app.get<Redis>(REDIS_CLIENT);
    cache = app.get(CacheService);
    await resetDatabase(app);
    ana = await signUp(app, 'ana@example.com', 'Ana Pérez');
    bruno = await signUp(app, 'bruno@example.com', 'Bruno Díaz');
  });

  beforeEach(async () => {
    await db.query('TRUNCATE TABLE accounts CASCADE');
    await flushCache(app);
  });

  afterEach(async () => {
    await Promise.all(extraApps.splice(0).map((extra) => extra.close()));
  });

  afterAll(async () => {
    await app.close();
  });

  describe('balanceSummary', () => {
    it('misses, then hits: the second read is served from Redis, with the exact same answer', async () => {
      const accountId = await openAccount(ana.accessToken);
      await credit(accountId, '100.00');
      const key = cacheKeys.accountSummary(accountId);
      expect(await stored(key)).toBeNull(); // the write invalidated; nothing cached yet

      const first = await summary(accountId);
      const cachedAfterFirst = await stored(key);
      const hitsBefore = cache.stats().hits;
      const second = await summary(accountId);

      expect(first).toEqual({
        balance: '100.00',
        totalCredits: '100.00',
        totalDebits: '0.00',
        transactionCount: 1,
      });
      expect(cachedAfterFirst).not.toBeNull();
      expect(second).toEqual(first);
      expect(cache.stats().hits).toBe(hitsBefore + 1);
    });

    it('proves a hit never goes to PostgreSQL: a raw edit stays invisible until the entry is dropped', async () => {
      const accountId = await openAccount(ana.accessToken);
      await credit(accountId, '100.00');
      await summary(accountId); // cached

      await db.query('UPDATE accounts SET balance = 999900 WHERE id = $1', [accountId]); // raw: no invalidation

      expect((await summary(accountId)).balance).toBe('100.00'); // served from the cache
      await redis.del(cacheKeys.accountSummary(accountId));
      expect((await summary(accountId)).balance).toBe('9999.00'); // the database is the source of truth
    });

    it('is invalidated by every committed write: the very next read is fresh (read-your-writes)', async () => {
      const accountId = await openAccount(ana.accessToken);
      await credit(accountId, '100.00');
      await summary(accountId);

      await debit(accountId, '30.10');
      expect(await stored(cacheKeys.accountSummary(accountId))).toBeNull(); // gone BEFORE the mutation returned

      expect(await summary(accountId)).toEqual({
        balance: '69.90',
        totalCredits: '100.00',
        totalDebits: '30.10',
        transactionCount: 2,
      });
    });

    it('never serves a stale balance across 25 alternating writes and reads (checked against SQL)', async () => {
      const accountId = await openAccount(ana.accessToken);
      for (let step = 1; step <= 25; step++) {
        entryOf(await credit(accountId, step % 2 === 0 ? '3.00' : '5.25'));
        const cached = await summary(accountId);
        await summary(accountId); // a second read, now from the cache
        const truth = await dbBalance(db, accountId);

        expect(BigInt(cached.balance.replace('.', ''))).toBe(BigInt(truth));
        expect(cached.transactionCount).toBe(step);
      }
    });

    it('a rejected operation changes nothing, so the cached entry is kept', async () => {
      const accountId = await openAccount(ana.accessToken);
      await credit(accountId, '10.00');
      await summary(accountId);
      const key = cacheKeys.accountSummary(accountId);
      const before = await stored(key);

      expect(errorCode(await debit(accountId, '500.00'))).toBe('INSUFFICIENT_FUNDS');
      expect(errorCode(await credit(accountId, '0.00'))).toBe('INVALID_AMOUNT');

      expect(await stored(key)).toBe(before);
    });

    it('an idempotent replay changes nothing either: the entry survives', async () => {
      const accountId = await openAccount(ana.accessToken);
      await credit(accountId, '100.00');
      await record(app, ana.accessToken, {
        accountId,
        type: 'DEBIT',
        amount: '10.00',
        idempotencyKey: 'replay-key-0001',
      });
      await summary(accountId);
      const key = cacheKeys.accountSummary(accountId);
      const before = await stored(key);

      await record(app, ana.accessToken, {
        accountId,
        type: 'DEBIT',
        amount: '10.00',
        idempotencyKey: 'replay-key-0001',
      });

      expect(await stored(key)).toBe(before);
      expect((await summary(accountId)).balance).toBe('90.00');
    });

    it('stores money as exact cents (a string), never a float, and leaves exact values through the cache', async () => {
      const accountId = await openAccount(ana.accessToken);
      await credit(accountId, '90071992547409.93'); // beyond 2^53 cents
      const first = await summary(accountId);
      const second = await summary(accountId); // from the cache

      expect(first.balance).toBe('90071992547409.93');
      expect(second).toEqual(first);
      const payload = JSON.parse(
        (await stored(cacheKeys.accountSummary(accountId))) ?? '{}',
      ) as Record<string, unknown>;
      expect(payload.balance).toBe('9007199254740993');
      expect(typeof payload.balance).toBe('string');
    });

    it('the cached payload holds only the summary: no user id, no token, no description', async () => {
      const accountId = await openAccount(ana.accessToken);
      await record(app, ana.accessToken, {
        accountId,
        type: 'CREDIT',
        amount: '1.00',
        description: 'private note',
      });
      await summary(accountId);

      const raw = (await stored(cacheKeys.accountSummary(accountId))) ?? '';

      expect(raw).not.toContain(ana.user.id);
      expect(raw).not.toContain('private note');
      expect(raw).not.toContain(ana.accessToken);
    });
  });

  describe('accounts (the user’s list)', () => {
    it('is cached per user and invalidated when an account is opened', async () => {
      await openAccount(ana.accessToken, 'First');
      const key = cacheKeys.userAccounts(ana.user.id);

      expect(await accountList()).toHaveLength(1);
      expect(await stored(key)).not.toBeNull();
      await openAccount(ana.accessToken, 'Second');
      expect(await stored(key)).toBeNull(); // dropped right after the INSERT committed

      expect((await accountList()).map((account) => account.name)).toEqual(['First', 'Second']);
    });

    it('shows the new balance after a ledger write (the list carries balances)', async () => {
      const accountId = await openAccount(ana.accessToken);
      expect((await accountList())[0]?.balance).toBe('0.00'); // cached

      await credit(accountId, '42.50');

      expect((await accountList())[0]?.balance).toBe('42.50');
    });

    it('serves repeated reads from Redis with identical answers', async () => {
      await openAccount(ana.accessToken);
      const first = await accountList();
      const hitsBefore = cache.stats().hits;

      const second = await accountList();

      expect(second).toEqual(first);
      expect(cache.stats().hits).toBe(hitsBefore + 1);
    });

    it('caches an empty list too, and drops it as soon as the first account is opened', async () => {
      expect(await accountList()).toEqual([]);
      expect(await stored(cacheKeys.userAccounts(ana.user.id))).not.toBeNull();

      await openAccount(ana.accessToken);

      expect(await accountList()).toHaveLength(1);
    });

    it('stores the list without the owner id: the owner comes from the authenticated user', async () => {
      await openAccount(ana.accessToken);
      await accountList();

      const raw = (await stored(cacheKeys.userAccounts(ana.user.id))) ?? '';

      expect(raw).not.toContain(ana.user.id);
      expect(raw).toContain('"balance":"0"');
    });
  });

  describe('authorization is NEVER served from the cache', () => {
    let anasAccount: string;

    beforeEach(async () => {
      anasAccount = await openAccount(ana.accessToken, 'Ana private');
      await credit(anasAccount, '100.00');
      await summary(anasAccount); // warm
      await accountList(); // warm
    });

    it("another user cannot read the owner's cached summary: NOT_FOUND, exactly as without a cache", async () => {
      const response = await graphql(app, SUMMARY(anasAccount), bruno.accessToken);

      expect(response.data).toBeNull();
      expect(response.errors?.[0]).toMatchObject({
        message: 'Account not found',
        extensions: { code: 'NOT_FOUND' },
      });
      expect(JSON.stringify(response)).not.toContain('100.00');
    });

    it("another user's account list never contains the owner's accounts, warm or cold", async () => {
      expect(await accountList(bruno.accessToken)).toEqual([]);
      const brunosAccount = await openAccount(bruno.accessToken, 'Bruno');
      await accountList(bruno.accessToken); // warm his own

      const brunos = await accountList(bruno.accessToken);

      expect(brunos.map((account) => account.id)).toEqual([brunosAccount]);
      expect((await accountList()).map((account) => account.id)).toEqual([anasAccount]);
    });

    it('a foreign user trying to write to the account does not touch (or drop) the owner’s cache', async () => {
      const key = cacheKeys.accountSummary(anasAccount);
      const before = await stored(key);

      const attempt = await debit(anasAccount, '10.00', bruno.accessToken);

      expect(errorCode(attempt)).toBe('NOT_FOUND');
      expect(await stored(key)).toBe(before);
    });

    it('unauthenticated requests cannot reach the cache at all', async () => {
      const summaryResponse = await graphql(app, SUMMARY(anasAccount));
      const listResponse = await graphql(app, ACCOUNTS);

      expect(errorCode(summaryResponse)).toBe('UNAUTHENTICATED');
      expect(errorCode(listResponse)).toBe('UNAUTHENTICATED');
    });

    it('the ownership check still hits PostgreSQL on every request, even when the summary is cached', async () => {
      const accountId = anasAccount;
      await summary(accountId); // cached summary exists
      // Spy on the PostgreSQL ownership lookup to prove it runs on EVERY request:
      const lookups: string[] = [];
      const real = app.get(TypeOrmAccountRepository);
      const original = real.findByIdAndOwner.bind(real);
      real.findByIdAndOwner = (id: string, ownerId: string) => {
        lookups.push(ownerId);
        return original(id, ownerId);
      };

      await summary(accountId);
      await summary(accountId);

      expect(lookups).toEqual([ana.user.id, ana.user.id]); // one real lookup per request
      real.findByIdAndOwner = original;
    });
  });

  describe('a burst of parallel writes and reads never leaves a stale summary behind', () => {
    it('holds over 10 rounds of 20 simultaneous debits mixed with 40 simultaneous reads', async () => {
      for (let round = 1; round <= 10; round++) {
        const accountId = await openAccount(ana.accessToken);
        await credit(accountId, '100.00');

        const operations: Promise<unknown>[] = [];
        for (let i = 0; i < 20; i++) {
          operations.push(debit(accountId, '10.00'));
          operations.push(graphql(app, SUMMARY(accountId), ana.accessToken));
          operations.push(graphql(app, SUMMARY(accountId), ana.accessToken));
        }
        await Promise.all(operations);

        // The writes are over: whatever is cached must equal the database, from now on, forever.
        const afterBurst = await summary(accountId);
        const again = await summary(accountId);
        expect({ round, balance: afterBurst.balance }).toEqual({ round, balance: '0.00' });
        expect(again).toEqual(afterBurst);
        expect(await dbBalance(db, accountId)).toBe('0');
        const raw = await stored(cacheKeys.accountSummary(accountId));
        if (raw !== null) {
          expect((JSON.parse(raw) as { balance: string }).balance).toBe('0');
        }
      }
    });
  });

  describe('RACE in the real application: a read in flight when a write commits', () => {
    let gated: INestApplication;
    const summaryGate = new Gate();
    const listGate = new Gate();
    let redisOfGated: Redis;

    const read = <T>(query: string, token: string) => graphql<T>(gated, query, token);

    beforeAll(async () => {
      gated = await createApp((builder) => {
        builder.overrideProvider(TypeOrmTransactionReadRepository).useFactory({
          factory: (repo: Repository<TransactionEntity>) =>
            new GatedTransactionReadRepository(
              new TypeOrmTransactionReadRepository(repo),
              summaryGate,
            ),
          inject: [getRepositoryToken(TransactionEntity)],
        });
        builder.overrideProvider(TypeOrmAccountRepository).useFactory({
          factory: (repo: Repository<AccountEntity>) =>
            new GatedAccountRepository(new TypeOrmAccountRepository(repo), listGate),
          inject: [getRepositoryToken(AccountEntity)],
        });
      });
      redisOfGated = gated.get<Redis>(REDIS_CLIENT);
    });

    afterAll(async () => {
      await gated.close();
    });

    it('balanceSummary: the in-flight read answers with the old balance but does NOT cache it', async () => {
      const accountId = await openAccount(ana.accessToken);
      entryOf(
        await record(gated, ana.accessToken, { accountId, type: 'CREDIT', amount: '100.00' }),
      );
      const key = cacheKeys.accountSummary(accountId);
      const preventedBefore = gated.get(CacheService).stats().stalePopulationsPrevented;

      summaryGate.arm();
      const slowRead = read<{ balanceSummary: SummaryView }>(SUMMARY(accountId), ana.accessToken);
      await summaryGate.reached; // the reader has read 100.00 from PostgreSQL and is paused
      entryOf(await record(gated, ana.accessToken, { accountId, type: 'DEBIT', amount: '30.00' })); // commit + invalidate
      summaryGate.open();
      const old = await slowRead;

      expect(old.data?.balanceSummary.balance).toBe('100.00'); // it started before the write: acceptable
      expect(await redisOfGated.get(key)).toBeNull(); // ...but the old value was NOT stored
      expect(gated.get(CacheService).stats().stalePopulationsPrevented).toBe(preventedBefore + 1);
      const fresh = await read<{ balanceSummary: SummaryView }>(
        SUMMARY(accountId),
        ana.accessToken,
      );
      expect(fresh.data?.balanceSummary.balance).toBe('70.00'); // fresh, not the stale 100.00
      expect(JSON.parse((await redisOfGated.get(key)) ?? '{}')).toMatchObject({ balance: '7000' });
    });

    it('accounts list: the in-flight read does not cache the old balance after a ledger write', async () => {
      const accountId = await openAccount(ana.accessToken);
      entryOf(
        await record(gated, ana.accessToken, { accountId, type: 'CREDIT', amount: '100.00' }),
      );
      const key = cacheKeys.userAccounts(ana.user.id);
      await redisOfGated.del(key);

      listGate.arm();
      const slowList = read<{ accounts: AccountView[] }>(ACCOUNTS, ana.accessToken);
      await listGate.reached;
      entryOf(await record(gated, ana.accessToken, { accountId, type: 'CREDIT', amount: '50.00' }));
      listGate.open();
      const old = await slowList;

      expect(old.data?.accounts[0]?.balance).toBe('100.00');
      expect(await redisOfGated.get(key)).toBeNull();
      const fresh = await read<{ accounts: AccountView[] }>(ACCOUNTS, ana.accessToken);
      expect(fresh.data?.accounts[0]?.balance).toBe('150.00');
    });

    it('accounts list: the in-flight read does not cache a list that predates a new account', async () => {
      await openAccount(ana.accessToken, 'Existing');
      const key = cacheKeys.userAccounts(ana.user.id);
      await redisOfGated.del(key);

      listGate.arm();
      const slowList = read<{ accounts: AccountView[] }>(ACCOUNTS, ana.accessToken);
      await listGate.reached;
      const created = await graphql<{ createAccount: { id: string } }>(
        gated,
        'mutation { createAccount(input: { name: "Opened meanwhile", type: SAVINGS }) { id } }',
        ana.accessToken,
      );
      listGate.open();
      const old = await slowList;

      expect(old.data?.accounts).toHaveLength(1);
      expect(created.data?.createAccount.id).toBeDefined();
      expect(await redisOfGated.get(key)).toBeNull();
      const fresh = await read<{ accounts: AccountView[] }>(ACCOUNTS, ana.accessToken);
      expect(fresh.data?.accounts.map((account) => account.name)).toEqual([
        'Existing',
        'Opened meanwhile',
      ]);
    });
  });

  describe('degradation: Redis problems never fail or corrupt a request', () => {
    it('with Redis unreachable every operation still works and every answer is exact', async () => {
      const unreachable = new Redis({
        host: '127.0.0.1',
        port: 1, // never listening: a real connection failure, no container is stopped
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        retryStrategy: () => null,
      });
      unreachable.on('error', () => undefined);
      const degraded = track(
        await createApp((builder) => builder.overrideProvider(REDIS_CLIENT).useValue(unreachable)),
      );
      const run = async <T>(query: string, token = ana.accessToken) =>
        graphql<T>(degraded, query, token);

      const accountId = (
        await run<{ createAccount: { id: string } }>(
          'mutation { createAccount(input: { name: "Offline", type: CHECKING }) { id } }',
        )
      ).data?.createAccount.id as string;
      const started = Date.now();
      entryOf(
        await record(degraded, ana.accessToken, { accountId, type: 'CREDIT', amount: '100.00' }),
      );
      entryOf(
        await record(degraded, ana.accessToken, {
          accountId,
          type: 'DEBIT',
          amount: '30.00',
          idempotencyKey: 'offline-key-0001',
        }),
      );
      const replay = entryOf(
        await record(degraded, ana.accessToken, {
          accountId,
          type: 'DEBIT',
          amount: '30.00',
          idempotencyKey: 'offline-key-0001',
        }),
      );
      const rejected = await record(degraded, ana.accessToken, {
        accountId,
        type: 'DEBIT',
        amount: '500.00',
      });
      const summaries = [
        await run<{ balanceSummary: SummaryView }>(SUMMARY(accountId)),
        await run<{ balanceSummary: SummaryView }>(SUMMARY(accountId)),
      ];
      const lists = [
        await run<{ accounts: AccountView[] }>(ACCOUNTS),
        await run<{ accounts: AccountView[] }>(ACCOUNTS),
      ];

      expect(replay.amount).toBe('30.00');
      expect(errorCode(rejected)).toBe('INSUFFICIENT_FUNDS'); // authorization/limits unaffected
      for (const result of summaries) {
        expect(result.data?.balanceSummary).toEqual({
          balance: '70.00',
          totalCredits: '100.00',
          totalDebits: '30.00',
          transactionCount: 2,
        });
      }
      for (const result of lists) {
        expect(result.data?.accounts.find((account) => account.id === accountId)?.balance).toBe(
          '70.00',
        );
      }
      expect(await dbBalance(db, accountId)).toBe('7000'); // the ledger is exact
      expect(Date.now() - started).toBeLessThan(10_000); // no request hung waiting for Redis
      const stats = degraded.get(CacheService).stats();
      expect(stats.invalidationFailures).toBeGreaterThan(0); // writes tried to invalidate and carried on
      expect(stats.hits).toBe(0); // nothing was ever served from a cache that was not there
    });

    it('a Redis that fails MID-WAY: reads stay correct during the outage and the stale entry is removed on recovery', async () => {
      const flaky = createFlakyRedis({
        host: process.env.REDIS_HOST ?? 'localhost',
        port: Number(process.env.REDIS_PORT),
        db: Number(process.env.REDIS_DB),
      });
      const flappy = track(
        await createApp((builder) => {
          builder.overrideProvider(REDIS_CLIENT).useValue(flaky.client);
          builder.overrideProvider(CacheService).useFactory({
            factory: (client: Redis) =>
              new CacheService(client, { enabled: true, ttlSeconds: 30, cooldownMs: 300 }),
            inject: [REDIS_CLIENT],
          });
        }),
      );
      const accountId = await openAccount(ana.accessToken);
      entryOf(
        await record(flappy, ana.accessToken, { accountId, type: 'CREDIT', amount: '100.00' }),
      );
      const key = cacheKeys.accountSummary(accountId);
      const read = async (): Promise<string | undefined> =>
        (
          await graphql<{ balanceSummary: SummaryView }>(
            flappy,
            SUMMARY(accountId),
            ana.accessToken,
          )
        ).data?.balanceSummary.balance;
      expect(await read()).toBe('100.00');
      expect(await flaky.real.get(key)).not.toBeNull(); // warm

      flaky.setDown(true); // the outage begins
      entryOf(await record(flappy, ana.accessToken, { accountId, type: 'DEBIT', amount: '30.00' })); // commits fine
      expect(await dbBalance(db, accountId)).toBe('7000');
      const staleLeftBehind = await flaky.real.get(key); // the invalidation could not run: a stale entry remains...
      expect(JSON.parse(staleLeftBehind ?? '{}')).toMatchObject({ balance: '10000' });
      expect(await read()).toBe('70.00'); // ...but reads during the outage skip the cache and are exact

      flaky.setDown(false); // Redis is back; the background retry now removes the stale entry
      const deadline = Date.now() + 5000;
      while ((await flaky.real.get(key)) !== null && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(await flaky.real.get(key)).toBeNull(); // the stale 100.00 is gone
      expect(await read()).toBe('70.00'); // and caching resumes with the right value
      expect(JSON.parse((await flaky.real.get(key)) ?? '{}')).toMatchObject({ balance: '7000' });
    }, 30_000);

    it('with the kill switch off (CACHE_ENABLED=false) nothing is ever cached and everything works', async () => {
      const uncached = track(
        await createApp((builder) =>
          builder.overrideProvider(CacheService).useFactory({
            factory: (client: Redis) =>
              new CacheService(client, { enabled: false, ttlSeconds: 30, cooldownMs: 5000 }),
            inject: [REDIS_CLIENT],
          }),
        ),
      );
      const accountId = await openAccount(ana.accessToken);
      entryOf(
        await record(uncached, ana.accessToken, { accountId, type: 'CREDIT', amount: '12.34' }),
      );

      for (let i = 0; i < 3; i++) {
        const result = await graphql<{ balanceSummary: SummaryView }>(
          uncached,
          SUMMARY(accountId),
          ana.accessToken,
        );
        expect(result.data?.balanceSummary.balance).toBe('12.34');
        await graphql(uncached, ACCOUNTS, ana.accessToken);
      }

      // No DATA is cached. (The `:ver` counters exist on purpose: invalidations always run, so that
      // re-enabling the cache can never resurrect an entry from before the switch.)
      const isData = (key: string): boolean => !key.endsWith(':ver');
      expect((await redis.keys('qik:v1:summary:*')).filter(isData)).toEqual([]);
      expect((await redis.keys('qik:v1:accounts:*')).filter(isData)).toEqual([]);
    });
  });
});
