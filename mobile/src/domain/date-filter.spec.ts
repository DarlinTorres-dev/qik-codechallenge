import { formatDateTime, isFiltering, parseDateRange } from './date-filter';

describe('parseDateRange', () => {
  it('returns nothing for empty inputs (no filter)', () => {
    expect(parseDateRange('', '  ')).toEqual({ from: undefined, to: undefined, errors: {} });
  });

  it('turns days into the start and the end of the day, in the phone time zone, inclusive', () => {
    const range = parseDateRange('2026-03-05', '2026-03-05');

    expect(range.errors).toEqual({});
    expect(new Date(range.from as string).getTime()).toBe(
      new Date(2026, 2, 5, 0, 0, 0, 0).getTime(),
    );
    expect(new Date(range.to as string).getTime()).toBe(
      new Date(2026, 2, 5, 23, 59, 59, 999).getTime(),
    );
  });

  it('accepts only one of the two bounds', () => {
    expect(parseDateRange('2026-01-01', '').to).toBeUndefined();
    expect(parseDateRange('2026-01-01', '').from).toBeDefined();
    expect(parseDateRange('', '2026-01-31').from).toBeUndefined();
    expect(parseDateRange('', '2026-01-31').to).toBeDefined();
  });

  it.each(['2026/01/01', '01-01-2026', '2026-1-1', 'hoy', '2026-01-01T10:00', '20260101'])(
    'rejects the format %s',
    (text) => {
      expect(parseDateRange(text, '').errors.from).toBe('Usa el formato AAAA-MM-DD.');
      expect(parseDateRange('', text).errors.to).toBe('Usa el formato AAAA-MM-DD.');
    },
  );

  it.each(['2026-02-30', '2026-02-31', '2026-13-01', '2026-00-10', '2026-04-31', '2025-02-29'])(
    'rejects the impossible date %s instead of moving it',
    (text) => {
      expect(parseDateRange(text, '').errors.from).toBe('Esa fecha no existe.');
    },
  );

  it('accepts a real leap day', () => {
    expect(parseDateRange('2028-02-29', '').errors).toEqual({});
  });

  it('rejects a start after the end, and returns no usable bounds', () => {
    const range = parseDateRange('2026-05-10', '2026-05-09');

    expect(range.errors.from).toBe('La fecha inicial no puede ser posterior a la final.');
    expect(range.from).toBeUndefined();
  });

  it('reports each bad field separately', () => {
    const range = parseDateRange('nope', '2026-02-31');

    expect(range.errors.from).toBe('Usa el formato AAAA-MM-DD.');
    expect(range.errors.to).toBe('Esa fecha no existe.');
  });
});

describe('formatDateTime', () => {
  it('shows day/month/year and 24h time in the phone time zone', () => {
    expect(formatDateTime(new Date(2026, 11, 7, 14, 5).toISOString())).toBe('07/12/2026 14:05');
    expect(formatDateTime(new Date(2026, 0, 2, 0, 9).toISOString())).toBe('02/01/2026 00:09');
  });

  it('returns what it was given when it is not a date', () => {
    expect(formatDateTime('not a date')).toBe('not a date');
  });
});

describe('isFiltering', () => {
  it('is false for no filter and true for any type or date', () => {
    expect(isFiltering({})).toBe(false);
    expect(isFiltering({ type: undefined, from: undefined, to: undefined })).toBe(false);
    expect(isFiltering({ type: 'DEBIT' })).toBe(true);
    expect(isFiltering({ from: '2026-01-01T00:00:00.000Z' })).toBe(true);
    expect(isFiltering({ to: '2026-01-31T23:59:59.999Z' })).toBe(true);
  });
});
