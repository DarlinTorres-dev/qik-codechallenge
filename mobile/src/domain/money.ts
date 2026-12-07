import type { Currency } from './types';

const DECIMAL = /^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/;

const SYMBOLS: Record<Currency, string> = { DOP: 'RD$', USD: 'US$' };

/**
 * Formats an exact decimal string from the API ("1500.5") for display ("RD$ 1,500.50").
 * Pure string work: the amount is never converted to a JavaScript number, so no cent can be
 * lost to floating point. Anything that is not a plain non-negative decimal is shown as received.
 */
export function formatMoney(amount: string, currency: Currency): string {
  const match = DECIMAL.exec(amount);
  if (!match) {
    return `${SYMBOLS[currency]} ${amount}`;
  }
  const whole = (match[1] ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const cents = (match[2] ?? '').padEnd(2, '0');
  return `${SYMBOLS[currency]} ${whole}.${cents}`;
}
