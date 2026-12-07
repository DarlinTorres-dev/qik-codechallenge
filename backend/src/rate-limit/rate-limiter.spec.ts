import { Logger } from '@nestjs/common';
import { FakeRedis } from '../cache/testing/fake-redis';
import { RateLimiter } from './rate-limiter';

describe('RateLimiter', () => {
  let redis: FakeRedis;
  let clock: number;

  const build = (overrides: Partial<ConstructorParameters<typeof RateLimiter>[1]> = {}) =>
    new RateLimiter(redis.asRedis(), {
      limit: 3,
      windowMs: 60_000,
      cooldownMs: 5000,
      now: () => clock,
      ...overrides,
    });

  beforeEach(() => {
    clock = 1_000_000;
    redis = new FakeRedis(() => clock);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it('allows requests up to the limit and refuses the next one', async () => {
    const limiter = build();

    const decisions = [];
    for (let i = 0; i < 5; i++) {
      decisions.push((await limiter.hit('Resolver.method', 'user-1')).allowed);
    }

    expect(decisions).toEqual([true, true, true, false, false]);
  });

  it('reports the limit, what remains and when to retry', async () => {
    const limiter = build();

    const first = await limiter.hit('Resolver.method', 'user-1');
    await limiter.hit('Resolver.method', 'user-1');
    await limiter.hit('Resolver.method', 'user-1');
    const blocked = await limiter.hit('Resolver.method', 'user-1');

    expect(first).toMatchObject({ allowed: true, limit: 3, remaining: 2 });
    expect(blocked).toMatchObject({ allowed: false, remaining: 0 });
    expect(blocked.retryAfterSeconds).toBe(60);
  });

  it('keeps separate counters per scope and per identity', async () => {
    const limiter = build({ limit: 1 });

    expect((await limiter.hit('A.one', 'user-1')).allowed).toBe(true);
    expect((await limiter.hit('A.one', 'user-1')).allowed).toBe(false);
    expect((await limiter.hit('A.two', 'user-1')).allowed).toBe(true); // other handler
    expect((await limiter.hit('A.one', 'user-2')).allowed).toBe(true); // other user
  });

  it('opens a new window after the previous one ends', async () => {
    const limiter = build({ limit: 1 });
    await limiter.hit('A.one', 'user-1');
    expect((await limiter.hit('A.one', 'user-1')).allowed).toBe(false);

    clock += 60_001;

    expect((await limiter.hit('A.one', 'user-1')).allowed).toBe(true);
  });

  it('never reports less than 1 second to retry', async () => {
    const limiter = build({ limit: 1 });
    await limiter.hit('A.one', 'user-1');
    clock += 59_999; // 1 ms left in the window

    expect((await limiter.hit('A.one', 'user-1')).retryAfterSeconds).toBe(1);
  });

  describe('when Redis is unavailable it does NOT fail open', () => {
    it('keeps counting in memory and still refuses beyond the limit', async () => {
      redis.down = true;
      const limiter = build();

      const decisions = [];
      for (let i = 0; i < 5; i++) {
        decisions.push((await limiter.hit('A.one', 'user-1')).allowed);
      }

      expect(decisions).toEqual([true, true, true, false, false]);
    });

    it('does not ask Redis again during the cooldown', async () => {
      redis.down = true;
      const limiter = build();
      await limiter.hit('A.one', 'user-1');
      const commands = redis.commands.length;

      for (let i = 0; i < 10; i++) {
        await limiter.hit('A.one', 'user-2');
      }

      expect(redis.commands.length).toBe(commands);
    });

    it('returns to Redis after the cooldown', async () => {
      redis.failNext('eval', 1);
      const limiter = build();
      await limiter.hit('A.one', 'user-1');

      clock += 5001;
      await limiter.hit('A.one', 'user-1');

      expect(redis.commands.filter((command) => command === 'eval')).toHaveLength(2);
    });

    it('counts locally when the client is not connected', async () => {
      redis.status = 'connecting';
      const limiter = build({ limit: 1 });

      expect((await limiter.hit('A.one', 'user-1')).allowed).toBe(true);
      expect((await limiter.hit('A.one', 'user-1')).allowed).toBe(false);
      expect(redis.commands).toEqual([]);
    });

    it('the local window also expires', async () => {
      redis.down = true;
      const limiter = build({ limit: 1 });
      await limiter.hit('A.one', 'user-1');
      expect((await limiter.hit('A.one', 'user-1')).allowed).toBe(false);

      clock += 60_001;

      expect((await limiter.hit('A.one', 'user-1')).allowed).toBe(true);
    });

    it('sweeps expired local entries so memory cannot grow without bound', async () => {
      redis.down = true;
      const limiter = build({ windowMs: 1000 });
      for (let i = 0; i < 10_001; i++) {
        await limiter.hit('A.one', `user-${i}`);
      }
      clock += 2000; // every window above has ended

      await limiter.hit('A.one', 'user-new');

      const entries = (limiter as unknown as { local: Map<string, unknown> }).local.size;
      expect(entries).toBeLessThan(10);
    });
  });
});
