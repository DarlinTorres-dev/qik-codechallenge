import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import type Redis from 'ioredis';

/** How a value is stored. `decode` returns undefined for anything it does not fully recognize. */
export interface CacheCodec<T> {
  encode(value: T): string;
  decode(raw: string): T | undefined;
}

export interface CacheOptions {
  /** Kill switch: false makes every read go straight to the loader (PostgreSQL). */
  enabled: boolean;
  /** Lifetime of an entry. Also the upper bound of staleness if an invalidation is ever lost. */
  ttlSeconds: number;
  /** After a Redis failure, reads skip the cache for this long instead of paying a timeout each. */
  cooldownMs: number;
  /** Delays between background retries of a failed invalidation (one retry per delay). */
  invalidationRetryDelaysMs?: readonly number[];
  /**
   * Upper bound of keys waiting for a background retry, across the whole service. Beyond it a new
   * key is not retried (and counted as dropped): its entry then expires by TTL.
   */
  maxPendingInvalidations?: number;
  /** Lifetime of the per-key version counters (must far exceed the slowest possible read). */
  versionTtlSeconds?: number;
  /** Clock, injectable for tests. */
  now?: () => number;
}

export interface CacheStats {
  hits: number;
  misses: number;
  /** Reads that skipped Redis altogether (disabled, cooling down, or not connected). */
  bypasses: number;
  redisFailures: number;
  /** Loaded values that were NOT stored because an invalidation happened meanwhile. */
  stalePopulationsPrevented: number;
  invalidations: number;
  invalidationFailures: number;
  /** Failed invalidations of a key that already had a retry pending (merged into it). */
  invalidationsDeduplicated: number;
  /** Failed invalidations NOT retried because the global pending limit was reached. */
  invalidationsDropped: number;
}

/** One key waiting for its background retries. */
interface PendingInvalidation {
  timer?: NodeJS.Timeout;
  /** Index (in the retry delays) of the attempt that is scheduled or running. */
  attempt: number;
  inFlight: boolean;
  /** Invalidated again while an attempt was running: that attempt may predate the newer write. */
  dirty: boolean;
}

const DEFAULT_RETRY_DELAYS_MS = [500, 2000, 5000] as const;
const DEFAULT_MAX_PENDING_INVALIDATIONS = 1000;
const DEFAULT_VERSION_TTL_SECONDS = 86_400;

/**
 * Store a loaded value ONLY IF the key's version is still the one the reader saw before it
 * started loading. Compare and set are one atomic step inside Redis: no invalidation can slip
 * between them.
 *   KEYS[1] = cache key, KEYS[2] = its version key
 *   ARGV[1] = version seen by the reader ('' when the version key did not exist)
 *   ARGV[2] = serialized value, ARGV[3] = ttl in seconds
 */
export const STORE_IF_UNCHANGED_SCRIPT = `
local current = redis.call('GET', KEYS[2])
if current == false then current = '' end
if current == ARGV[1] then
  redis.call('SET', KEYS[1], ARGV[2], 'EX', tonumber(ARGV[3]))
  return 1
end
return 0
`;

/**
 * Read-through cache for DERIVED data only. PostgreSQL stays the source of truth, and nothing
 * that decides money (balance validation, ownership) ever reads from here.
 *
 * Staleness is handled in three layers:
 *  1. Writers invalidate AFTER their database commit (never inside the transaction).
 *  2. A read that started before an invalidation can never store its (older) result afterwards:
 *     see `getOrLoad` and STORE_IF_UNCHANGED_SCRIPT.
 *  3. Entries expire after `ttlSeconds`, which bounds the damage of a lost invalidation, and
 *     failed invalidations are retried in the background.
 *
 * Redis problems never fail a request: reads fall back to the loader, and a failed invalidation
 * is logged and retried, never thrown (the database write it follows has already committed).
 */
@Injectable()
export class CacheService implements OnApplicationShutdown {
  private readonly logger = new Logger(CacheService.name);
  private readonly now: () => number;
  private readonly retryDelays: readonly number[];
  private readonly versionTtlSeconds: number;
  private readonly maxPending: number;
  /** Keys with a background retry in progress: at most one entry per key, at most `maxPending`. */
  private readonly pending = new Map<string, PendingInvalidation>();
  private coolingUntil = 0;
  private lastInvalidationLogAt = -Infinity;
  private lastDropLogAt = -Infinity;
  private readonly counters: CacheStats = {
    hits: 0,
    misses: 0,
    bypasses: 0,
    redisFailures: 0,
    stalePopulationsPrevented: 0,
    invalidations: 0,
    invalidationFailures: 0,
    invalidationsDeduplicated: 0,
    invalidationsDropped: 0,
  };

