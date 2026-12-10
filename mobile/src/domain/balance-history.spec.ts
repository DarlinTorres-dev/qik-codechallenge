import {
  barHeights,
  changeBetween,
  dailyBalances,
  deviceTimeZone,
  formatDay,
  fromCents,
  HISTORY_PERIODS,
  toCents,
} from './balance-history';
import type { BalancePoint } from './types';

const point = (date: string, balance: string, entryCount = 0): BalancePoint => ({
  date,
  balance,
  entryCount,
});

describe('toCents / fromCents (exact money arithmetic)', () => {
  it.each([
    ['0', 0n],
    ['0.00', 0n],
    ['0.5', 50n],
    ['0.05', 5n],
    ['1500.5', 150050n],
    ['1500.50', 150050n],
    ['79.80', 7980n],
    ['92233720368547758.07', 9223372036854775807n], // the BIGINT maximum: beyond any float
  ])('reads %s as %s cents', (decimal, cents) => {
    expect(toCents(decimal)).toBe(cents);
  });

  it.each(['', 'abc', '-1.00', '1,000.00', '1.234', '.5', '5.', ' 5', '1e3', 'NaN'])(
    'refuses %p instead of guessing a number',
    (text) => {
      expect(toCents(text)).toBeNull();
    },
  );

  it('writes cents back as a two-decimal string, padding and keeping every digit', () => {
    expect(fromCents(0n)).toBe('0.00');
    expect(fromCents(5n)).toBe('0.05');
    expect(fromCents(50n)).toBe('0.50');
    expect(fromCents(150050n)).toBe('1500.50');
    expect(fromCents(9223372036854775807n)).toBe('92233720368547758.07');
  });

  it('round-trips without losing a cent', () => {
    for (const decimal of ['0.01', '0.10', '0.30', '99.99', '100.00', '90071992547409.93']) {
      expect(fromCents(toCents(decimal) ?? -1n)).toBe(decimal);
    }
  });
});

describe('changeBetween', () => {
  it('measures a rise and a fall exactly, with the sign carried by the direction', () => {
    expect(changeBetween('69.75', '79.80')).toEqual({ direction: 'credit', amount: '10.05' });
    expect(changeBetween('79.80', '69.75')).toEqual({ direction: 'debit', amount: '10.05' });
  });

  it('is exactly 0.10 -> 0.30 = +0.20 (a float says 0.19999999999999998)', () => {
    expect(changeBetween('0.10', '0.30')).toEqual({ direction: 'credit', amount: '0.20' });
  });

  it('says nothing moved when the balances are equal, however they were written', () => {
    expect(changeBetween('5', '5.00')).toEqual({ direction: null, amount: '0.00' });
  });

  it('shows no change rather than a made-up one when an amount is not understood', () => {
    expect(changeBetween('abc', '5.00')).toEqual({ direction: null, amount: '0.00' });
  });

  it('keeps every cent of the largest balances', () => {
    expect(changeBetween('0.00', '92233720368547758.07')).toEqual({
      direction: 'credit',
      amount: '92233720368547758.07',
    });
  });
});

describe('dailyBalances', () => {
  it('compares the first day with the opening balance and each next day with the one before', () => {
    const days = dailyBalances('69.75', [
      point('2026-12-06', '69.80', 1),
      point('2026-12-07', '69.80'),
      point('2026-12-08', '59.80', 1),
    ]);

    expect(days.map((d) => [d.point.date, d.change])).toEqual([
      ['2026-12-06', { direction: 'credit', amount: '0.05' }],
      ['2026-12-07', { direction: null, amount: '0.00' }],
      ['2026-12-08', { direction: 'debit', amount: '10.00' }],
    ]);
  });

  it('keeps the order it was given (the API sends oldest first)', () => {
    const days = dailyBalances('0.00', [point('2026-12-01', '1.00'), point('2026-12-02', '2.00')]);

    expect(days.map((d) => d.point.date)).toEqual(['2026-12-01', '2026-12-02']);
  });

  it('is empty for no days', () => {
    expect(dailyBalances('0.00', [])).toEqual([]);
  });
});

describe('barHeights', () => {
  it('scales from ZERO to the highest balance, so the bars are not a zoomed picture', () => {
    expect(barHeights([point('a', '0.00'), point('b', '50.00'), point('c', '100.00')])).toEqual([
      0, 50, 100,
    ]);
  });

  it('keeps a small balance visible next to a huge one', () => {
    const [tiny, huge] = barHeights([point('a', '0.01'), point('b', '1000000.00')]);

    expect(huge).toBe(100);
    expect(tiny).toBeGreaterThan(0);
  });

  it('draws nothing but zero ticks when every balance is zero (no division by zero)', () => {
    expect(barHeights([point('a', '0.00'), point('b', '0')])).toEqual([0, 0]);
  });

  it('does not lose precision on balances a float cannot tell apart', () => {
    // 90071992547409.93 and 90071992547409.92 are the same JavaScript number; here they are not.
    const [a, b] = barHeights([point('a', '90071992547409.92'), point('b', '90071992547409.93')]);

    expect(b).toBe(100);
    expect(a).toBe(99); // 99.999999999...% floors to 99: still distinguishable from the highest
  });

  it('is empty for no points', () => {
    expect(barHeights([])).toEqual([]);
  });
});

describe('formatDay', () => {
  it('writes a day as DD/MM/AAAA without going through a Date (no time zone can shift it)', () => {
    expect(formatDay('2026-12-08')).toBe('08/12/2026');
    expect(formatDay('2027-01-01')).toBe('01/01/2027');
  });

  it('shows anything else as received', () => {
    expect(formatDay('hoy')).toBe('hoy');
  });
});

describe('deviceTimeZone', () => {
  it.each(['America/Santo_Domingo', 'Asia/Kolkata', 'Etc/GMT+4', 'UTC'])(
    'uses the IANA name the device reports: %s',
    (zone) => {
      expect(deviceTimeZone(() => zone)).toBe(zone);
    },
  );

  it.each([undefined, '', 'EST', '+04:00', 'GMT-4', 'america/santo_domingo'])(
    'falls back to UTC when the device reports %p, which the API would refuse',
    (zone) => {
      expect(deviceTimeZone(() => zone)).toBe('UTC');
    },
  );

  it('uses UTC when the runtime has no Intl support at all (it throws instead of answering)', () => {
    const intl = jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => {
      throw new Error('Intl is not available');
    });

    expect(deviceTimeZone()).toBe('UTC');

    intl.mockRestore();
  });

  it('uses UTC when the runtime answers without a time zone', () => {
    const resolved = jest
      .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
      .mockReturnValue({} as Intl.ResolvedDateTimeFormatOptions);

    expect(deviceTimeZone()).toBe('UTC');

    resolved.mockRestore();
  });

  it('asks the runtime for it by default', () => {
    const resolved = deviceTimeZone();
    expect(typeof resolved).toBe('string');
    expect(resolved.length).toBeGreaterThan(0);
  });
});

describe('HISTORY_PERIODS', () => {
  it('offers 7, 30 and 90 days: all inside what the API accepts (1-366)', () => {
    expect([...HISTORY_PERIODS]).toEqual([7, 30, 90]);
  });
});
