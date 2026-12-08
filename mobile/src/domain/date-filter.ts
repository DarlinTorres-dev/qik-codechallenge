import type { TransactionFilter } from './types';

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface DateRangeResult {
  from?: string;
  to?: string;
  errors: { from?: string; to?: string };
}

/**
 * Turns a calendar day typed as AAAA-MM-DD into instants for the API, in the phone's own time
 * zone: the start of the first day (00:00:00.000) and the end of the last (23:59:59.999), both
 * inclusive. Impossible dates such as 2026-02-31 are rejected, not silently moved.
 */
function parseDay(text: string, edge: 'start' | 'end'): { iso?: string; error?: string } {
  const match = DAY.exec(text.trim());
  if (!match) {
    return { error: 'Usa el formato AAAA-MM-DD.' };
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date =
    edge === 'start'
      ? new Date(year, month - 1, day, 0, 0, 0, 0)
      : new Date(year, month - 1, day, 23, 59, 59, 999);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return { error: 'Esa fecha no existe.' };
  }
  return { iso: date.toISOString() };
}

export function parseDateRange(fromText: string, toText: string): DateRangeResult {
  const errors: DateRangeResult['errors'] = {};
  let from: string | undefined;
  let to: string | undefined;

  if (fromText.trim()) {
    const parsed = parseDay(fromText, 'start');
    from = parsed.iso;
    errors.from = parsed.error;
  }
  if (toText.trim()) {
    const parsed = parseDay(toText, 'end');
    to = parsed.iso;
    errors.to = parsed.error;
  }
  if (from && to && from > to) {
    errors.from = 'La fecha inicial no puede ser posterior a la final.';
  }
  return { from: errors.from ? undefined : from, to: errors.to ? undefined : to, errors };
}

const pad = (value: number): string => String(value).padStart(2, '0');

/** "07/12/2026 14:05", in the phone's time zone. Deterministic: no Intl needed. */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Whether the list is being narrowed by a type or a date range. */
export function isFiltering(filter: TransactionFilter): boolean {
  return filter.type !== undefined || filter.from !== undefined || filter.to !== undefined;
}
