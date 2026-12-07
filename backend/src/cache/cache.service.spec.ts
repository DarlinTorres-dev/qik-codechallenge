import { Logger } from '@nestjs/common';
import { CacheService, type CacheCodec, versionKey } from './cache.service';
import { FakeRedis } from './testing/fake-redis';

const KEY = 'qik:v1:test:item';
const stringCodec: CacheCodec<string> = {
  encode: (value) => `v:${value}`,
  decode: (raw) => (raw.startsWith('v:') ? raw.slice(2) : undefined),
};

describe('CacheService', () => {
  let redis: FakeRedis;
  let clock: number;
  let cache: CacheService;
  let errorLog: jest.SpyInstance;
  let warnLog: jest.SpyInstance;

  const build = (overrides: Partial<ConstructorParameters<typeof CacheService>[1]> = {}) =>
    new CacheService(redis.asRedis(), {
      enabled: true,
      ttlSeconds: 30,
      cooldownMs: 5000,
      invalidationRetryDelaysMs: [100, 200, 400],
      now: () => clock,
      ...overrides,
    });

  beforeEach(() => {
    clock = 1_000_000;
    redis = new FakeRedis(() => clock);
    cache = build();
    errorLog = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    warnLog = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    cache.onApplicationShutdown();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('getOrLoad', () => {
    it('loads on a miss, stores the value with the configured TTL, and serves the next read from cache', async () => {
      const load = jest.fn().mockResolvedValue('fresh');

      expect(await cache.getOrLoad(KEY, stringCodec, load)).toBe('fresh');
      expect(await cache.getOrLoad(KEY, stringCodec, load)).toBe('fresh');

      expect(load).toHaveBeenCalledTimes(1);
      expect(redis.store.get(KEY)).toBe('v:fresh');
      expect(redis.ttls.get(KEY)).toBe(30);
      expect(cache.stats()).toMatchObject({ hits: 1, misses: 1, bypasses: 0 });
    });

    it('returns a hit without touching the loader (the database)', async () => {
      redis.store.set(KEY, 'v:cached');
      const load = jest.fn();

      expect(await cache.getOrLoad(KEY, stringCodec, load)).toBe('cached');
      expect(load).not.toHaveBeenCalled();
    });

    it('treats an unrecognized payload as a miss and overwrites it', async () => {
      redis.store.set(KEY, 'garbage-from-an-older-format');

      const value = await cache.getOrLoad(KEY, stringCodec, () => Promise.resolve('fresh'));

      expect(value).toBe('fresh');
      expect(redis.store.get(KEY)).toBe('v:fresh');
    });

    it('never caches a null result', async () => {
      const load = jest.fn().mockResolvedValue(null);

      expect(await cache.getOrLoad(KEY, stringCodec, load)).toBeNull();
      expect(await cache.getOrLoad(KEY, stringCodec, load)).toBeNull();

      expect(load).toHaveBeenCalledTimes(2);
      expect(redis.store.has(KEY)).toBe(false);
    });

    it('propagates a loader error untouched and stores nothing', async () => {
      await expect(
        cache.getOrLoad(KEY, stringCodec, () => Promise.reject(new Error('database down'))),
      ).rejects.toThrow('database down');

      expect(redis.store.has(KEY)).toBe(false);
    });

    it('reads the key version BEFORE it calls the loader', async () => {
      const order: string[] = [];
      const original = redis.get.bind(redis);
      redis.get = (key: string) => {
        order.push(`get ${key.endsWith(':ver') ? 'version' : 'value'}`);
        return original(key);
      };

      await cache.getOrLoad(KEY, stringCodec, () => {
        order.push('load');
        return Promise.resolve('x');
      });

      expect(order).toEqual(['get value', 'get version', 'load']);
    });
  });

  describe('stale population is refused (the race)', () => {
    it('does not store a value loaded before an invalidation that happened while it loaded', async () => {
      const load = async (): Promise<string> => {
        const stale = 'old row read from the database';
        await cache.invalidate([KEY]); // a writer commits and invalidates while this read is in flight
        return stale;
      };

      const returned = await cache.getOrLoad(KEY, stringCodec, load);

      expect(returned).toBe('old row read from the database'); // the in-flight reader still answers...
      expect(redis.store.has(KEY)).toBe(false); // ...but it did NOT repopulate the cache
      expect(cache.stats().stalePopulationsPrevented).toBe(1);
    });

    it('the next reader then loads the fresh value and caches it', async () => {
      await cache.getOrLoad(KEY, stringCodec, async () => {
        await cache.invalidate([KEY]);
        return 'old';
      });

      const next = await cache.getOrLoad(KEY, stringCodec, () => Promise.resolve('new'));

      expect(next).toBe('new');
      expect(redis.store.get(KEY)).toBe('v:new');
    });

    it('does store when the invalidation happened BEFORE the reader began (it reads fresh data anyway)', async () => {
      await cache.invalidate([KEY]);

      await cache.getOrLoad(KEY, stringCodec, () => Promise.resolve('fresh'));

      expect(redis.store.get(KEY)).toBe('v:fresh');
      expect(cache.stats().stalePopulationsPrevented).toBe(0);
    });

    it('an invalidation of a DIFFERENT key does not block the store', async () => {
      await cache.getOrLoad(KEY, stringCodec, async () => {
        await cache.invalidate(['qik:v1:test:other']);
        return 'fine';
      });

      expect(redis.store.get(KEY)).toBe('v:fine');
    });

    it('refuses the store when the invalidation lands between the version read and the store', async () => {
      redis.beforeEval = () => {
        redis.store.set(versionKey(KEY), '7'); // the version moved right before the compare-and-set
      };

      await cache.getOrLoad(KEY, stringCodec, () => Promise.resolve('stale'));

      expect(redis.store.has(KEY)).toBe(false);
    });
  });

  describe('invalidate', () => {
    it('bumps the version and deletes the entry, for every key, atomically', async () => {
      redis.store.set(KEY, 'v:old');
      redis.store.set('qik:v1:test:two', 'v:old');

      await cache.invalidate([KEY, 'qik:v1:test:two']);

      expect(redis.store.has(KEY)).toBe(false);
      expect(redis.store.has('qik:v1:test:two')).toBe(false);
      expect(redis.store.get(versionKey(KEY))).toBe('1');
      expect(redis.store.get(versionKey('qik:v1:test:two'))).toBe('1');
      expect(redis.commands.filter((command) => command === 'exec')).toHaveLength(1);
    });

    it('increments the version on every call', async () => {
      await cache.invalidate([KEY]);
      await cache.invalidate([KEY]);

      expect(redis.store.get(versionKey(KEY))).toBe('2');
    });

    it('does nothing for an empty list', async () => {
      await cache.invalidate([]);

      expect(redis.commands).toEqual([]);
    });

    it('never throws when Redis is down', async () => {
      redis.down = true;

      await expect(cache.invalidate([KEY])).resolves.toBeUndefined();
      expect(cache.stats().invalidationFailures).toBe(1);
    });

    it('treats a partial failure inside the MULTI as a failure', async () => {
      redis.execFailsAt = 1;

      await cache.invalidate([KEY]);

      expect(cache.stats().invalidationFailures).toBe(1);
    });

    it('is still attempted when the cache is disabled or cooling down', async () => {
      const disabled = build({ enabled: false });
      await disabled.invalidate([KEY]);

      expect(redis.store.get(versionKey(KEY))).toBe('1');
      disabled.onApplicationShutdown();
    });

    describe('background retries after a failure', () => {
      beforeEach(() => {
        jest.useFakeTimers();
      });

      it('retries with the configured backoff until Redis answers, then the stale entry is gone', async () => {
        redis.store.set(KEY, 'v:stale');
        redis.failNext('exec', 3); // the first attempt and the first two retries fail

        await cache.invalidate([KEY]);
        expect(redis.store.has(KEY)).toBe(true); // still stale: nothing worked yet

        await jest.advanceTimersByTimeAsync(100); // retry 1 fails
        await jest.advanceTimersByTimeAsync(200); // retry 2 fails
        expect(redis.store.has(KEY)).toBe(true);
        await jest.advanceTimersByTimeAsync(400); // retry 3 succeeds
        expect(redis.store.has(KEY)).toBe(false);
        expect(redis.store.get(versionKey(KEY))).toBe('1');
      });

      it('gives up after the last retry and says so, without throwing', async () => {
        redis.down = true;

        await cache.invalidate([KEY]);
        await jest.advanceTimersByTimeAsync(100 + 200 + 400 + 1000);

        expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('Giving up'));
        expect(redis.commands.filter((command) => command === 'exec')).toHaveLength(4); // 1 + 3 retries
      });

      it('stops retrying once an attempt succeeds', async () => {
        redis.failNext('exec', 1);

        await cache.invalidate([KEY]);
        await jest.advanceTimersByTimeAsync(100);
        await jest.advanceTimersByTimeAsync(10_000);

        expect(redis.commands.filter((command) => command === 'exec')).toHaveLength(2);
      });

      it('clears pending retries on shutdown', async () => {
        redis.down = true;
        await cache.invalidate([KEY]);

        cache.onApplicationShutdown();
        await jest.advanceTimersByTimeAsync(10_000);

        expect(redis.commands.filter((command) => command === 'exec')).toHaveLength(1);
        expect(cache.pendingInvalidations()).toBe(0);
      });

      const execCount = () => redis.commands.filter((command) => command === 'exec').length;

      describe('deduplication by key', () => {
        it('keeps ONE pending retry per key however many writes fail meanwhile', async () => {
          redis.down = true;

          for (let i = 0; i < 50; i++) {
            await cache.invalidate([KEY]);
          }

          expect(cache.pendingInvalidations()).toBe(1);
          expect(cache.stats().invalidationsDeduplicated).toBe(49);
          await jest.advanceTimersByTimeAsync(100 + 200 + 400 + 1000);
          expect(execCount()).toBe(50 + 3); // 50 first attempts + ONE chain of 3 retries, not 150
          expect(cache.pendingInvalidations()).toBe(0);
        });

        it('deduplicates repeated keys inside one call too', async () => {
          redis.down = true;

          await cache.invalidate([KEY, KEY, KEY]);

          expect(cache.pendingInvalidations()).toBe(1);
        });

        it('different keys are tracked separately', async () => {
          redis.down = true;

          await cache.invalidate([KEY, 'qik:v1:test:two']);

          expect(cache.pendingInvalidations()).toBe(2);
        });

        it('gives a newer failed write a fresh retry budget instead of the exhausted one', async () => {
          redis.down = true;
          await cache.invalidate([KEY]); // t=0: retries at 100, 300, 700, then give up
          await jest.advanceTimersByTimeAsync(100); // retry 1 fails
          await cache.invalidate([KEY]); // a newer write fails too: its budget starts over
          await jest.advanceTimersByTimeAsync(650); // t=750: past the ORIGINAL give-up time (t=700)

          expect(cache.pendingInvalidations()).toBe(1); // still trying
          redis.down = false;
          redis.store.set(KEY, 'v:stale');
          await jest.advanceTimersByTimeAsync(200); // the renewed chain's last retry (t=900)

          expect(redis.store.has(KEY)).toBe(false);
          expect(cache.pendingInvalidations()).toBe(0);
        });

        it('retries again when a newer write failed while an attempt was already running', async () => {
          const gate: { release: () => void } = { release: () => undefined };
          const held = new Promise<void>((resolve) => {
            gate.release = resolve;
          });
          let holdNext = false;
          const real = redis.asRedis();
          const slowRedis = new Proxy(real, {
            get(target, property) {
              if (property !== 'multi') {
                return Reflect.get(target, property) as unknown;
              }
              return () => {
                const transaction = target.multi();
                const exec = transaction.exec.bind(transaction);
                transaction.exec = async () => {
                  if (holdNext) {
                    holdNext = false;
                    await held; // this attempt is "in flight" until released
                  }
                  return exec();
                };
                return transaction;
              };
            },
          });
          const slow = build();
          const slowCache = new CacheService(slowRedis, {
            enabled: true,
            ttlSeconds: 30,
            cooldownMs: 5000,
            invalidationRetryDelaysMs: [100, 200, 400],
            now: () => clock,
          });
          redis.down = true;
          await slowCache.invalidate([KEY]); // fails: one retry pending
          redis.down = false;
          holdNext = true;
          await jest.advanceTimersByTimeAsync(100); // the retry starts and waits in flight

          redis.failNext('exec', 1);
          await slowCache.invalidate([KEY]); // newer write: its invalidation fails, merges
          expect(slowCache.pendingInvalidations()).toBe(1);
          gate.release(); // the in-flight attempt now succeeds, but it started BEFORE that write
          await jest.advanceTimersByTimeAsync(0);

          expect(slowCache.pendingInvalidations()).toBe(1); // not forgotten: it runs once more
          await jest.advanceTimersByTimeAsync(100);
          expect(slowCache.pendingInvalidations()).toBe(0);
          expect(execCount()).toBe(4); // 1st fail, held retry, newer write (fail), the extra retry
          slowCache.onApplicationShutdown();
          slow.onApplicationShutdown();
        });
      });

      describe('global limit of pending invalidations', () => {
        it('never holds more keys than the limit, however many different keys fail', async () => {
          const small = build({ maxPendingInvalidations: 5 });
          redis.down = true;

          for (let i = 0; i < 200; i++) {
            await small.invalidate([`qik:v1:test:key-${i}`]);
            expect(small.pendingInvalidations()).toBeLessThanOrEqual(5);
          }

          expect(small.pendingInvalidations()).toBe(5);
          expect(small.stats().invalidationsDropped).toBe(195);
          small.onApplicationShutdown();
        });

        it('says so once per episode, and only the kept keys are retried (3 retries each)', async () => {
          const small = build({ maxPendingInvalidations: 5 });
          redis.down = true;

          for (let i = 0; i < 20; i++) {
            await small.invalidate([`qik:v1:test:key-${i}`]);
          }
          await jest.advanceTimersByTimeAsync(100 + 200 + 400 + 1000);

          const droppedLogs = errorLog.mock.calls.filter(([message]) =>
            String(message).includes('Too many cache invalidations pending'),
          );
          expect(droppedLogs).toHaveLength(1);
          expect(execCount()).toBe(20 + 5 * 3);
          expect(small.pendingInvalidations()).toBe(0); // gave up: memory released, TTL takes over
          small.onApplicationShutdown();
        });

        it('a key that is already pending is never dropped by the limit', async () => {
          const small = build({ maxPendingInvalidations: 1 });
          redis.down = true;

          await small.invalidate([KEY]);
          await small.invalidate([KEY]);

          expect(small.stats().invalidationsDropped).toBe(0);
          expect(small.stats().invalidationsDeduplicated).toBe(1);
          small.onApplicationShutdown();
        });

        it('invalidation never throws, whether it is retried, merged or dropped', async () => {
          const small = build({ maxPendingInvalidations: 1 });
          redis.down = true;

          await expect(
            small.invalidate([KEY, 'qik:v1:test:two', 'qik:v1:test:three']),
          ).resolves.toBeUndefined();
          small.onApplicationShutdown();
        });
      });

      describe('recovery', () => {
        it('when Redis comes back, pending keys are invalidated, the stale entries disappear and the queue empties', async () => {
          const small = build({ maxPendingInvalidations: 3 });
          const keys = ['a', 'b', 'c'].map((name) => `qik:v1:test:${name}`);
          keys.forEach((key) => redis.store.set(key, 'v:stale'));
          redis.down = true;
          for (const key of keys) {
            await small.invalidate([key]);
          }
          expect(small.pendingInvalidations()).toBe(3);

          redis.down = false;
          await jest.advanceTimersByTimeAsync(100);

          expect(small.pendingInvalidations()).toBe(0);
          keys.forEach((key) => {
            expect(redis.store.has(key)).toBe(false);
            expect(redis.store.get(versionKey(key))).toBe('1');
          });
          small.onApplicationShutdown();
        });

        it('after recovery the limit is free again: new failures are retried, not dropped', async () => {
          const small = build({ maxPendingInvalidations: 2 });
          redis.down = true;
          await small.invalidate(['qik:v1:test:a']);
          await small.invalidate(['qik:v1:test:b']);
          await small.invalidate(['qik:v1:test:c']); // dropped
          expect(small.stats().invalidationsDropped).toBe(1);
          redis.down = false;
          await jest.advanceTimersByTimeAsync(100);
          expect(small.pendingInvalidations()).toBe(0);

          redis.down = true;
          await small.invalidate(['qik:v1:test:d']);

          expect(small.pendingInvalidations()).toBe(1);
          expect(small.stats().invalidationsDropped).toBe(1); // unchanged
          small.onApplicationShutdown();
        });
      });
    });

    it('never keeps the process alive: the retry timer is unrefâ€™d (real timers)', async () => {
      const slow = build({ invalidationRetryDelaysMs: [60_000] });
      const spy = jest.spyOn(globalThis, 'setTimeout');
      redis.down = true;

      await slow.invalidate([KEY]);

      const timer = spy.mock.results.at(-1)?.value as { hasRef(): boolean };
      expect(timer.hasRef()).toBe(false);
      slow.onApplicationShutdown();
    });

    it('logs one error per failure episode, not one per write', async () => {
      redis.down = true;

      await cache.invalidate([KEY]);
      await cache.invalidate([KEY]);
      await cache.invalidate([KEY]);

      expect(errorLog).toHaveBeenCalledTimes(1);
      expect(cache.stats().invalidationFailures).toBe(3);
    });
  });

  describe('degradation when Redis fails (a request never fails because of the cache)', () => {
    it('falls back to the loader when a read fails', async () => {
      redis.failNext('get', 1);

      const value = await cache.getOrLoad(KEY, stringCodec, () => Promise.resolve('from database'));

      expect(value).toBe('from database');
      expect(cache.stats().redisFailures).toBe(1);
    });

    it('falls back when only the VERSION read fails (the value read worked)', async () => {
      const original = redis.get.bind(redis);
      let reads = 0;
      redis.get = (key: string) =>
        ++reads === 2 ? Promise.reject(new Error('FakeRedis: version read failed')) : original(key);

      const value = await cache.getOrLoad(KEY, stringCodec, () => Promise.resolve('from database'));

      expect(value).toBe('from database');
      expect(cache.stats().redisFailures).toBe(1);
    });

    it('still returns the loaded value when only the STORE fails', async () => {
      redis.failNext('eval', 1);

      const value = await cache.getOrLoad(KEY, stringCodec, () => Promise.resolve('from database'));

      expect(value).toBe('from database');
      expect(redis.store.has(KEY)).toBe(false);
      expect(cache.stats().redisFailures).toBe(1);
    });

    it('skips Redis entirely during the cooldown, without paying a timeout per request', async () => {
      redis.down = true;
      await cache.getOrLoad(KEY, stringCodec, () => Promise.resolve('x')); // first failure starts the cooldown
      const commandsAfterFailure = redis.commands.length;

      for (let i = 0; i < 20; i++) {
        await cache.getOrLoad(KEY, stringCodec, () => Promise.resolve('x'));
      }

      expect(redis.commands.length).toBe(commandsAfterFailure); // not a single command sent
      expect(cache.stats().bypasses).toBe(20);
    });

    it('goes back to Redis once the cooldown has passed', async () => {
      redis.failNext('get', 1);
      await cache.getOrLoad(KEY, stringCodec, () => Promise.resolve('x'));

      clock += 5001;
      const value = await cache.getOrLoad(KEY, stringCodec, () => Promise.resolve('back'));

      expect(value).toBe('back');
      expect(redis.store.get(KEY)).toBe('v:back'); // caching works again
    });

    it('logs the outage once per episode', async () => {
      redis.down = true;

      for (let i = 0; i < 5; i++) {
        await cache.getOrLoad(KEY, stringCodec, () => Promise.resolve('x'));
        clock += 1;
      }

      expect(warnLog).toHaveBeenCalledTimes(1);
    });

    it('bypasses Redis when the client is not connected', async () => {
      redis.status = 'reconnecting';
      const load = jest.fn().mockResolvedValue('db');

      expect(await cache.getOrLoad(KEY, stringCodec, load)).toBe('db');
      expect(redis.commands).toEqual([]);
    });

    it('does not use Redis at all when disabled (the kill switch)', async () => {
      const disabled = build({ enabled: false });
      const load = jest.fn().mockResolvedValue('db');

      expect(await disabled.getOrLoad(KEY, stringCodec, load)).toBe('db');
      expect(await disabled.getOrLoad(KEY, stringCodec, load)).toBe('db');

      expect(load).toHaveBeenCalledTimes(2);
      expect(redis.commands).toEqual([]);
      disabled.onApplicationShutdown();
    });
  });
});
