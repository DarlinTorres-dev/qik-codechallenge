import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import { type CacheCodec, CacheService, versionKey } from '../src/cache/cache.service';

/**
 * The cache race, against a REAL Redis (the real Lua script and MULTI/EXEC, not a model).
 *
 * The race: a reader starts, reads the OLD value from the database; a writer commits and
 * invalidates; the reader then stores its OLD value. Without protection the cache would serve
 * stale data until the TTL. These tests prove it is a real hazard (the naive pattern fails) and
 * that CacheService closes it.
 */
const codec: CacheCodec<number> = {
  encode: (value) => `n:${value}`,
  decode: (raw) => (raw.startsWith('n:') ? Number(raw.slice(2)) : undefined),
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** mulberry32: small deterministic PRNG, so a failing trial can be replayed from its seed. */
function prng(seed: number): (max: number) => number {
  let state = seed >>> 0;
  return (max) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) % max;
  };
}

/** A promise that can be settled from outside, to pause a reader at an exact point. */
function deferred<T = void>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

describe('cache race: a read in flight can never repopulate the cache with data older than a write', () => {
  let redis: Redis;
  let cache: CacheService;
  let key: string;

  beforeAll(() => {
    redis = new Redis({
      host: process.env.REDIS_HOST,
      port: Number(process.env.REDIS_PORT),
      db: Number(process.env.REDIS_DB), // 1: the isolated test database
    });
  });

  afterAll(async () => {
    await redis.quit();
  });

  beforeEach(() => {
    key = `qik:v1:racetest:${randomUUID()}`;
    cache = new CacheService(redis, { enabled: true, ttlSeconds: 30, cooldownMs: 5000 });
  });

  afterEach(async () => {
    cache.onApplicationShutdown();
    await redis.del(key, versionKey(key));
  });

  describe('CONTROL: the naive cache-aside pattern DOES serve stale data (the hazard is real)', () => {
    it('GET -> miss -> load -> SET repopulates an old value after the invalidation', async () => {
      let database = 'old';
      const readerReadTheDatabase = deferred();
      const writerFinished = deferred();

      // naive reader: no version, unconditional SET
      const naiveReader = (async () => {
        if ((await redis.get(key)) === null) {
          const loaded = database; // reads the OLD row
          readerReadTheDatabase.resolve();
          await writerFinished.promise; // slow: the write happens meanwhile
          await redis.set(key, loaded, 'EX', 30); // ...and the old value is stored AFTER the invalidation
        }
      })();

      await readerReadTheDatabase.promise;
      database = 'new'; // the writer commits...
      await redis.del(key); // ...and invalidates the naive way
      writerFinished.resolve();
      await naiveReader;

      expect(await redis.get(key)).toBe('old'); // STALE: the cache now disagrees with the database
      expect(database).toBe('new');
    });
  });

  describe('CacheService closes the race', () => {
    it('the in-flight reader still answers, but does NOT store its old value; the next read is fresh', async () => {
      let database = 0;
      const readerHoldsOldValue = deferred();
      const release = deferred();

      const inFlight = cache.getOrLoad(key, codec, async () => {
        const old = database; // reads 0
        readerHoldsOldValue.resolve();
        await release.promise; // a writer commits and invalidates in the meantime
        return old;
      });

      await readerHoldsOldValue.promise;
      database = 1; // the write commits...
      await cache.invalidate([key]); // ...then invalidates, AFTER the commit
      release.resolve();

      expect(await inFlight).toBe(0); // it started before the write: an old answer is acceptable
      expect(await redis.get(key)).toBeNull(); // but it was NOT cached
      expect(cache.stats().stalePopulationsPrevented).toBe(1);

      const next = await cache.getOrLoad(key, codec, () => Promise.resolve(database));
      expect(next).toBe(1); // fresh, not the old 0
      expect(await redis.get(key)).toBe('n:1');
    });

    it('several readers in flight across one write: none of them can store its old value', async () => {
      let database = 0;
      const gate = deferred();
      const holding: Promise<void>[] = [];

      const readers = Array.from({ length: 8 }, () => {
        const holds = deferred();
        holding.push(holds.promise);
        return cache.getOrLoad(key, codec, async () => {
          const old = database;
          holds.resolve();
          await gate.promise;
          return old;
        });
      });
      await Promise.all(holding);
      database = 1;
      await cache.invalidate([key]);
      gate.resolve();
      await Promise.all(readers);

      expect(await redis.get(key)).toBeNull();
      expect(cache.stats().stalePopulationsPrevented).toBe(8);
      expect(await cache.getOrLoad(key, codec, () => Promise.resolve(database))).toBe(1);
    });

    it('stores normally when the invalidation happened BEFORE the reader started (it reads fresh data)', async () => {
      let database = 0;
      database = 1;
      await cache.invalidate([key]);

      const value = await cache.getOrLoad(key, codec, () => Promise.resolve(database));

      expect(value).toBe(1);
      expect(await redis.get(key)).toBe('n:1');
      expect(cache.stats().stalePopulationsPrevented).toBe(0);
    });

    it('stores normally when nothing was invalidated while the reader loaded', async () => {
      const value = await cache.getOrLoad(key, codec, async () => {
        await sleep(20);
        return 7;
      });

      expect(value).toBe(7);
      expect(await redis.get(key)).toBe('n:7');
    });

    it('an invalidation of a DIFFERENT key never blocks the store', async () => {
      const other = `${key}:other`;

      await cache.getOrLoad(key, codec, async () => {
        await cache.invalidate([other]);
        return 3;
      });

      expect(await redis.get(key)).toBe('n:3');
      await redis.del(other, versionKey(other));
    });

    it('a second write while another read is in flight is also covered (two invalidations)', async () => {
      let database = 0;
      const holds = deferred();
      const release = deferred();
      const inFlight = cache.getOrLoad(key, codec, async () => {
        const old = database;
        holds.resolve();
        await release.promise;
        return old;
      });

      await holds.promise;
      database = 1;
      await cache.invalidate([key]);
      database = 2;
      await cache.invalidate([key]);
      release.resolve();
      await inFlight;

      expect(await redis.get(key)).toBeNull();
      expect(await redis.get(versionKey(key))).toBe('2');
    });
  });

  describe('the real Redis primitives behave as the design assumes', () => {
    it('50 concurrent invalidations bump the version exactly 50 times (INCR is atomic)', async () => {
      await Promise.all(Array.from({ length: 50 }, () => cache.invalidate([key])));

      expect(await redis.get(versionKey(key))).toBe('50');
    });

    it('an invalidation removes the entry and bumps the version in one atomic step', async () => {
      await redis.set(key, 'n:5', 'EX', 30);

      await cache.invalidate([key]);

      expect(await redis.get(key)).toBeNull();
      expect(await redis.get(versionKey(key))).toBe('1');
    });

    it('version counters expire on their own (they are bookkeeping, not data)', async () => {
      await cache.invalidate([key]);

      const ttl = await redis.ttl(versionKey(key));

      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(86_400);
    });

    it('entries carry the configured TTL and really expire', async () => {
      const shortLived = new CacheService(redis, {
        enabled: true,
        ttlSeconds: 1,
        cooldownMs: 5000,
      });

      await shortLived.getOrLoad(key, codec, () => Promise.resolve(9));
      expect(await redis.ttl(key)).toBeLessThanOrEqual(1);
      await sleep(1200);

      expect(await redis.get(key)).toBeNull();
      shortLived.onApplicationShutdown();
    });

    it('overwrites a corrupt payload instead of serving it', async () => {
      await redis.set(key, 'this is not a valid payload', 'EX', 30);

      const value = await cache.getOrLoad(key, codec, () => Promise.resolve(4));

      expect(value).toBe(4);
      expect(await redis.get(key)).toBe('n:4');
    });

    it('carries multi-byte text intact', async () => {
      const text: CacheCodec<string> = { encode: (v) => v, decode: (raw) => raw };
      const original = 'Ñandú ☃ 💰 "quoted"';

      await cache.getOrLoad(key, text, () => Promise.resolve(original));

      expect(await cache.getOrLoad(key, text, () => Promise.resolve('NOT USED'))).toBe(original);
    });
  });

  describe('PROPERTY: under random interleavings the cache never outlives a completed write', () => {
    /**
     * A tiny "database" (a counter) with writers that bump it and then invalidate, and readers
     * with random start times and random load latencies. Invariants checked on every trial:
     *   I1  a reader that STARTED after write k had been fully invalidated returns a value >= k;
     *   I2  once everything is done, the cache holds nothing older than the database.
     */
    const TRIALS = 150;

    it(`holds in ${TRIALS} randomized trials (replayable by seed)`, async () => {
      const violations: string[] = [];
      let prevented = 0;

      for (let trial = 0; trial < TRIALS; trial++) {
        const seed = 1000 + trial;
        const random = prng(seed);
        const trialKey = `${key}:trial:${trial}`;
        const trialCache = new CacheService(redis, {
          enabled: true,
          ttlSeconds: 30,
          cooldownMs: 5000,
        });
        const database = { value: 0 };
        let completedWrites = 0; // writes whose invalidation has FINISHED
        const readings: { floor: number; value: number }[] = [];

        const writer = async (): Promise<void> => {
          for (let w = 0; w < 3; w++) {
            await sleep(random(4));
            database.value++; // the commit
            const committed = database.value;
            await sleep(random(3)); // the gap between commit and invalidation
            await trialCache.invalidate([trialKey]);
            completedWrites = Math.max(completedWrites, committed);
          }
        };
        const reader = async (): Promise<void> => {
          await sleep(random(12));
          const floor = completedWrites;
          const value = await trialCache.getOrLoad(trialKey, codec, async () => {
            const read = database.value; // a snapshot taken NOW...
            await sleep(random(8)); // ...returned LATER (a slow query)
            return read;
          });
          readings.push({ floor, value: value ?? -1 });
        };

        await Promise.all([writer(), ...Array.from({ length: 6 }, reader)]);

        for (const { floor, value } of readings) {
          if (value < floor) {
            violations.push(
              `seed ${seed}: a reader started after write ${floor} completed but got ${value}`,
            );
          }
        }
        const cached = await redis.get(trialKey);
        if (cached !== null && Number(cached.slice(2)) !== database.value) {
          violations.push(
            `seed ${seed}: cache holds ${cached} but the database is at ${database.value}`,
          );
        }
        prevented += trialCache.stats().stalePopulationsPrevented;
        trialCache.onApplicationShutdown();
        await redis.del(trialKey, versionKey(trialKey));
      }

      expect(violations).toEqual([]);
      // The trials really exercised the race: refused stores happened.
      expect(prevented).toBeGreaterThan(0);
    }, 60_000);
  });
});
