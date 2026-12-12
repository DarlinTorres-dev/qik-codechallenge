import type { RedisOptions } from 'ioredis';

export interface RedisConnectionSettings {
  host: string;
  port: number;
  db: number;
  /** Managed Redis requires AUTH. Leave unset for a local Redis without a password. */
  password?: string;
  /** Managed Redis (e.g. Upstash) accepts TLS connections only. */
  tls: boolean;
  /** Per-command deadline (ms): a hung Redis must not hang requests. */
  commandTimeoutMs: number;
}

/**
 * ioredis options for the application's Redis client. Kept as a pure function so the
 * authentication and TLS rules can be unit-tested without a running Redis.
 *
 * `password` and `tls` are added ONLY when configured: sending AUTH to a Redis that has no
 * password is an error, and a plain-text local Redis must keep working with the defaults.
 */
export function buildRedisOptions(settings: RedisConnectionSettings): RedisOptions {
  const { host, port, db, password, tls, commandTimeoutMs } = settings;
  return {
    host,
    port,
    db,
    ...(password ? { password } : {}),
    // An empty `tls` object is enough: Node derives the SNI name and the certificate hostname
    // check from `host`, and certificate verification stays ON (rejectUnauthorized defaults to true).
    ...(tls ? { tls: {} } : {}),
    // Fail fast instead of queueing commands forever while Redis is down: Redis is a
    // cache here, so callers must be able to degrade to PostgreSQL quickly.
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 2000,
    // A connected but HUNG Redis must not hang requests either: every command has a deadline.
    commandTimeout: commandTimeoutMs,
    retryStrategy: (attempt) => Math.min(attempt * 200, 2000),
  };
}
