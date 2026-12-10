import type { BalancePoint } from './types';

/** The periods the screen offers, in days. The API accepts up to 366. */
export const HISTORY_PERIODS = [7, 30, 90] as const;
export type HistoryPeriod = (typeof HISTORY_PERIODS)[number];
export const DEFAULT_HISTORY_PERIOD: HistoryPeriod = 30;

const DECIMAL = /^(\d+)(?:\.(\d{1,2}))?$/;

/**
 * Exact whole cents of an API amount ("1500.5" -> 150050n). Pure string and bigint work: an amount
 * is never turned into a JavaScript number, so no cent can be lost to floating point.
 * Null when the text is not a plain non-negative decimal.
 */
export function toCents(decimal: string): bigint | null {
  const match = DECIMAL.exec(decimal);
  if (!match) {
    return null;
  }
  const [, whole = '0', fraction = ''] = match;
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

/** The decimal text of a non-negative number of cents (150050n -> "1500.50"). */
export function fromCents(cents: bigint): string {
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;
}

/** Which way a balance moved. `null` means it did not move: there is no sign to show. */
export type ChangeDirection = 'credit' | 'debit' | null;

export interface Change {
  direction: ChangeDirection;
  /** Always non-negative: the direction carries the sign. */
  amount: string;
}

const NO_CHANGE: Change = { direction: null, amount: '0.00' };

/** How much a balance moved between two API amounts, exactly. */
export function changeBetween(from: string, to: string): Change {
  const before = toCents(from);
  const after = toCents(to);
  if (before === null || after === null || before === after) {
    return NO_CHANGE;
  }
  return after > before
    ? { direction: 'credit', amount: fromCents(after - before) }
    : { direction: 'debit', amount: fromCents(before - after) };
}

export interface DailyBalance {
  point: BalancePoint;
  /** What the day did to the balance: from the previous close (or the opening balance) to this one. */
  change: Change;
}

/** Pairs every day with its change from the day before. Oldest first, as the API sends it. */
export function dailyBalances(
  openingBalance: string,
  points: readonly BalancePoint[],
): DailyBalance[] {
  return points.map((point, index) => ({
    point,
    change: changeBetween(
      index === 0 ? openingBalance : (points[index - 1]?.balance ?? ''),
      point.balance,
    ),
  }));
}

/** The smallest bar still visible, so a tiny balance next to a huge one does not vanish. */
const MIN_VISIBLE_PERCENT = 3;

/**
 * Bar heights, as whole percentages of the highest balance shown. The scale starts at ZERO (a
 * balance is never negative), so the bars are an honest picture, not a zoomed one. The ratio is
 * computed in bigint: only the final 0-100 height, which is a drawing measure and not money, is
 * an ordinary number.
 */
export function barHeights(points: readonly BalancePoint[]): number[] {
  const balances = points.map((point) => toCents(point.balance) ?? 0n);
  const highest = balances.reduce((max, cents) => (cents > max ? cents : max), 0n);
  return balances.map((cents) => {
    if (highest === 0n || cents === 0n) {
      return 0;
    }
    return Math.max(MIN_VISIBLE_PERCENT, Number((cents * 100n) / highest));
  });
}

/** "2026-12-08" -> "08/12/2026". Plain text work: parsing it as a Date would shift it by time zone. */
export function formatDay(day: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : day;
}

/** The same IANA shape the API accepts: `UTC` or `Area/City`. Anything else would be refused. */
const IANA_TIME_ZONE = /^(?:UTC|[A-Z][A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+)$/;

function systemTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

/**
 * The time zone of the device: it decides where each day starts and ends. If the runtime cannot
 * say (or says something the API would not accept), UTC is used instead of failing the screen.
 */
export function deviceTimeZone(read: () => string | undefined = systemTimeZone): string {
  const zone = read();
  return zone !== undefined && IANA_TIME_ZONE.test(zone) ? zone : 'UTC';
}
