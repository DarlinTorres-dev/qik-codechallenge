import { Logger } from '@nestjs/common';
import type Redis from 'ioredis';
import { cacheKeys } from '../cache/cache-keys';

export interface RateLimiterOptions {
  /** Requests allowed per window, per (scope, identity). */
  limit: number;
  windowMs: number;
  /** After a Redis failure, use the local counter for this long instead of retrying Redis. */
  cooldownMs: number;
  now?: () => number;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Seconds until the current window ends (what a blocked caller should wait). */
  retryAfterSeconds: number;
}

/**
 * Fixed-window counter, atomic in Redis: INCR, and set the expiry on the first hit, in one step
 * (no window can be left without an expiry). Returns {hits, remaining milliseconds}.
 */
export const COUNT_HIT_SCRIPT = `
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return { hits, redis.call('PTTL', KEYS[1]) }
`;

/**
 * Counts requests per (scope, identity) in Redis, so that every API instance shares the same
 * budget. If Redis is unavailable it does NOT fail open: it keeps counting in memory, per
 * instance (a weaker limit, but a limit), and returns to Redis after the cooldown.
 */
export class RateLimiter {
  private readonly logger = new Logger(RateLimiter.name);
  private readonly now: () => number;
  private readonly local = new Map<string, { hits: number; resetAt: number }>();
  private redisDownUntil = 0;

  constructor(
    private readonly redis: Redis,
    private readonly options: RateLimiterOptions,
  ) {
    this.now = options.now ?? Date.now;
  }

  async hit(scope: string, identity: string): Promise<RateLimitDecision> {
    const key = cacheKeys.rateLimit(scope, identity);
    if (this.now() >= this.redisDownUntil && this.redis.status === 'ready') {
      try {
        const [hits, ttlMs] = (await this.redis.eval(
          COUNT_HIT_SCRIPT,
          1,
          key,
          String(this.options.windowMs),
        )) as [number, number];
        return this.decide(hits, ttlMs);
      } catch (error) {
        this.redisDownUntil = this.now() + this.options.cooldownMs;
        this.logger.warn(
          `Redis rate limiter unavailable (${error instanceof Error ? error.message : 'unknown error'}); ` +
            `counting locally for ${this.options.cooldownMs}ms`,
        );
      }
    }
    return this.hitLocally(key);
  }

  private hitLocally(key: string): RateLimitDecision {
    const now = this.now();
    if (this.local.size > 10_000) {
      for (const [stale, entry] of this.local) {
        if (entry.resetAt <= now) {
          this.local.delete(stale);
        }
      }
    }
    let entry = this.local.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { hits: 0, resetAt: now + this.options.windowMs };
      this.local.set(key, entry);
    }
    entry.hits++;
    return this.decide(entry.hits, entry.resetAt - now);
  }

  private decide(hits: number, ttlMs: number): RateLimitDecision {
    const { limit } = this.options;
    return {
      allowed: hits <= limit,
      limit,
      remaining: Math.max(0, limit - hits),
      retryAfterSeconds: Math.max(1, Math.ceil(ttlMs / 1000)),
    };
  }
}
