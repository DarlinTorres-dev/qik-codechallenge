import { Money } from '../common/money/money';

/**
 * Helpers for decoding what comes out of Redis. Cached data is UNTRUSTED input: it may be from an
 * older format, truncated, or tampered with. A decoder either rebuilds a fully valid value or
 * returns undefined (the cache then behaves as a miss); it never throws and never guesses.
 */

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parses JSON, returning undefined instead of throwing. */
export function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/** A whole number of cents written as a decimal string -> Money, or undefined if it is not one. */
export function moneyFromCentsString(value: unknown): Money | undefined {
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,18})$/.test(value)) {
    return undefined;
  }
  try {
    return Money.fromCents(BigInt(value));
  } catch {
    return undefined; // above the BIGINT maximum
  }
}

/** Only an exact ISO-8601 instant as produced by Date#toISOString (so it round-trips). */
export function dateFromIso(value: unknown): Date | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString() === value ? date : undefined;
}

export function enumValue<T extends string>(
  allowed: Record<string, T>,
  value: unknown,
): T | undefined {
  return typeof value === 'string' && (Object.values(allowed) as string[]).includes(value)
    ? (value as T)
    : undefined;
}

export function stringOf(value: unknown, maxLength: number): string | undefined {
  return typeof value === 'string' && value.length <= maxLength ? value : undefined;
}
