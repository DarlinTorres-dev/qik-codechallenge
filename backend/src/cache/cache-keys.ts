/**
 * Every cache key in one place. The `v1` segment is a format version: if a cached payload ever
 * changes shape, bump it and the old entries are simply never read again.
 *
 * Keys carry the identity they are about (account id, user id). They are NEVER an authorization
 * mechanism: callers always verify ownership against PostgreSQL before touching the cache.
 */
const PREFIX = 'qik:v1';

export const cacheKeys = {
  /** Balance, totals and entry count of one account. */
  accountSummary: (accountId: string): string => `${PREFIX}:summary:${accountId}`,
  /** The list of accounts of one user (it includes their balances). */
  userAccounts: (userId: string): string => `${PREFIX}:accounts:${userId}`,
  /** Fixed-window counters of the rate limiter. */
  rateLimit: (name: string, key: string): string => `${PREFIX}:rl:${name}:${key}`,
} as const;