  constructor(
    private readonly redis: Redis,
    private readonly options: CacheOptions,
  ) {
    this.now = options.now ?? Date.now;
    this.retryDelays = options.invalidationRetryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
    this.versionTtlSeconds = options.versionTtlSeconds ?? DEFAULT_VERSION_TTL_SECONDS;
    this.maxPending = options.maxPendingInvalidations ?? DEFAULT_MAX_PENDING_INVALIDATIONS;
  }

  stats(): Readonly<CacheStats> {
    return { ...this.counters };
  }

  /** Keys currently waiting for a background invalidation retry (never above the global limit). */
  pendingInvalidations(): number {
    return this.pending.size;
  }

  /**
   * Returns the cached value, or loads it (from PostgreSQL) and caches it.
   *
   * The race this guards against: reader R starts, reads the OLD row from the database; writer W
   * commits and invalidates; R then stores its OLD value, and the cache serves stale data until
   * the TTL. To prevent it, R reads the key's version BEFORE it loads, and stores its result only
   * if that version is unchanged when it is done. W's invalidation bumps the version.
   *   - W invalidates after R's version read -> R's store is refused (stale write prevented);
   *   - W invalidates before R's version read -> W had already committed, so R loads fresh data.
   *
   * A `null` result is never cached. Errors thrown by `load` propagate untouched.
   */
  async getOrLoad<T>(
    key: string,
    codec: CacheCodec<T>,
    load: () => Promise<T | null>,
  ): Promise<T | null> {
    if (!this.options.enabled || this.isCoolingDown() || this.redis.status !== 'ready') {
      this.counters.bypasses++;
      return load();
    }

    let raw: string | null;
    try {
      raw = await this.redis.get(key);
    } catch (error) {
      return this.degrade('read', error, load);
    }
    if (raw !== null) {
      const cached = codec.decode(raw);
      if (cached !== undefined) {
        this.counters.hits++;
        return cached;
      }
      // Unrecognized payload (older format, corruption): treat it as a miss and overwrite it.
    }
    this.counters.misses++;

    // The version MUST be read before the loader runs: it is what makes the final store safe.
    let seenVersion: string;
    try {
      seenVersion = (await this.redis.get(versionKey(key))) ?? '';
    } catch (error) {
      return this.degrade('read', error, load);
    }

    const value = await load();
    if (value === null) {
      return null;
    }

    try {
      const stored = await this.redis.eval(
        STORE_IF_UNCHANGED_SCRIPT,
        2,
        key,
        versionKey(key),
        seenVersion,
        codec.encode(value),
        String(this.options.ttlSeconds),
      );
      if (stored === 0) {
        this.counters.stalePopulationsPrevented++;
      }
    } catch (error) {
      this.noteFailure('store', error); // the value is still returned: only the caching failed
    }
    return value;
  }

  /**
   * Invalidates keys AFTER the database commit that made them stale. Never throws: the write has
   * already happened, so a Redis problem here must not turn it into an error for the client.
   * Always attempted, even during a read cooldown or when the cache is disabled (a re-enabled
   * cache must not resurrect entries from before the switch).
   */
  async invalidate(keys: readonly string[]): Promise<void> {
    if (keys.length === 0) {
      return;
    }
    this.counters.invalidations++;
    try {
      await this.runInvalidation(keys);
    } catch (error) {
      this.counters.invalidationFailures++;
      if (this.now() - this.lastInvalidationLogAt >= Math.max(this.options.cooldownMs, 1000)) {
        this.lastInvalidationLogAt = this.now(); // one line per episode, not one per write
        this.logger.error(
          `Cache invalidation failed for ${keys.length} key(s); retrying in the background. Stale data ` +
            `may be served for up to ${this.options.ttlSeconds}s. Cause: ${describe(error)}`,
        );
      }
      for (const key of new Set(keys)) {
        this.requestRetry(key);
      }
    }
  }

