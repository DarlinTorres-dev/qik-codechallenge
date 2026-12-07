import { exclusiveEndOfMillisecond } from './date-bounds';

const MAX_DATE_MS = 8_640_000_000_000_000; // +275760-09-13T00:00:00.000Z, the largest valid Date
const MIN_DATE_MS = -8_640_000_000_000_000;

describe('exclusiveEndOfMillisecond', () => {
  it.each([
    ['a plain instant', '2026-03-01T12:00:00.123Z', '2026-03-01T12:00:00.124Z'],
    ['an instant on a whole second', '2026-03-01T12:00:00.000Z', '2026-03-01T12:00:00.001Z'],
    ['the last millisecond of a second', '2026-03-01T12:00:00.999Z', '2026-03-01T12:00:01.000Z'],
    ['the last millisecond of a day', '2026-03-01T23:59:59.999Z', '2026-03-02T00:00:00.000Z'],
    ['the last millisecond of a year', '2026-12-31T23:59:59.999Z', '2027-01-01T00:00:00.000Z'],
    ['a leap day', '2028-02-29T23:59:59.999Z', '2028-03-01T00:00:00.000Z'],
    ['the epoch', '1970-01-01T00:00:00.000Z', '1970-01-01T00:00:00.001Z'],
    ['an instant before the epoch', '1969-12-31T23:59:59.999Z', '1970-01-01T00:00:00.000Z'],
    ['year 9999', '9999-12-31T23:59:59.999Z', '+010000-01-01T00:00:00.000Z'],
  ])('adds exactly one millisecond to %s', (_label, to, expected) => {
    expect(exclusiveEndOfMillisecond(new Date(to))?.toISOString()).toBe(expected);
  });

  it('does not mutate the date it is given', () => {
    const to = new Date('2026-03-01T12:00:00.123Z');

    exclusiveEndOfMillisecond(to);

    expect(to.toISOString()).toBe('2026-03-01T12:00:00.123Z');
  });

  it('returns a new Date, never the same instance', () => {
    const to = new Date('2026-03-01T12:00:00.123Z');

    expect(exclusiveEndOfMillisecond(to)).not.toBe(to);
  });

  describe('overflow of the largest representable Date', () => {
    it('the millisecond before the maximum still gets its exclusive end: the maximum itself', () => {
      const end = exclusiveEndOfMillisecond(new Date(MAX_DATE_MS - 1));

      expect(end?.getTime()).toBe(MAX_DATE_MS);
    });

    it('returns null for the maximum itself instead of an Invalid Date: no upper bound is needed', () => {
      expect(exclusiveEndOfMillisecond(new Date(MAX_DATE_MS))).toBeNull();
    });

    it('never produces an Invalid Date for any value at or near the maximum', () => {
      for (const offset of [-2, -1, 0]) {
        const end = exclusiveEndOfMillisecond(new Date(MAX_DATE_MS + offset));

        expect(end === null || !Number.isNaN(end.getTime())).toBe(true);
      }
    });

    it('works at the smallest representable Date', () => {
      expect(exclusiveEndOfMillisecond(new Date(MIN_DATE_MS))?.getTime()).toBe(MIN_DATE_MS + 1);
    });
  });

  describe('invalid input', () => {
    it.each([
      ['an Invalid Date', new Date('not a date')],
      ['NaN', new Date(NaN)],
    ])('throws a RangeError for %s instead of building a bogus bound', (_label, invalid) => {
      expect(() => exclusiveEndOfMillisecond(invalid)).toThrow(RangeError);
    });
  });

  it('the bound is strictly after every microsecond of the named millisecond', () => {
    const to = new Date('2026-03-01T12:00:00.123Z');
    const end = exclusiveEndOfMillisecond(to)?.getTime() ?? 0;

    // .123000 and .123999 (in microseconds) both lie before the exclusive end, .124000 does not.
    const toMs = to.getTime();
    expect(toMs + 0.999).toBeLessThan(end);
    expect(end - toMs).toBe(1);
  });
});
