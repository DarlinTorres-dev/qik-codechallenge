import type { Money } from '../../../common/money/money';
import type { Currency } from '../../accounts/domain/account';

/** Longest history one request may ask for (a leap year): it also bounds the cost of the query. */
export const MAX_HISTORY_DAYS = 366;

/** The balance of an account at the END of one calendar day. */
export interface BalancePoint {
  /** The calendar day in the requested time zone, as "YYYY-MM-DD". */
  date: string;
  /** `balanceAfter` of the last ledger entry recorded up to the end of that day. */
  balance: Money;
  /** How many ledger entries were recorded during that day. */
  entryCount: number;
}

export interface BalanceHistory {
  accountId: string;
  currency: Currency;
  timeZone: string;
  /** The balance when the first day shown begins: 0 if the account had no entries before it. */
  openingBalance: Money;
  /**
   * One point per day, oldest first, up to and including today. Never starts before the day the
   * account was opened: nothing is invented for days the account did not exist.
   */
  points: BalancePoint[];
}

export interface BalanceHistoryRequest {
  /** Whole days, today included: 1 to MAX_HISTORY_DAYS. */
  days: number;
  /** An IANA time zone name: it decides where one day ends and the next begins. */
  timeZone: string;
}

/**
 * `Area/City` names (`America/Santo_Domingo`, `Etc/GMT+4`) or `UTC`. Abbreviations and bare
 * offsets (`EST`, `+04`, `GMT-4`) are refused on purpose: PostgreSQL reads those POSIX-style, with
 * the sign inverted compared to what a person means, which would silently shift every day.
 */
const TIME_ZONE_PATTERN = /^(?:UTC|[A-Z][A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/;
const MAX_TIME_ZONE_LENGTH = 64;

export function isValidTimeZone(timeZone: string): boolean {
  if (timeZone.length > MAX_TIME_ZONE_LENGTH || !TIME_ZONE_PATTERN.test(timeZone)) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }); // throws RangeError for an unknown zone
    return true;
  } catch {
    return false;
  }
}