  onApplicationShutdown(): void {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
    }
    this.pending.clear();
  }

  /** Bump every version and delete every entry in ONE atomic MULTI/EXEC. */
  private async runInvalidation(keys: readonly string[]): Promise<void> {
    const transaction = this.redis.multi();
    for (const key of keys) {
      transaction.incr(versionKey(key));
      transaction.expire(versionKey(key), this.versionTtlSeconds);
      transaction.del(key);
    }
    const results = await transaction.exec();
    if (!results) {
      throw new Error('Redis transaction was aborted');
    }
    for (const [commandError] of results) {
      if (commandError) {
        throw commandError; // one command of the MULTI failed
      }
    }
  }

  /**
   * A write whose invalidation just failed asks for a background retry of one key.
   *  - Deduplicated: a key already waiting keeps its single entry. The pending retry runs after
   *    this write's commit, so it covers it; the retry budget starts over for the newer write.
   *  - Bounded: at most `maxPending` keys wait at once. Beyond that the key is dropped (counted
   *    and logged once per episode): its entry still expires by TTL, which stays the last line
   *    of defense. Memory therefore cannot grow with the write rate while Redis is down.
   */
  private requestRetry(key: string): void {
    const existing = this.pending.get(key);
    if (existing) {
      this.counters.invalidationsDeduplicated++;
      existing.attempt = 0; // fresh budget for the newer write: the pending attempt counts as retry 1
      existing.dirty = existing.inFlight; // an attempt already running may predate that write
      return;
    }
    if (this.pending.size >= this.maxPending) {
      this.counters.invalidationsDropped++;
      if (this.now() - this.lastDropLogAt >= Math.max(this.options.cooldownMs, 1000)) {
        this.lastDropLogAt = this.now();
        this.logger.error(
          `Too many cache invalidations pending (${this.maxPending}); not retrying more. ` +
            `Those entries expire on their own within ${this.options.ttlSeconds}s.`,
        );
      }
      return;
    }
    const entry: PendingInvalidation = { attempt: 0, inFlight: false, dirty: false };
    this.pending.set(key, entry);
    this.armTimer(key, entry);
  }

  private armTimer(key: string, entry: PendingInvalidation): void {
    const delay = this.retryDelays[entry.attempt];
    if (delay === undefined) {
      this.pending.delete(key);
      this.logger.error(
        `Giving up on invalidating a key after ${this.retryDelays.length} retries; ` +
          `its entry expires on its own within ${this.options.ttlSeconds}s.`,
      );
      return;
    }
    entry.timer = setTimeout(() => void this.retry(key, entry), delay);
    entry.timer.unref(); // a pending retry must never keep the process alive
  }

  private async retry(key: string, entry: PendingInvalidation): Promise<void> {
    entry.inFlight = true;
    entry.dirty = false;
    let succeeded = true;
    try {
      await this.runInvalidation([key]);
    } catch {
      succeeded = false;
    }
    if (this.pending.get(key) !== entry) {
      return; // shut down meanwhile
    }
    entry.inFlight = false;
    if (succeeded && !entry.dirty) {
      this.pending.delete(key);
      this.logger.log(`Cache invalidation recovered on retry ${entry.attempt + 1}`);
      return;
    }
    // Failed, or succeeded but a newer write arrived while it ran: try again.
    entry.attempt = succeeded ? 0 : entry.attempt + 1;
    entry.dirty = false;
    this.armTimer(key, entry);
  }

  private isCoolingDown(): boolean {
    return this.now() < this.coolingUntil;
  }

  private degrade<T>(
    operation: string,
    error: unknown,
    load: () => Promise<T | null>,
  ): Promise<T | null> {
    this.noteFailure(operation, error);
    return load();
  }

  private noteFailure(operation: string, error: unknown): void {
    this.counters.redisFailures++;
    const alreadyCooling = this.isCoolingDown();
    this.coolingUntil = this.now() + this.options.cooldownMs;
    if (!alreadyCooling) {
      // Logged once per episode, not once per request.
      this.logger.warn(
        `Redis ${operation} failed (${describe(error)}); reads bypass the cache for ${this.options.cooldownMs}ms`,
      );
    }
  }
}

/** Version counter of a cache key. Never exposed to callers. */
export function versionKey(key: string): string {
  return `${key}:ver`;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown error';
}
