import { randomBytes } from 'node:crypto';
import { DomainError } from '../errors/domain.error';
import { InvalidMoneyError, Money } from './money';

const MAX_CENTS = 9_223_372_036_854_775_807n; // PostgreSQL BIGINT max

describe('Money.parse', () => {
  it.each([
    ['0', 0n],
    ['0.00', 0n],
    ['0.5', 50n],
    ['0.05', 5n],
    ['0.01', 1n],
    ['7', 700n],
    ['7.1', 710n],
    ['1500.25', 150025n],
    ['1000000', 100000000n],
    ['90071992547409.93', 9007199254740993n], // 2^53 + 1 cents: a JS number cannot hold this
    ['92233720368547758.07', MAX_CENTS],
  ])('accepts %s as %s cents', (input, cents) => {
    expect(Money.parse(input).cents).toBe(cents);
  });

  it.each([
    ['an empty string', ''],
    ['only spaces', '  '],
    ['a negative amount', '-1'],
    ['a negative amount below one unit', '-0.01'],
    ['an explicit plus sign', '+1'],
    ['a trailing dot', '1.'],
    ['a missing integer part', '.5'],
    ['three decimals', '1.005'],
    ['three decimals even when zeros', '1.000'],
    ['a comma decimal separator', '1,5'],
    ['thousands separators', '1,000.00'],
    ['underscore separators', '1_000'],
    ['exponent notation', '1e3'],
    ['hexadecimal', '0x10'],
    ['NaN', 'NaN'],
    ['Infinity', 'Infinity'],
    ['leading zeros', '01.50'],
    ['multiple zeros', '00'],
    ['surrounding spaces', ' 1 '],
    ['a trailing space', '1 '],
    ['two dots', '1.2.3'],
    ['letters', 'abc'],
    ['non-ASCII digits', '١٢٣'],
    ['a newline injection', '1\n2'],
    ['an over-long string', '1'.repeat(21)],
  ])('rejects %s (%j)', (_label, input) => {
    expect(() => Money.parse(input)).toThrow(InvalidMoneyError);
  });

  it('rejects the cent right above the BIGINT maximum', () => {
    expect(() => Money.parse('92233720368547758.08')).toThrow(InvalidMoneyError);
  });

  it.each([
    ['a number', 12.5],
    ['null', null],
    ['undefined', undefined],
    ['an object', { amount: '1' }],
  ])('rejects %s even when TypeScript is bypassed', (_label, input) => {
    expect(() => Money.parse(input as unknown as string)).toThrow(InvalidMoneyError);
  });

  it('raises a DomainError with a stable public code', () => {
    const error = (() => {
      try {
        Money.parse('-1');
      } catch (caught) {
        return caught;
      }
    })();

    expect(error).toBeInstanceOf(DomainError);
    expect((error as InvalidMoneyError).code).toBe('INVALID_MONEY');
  });
});

describe('Money.fromCents', () => {
  it('accepts zero and the BIGINT maximum', () => {
    expect(Money.fromCents(0n).isZero()).toBe(true);
    expect(Money.fromCents(MAX_CENTS).cents).toBe(MAX_CENTS);
  });

  it('rejects negative and too-large values', () => {
    expect(() => Money.fromCents(-1n)).toThrow(InvalidMoneyError);
    expect(() => Money.fromCents(MAX_CENTS + 1n)).toThrow(InvalidMoneyError);
  });

  it('rejects a JavaScript number: floats never enter the domain', () => {
    expect(() => Money.fromCents(5 as unknown as bigint)).toThrow(InvalidMoneyError);
    expect(() => Money.fromCents(0.5 as unknown as bigint)).toThrow(InvalidMoneyError);
  });
});

describe('Money.toString', () => {
  it.each([
    [0n, '0.00'],
    [1n, '0.01'],
    [5n, '0.05'],
    [10n, '0.10'],
    [99n, '0.99'],
    [100n, '1.00'],
    [150025n, '1500.25'],
    [9007199254740993n, '90071992547409.93'],
    [MAX_CENTS, '92233720368547758.07'],
  ])('formats %s cents as %s', (cents, expected) => {
    expect(Money.fromCents(cents).toString()).toBe(expected);
  });

  it('round-trips parse -> toString for random BIGINT-range values, exactly', () => {
    for (let run = 0; run < 500; run++) {
      const cents = BigInt(`0x${randomBytes(8).toString('hex')}`) % (MAX_CENTS + 1n);

      const text = Money.fromCents(cents).toString();

      expect(Money.parse(text).cents).toBe(cents);
    }
  });
});

describe('Money arithmetic (exact, no floating point)', () => {
  it('0.10 + 0.20 is exactly 0.30 (in JavaScript numbers it is 0.30000000000000004)', () => {
    expect(0.1 + 0.2).not.toBe(0.3); // the very problem Money exists to avoid
    expect(Money.parse('0.10').add(Money.parse('0.20')).toString()).toBe('0.30');
  });

  it('adding one cent 1000 times gives exactly 10.00', () => {
    let total = Money.ZERO;
    for (let i = 0; i < 1000; i++) {
      total = total.add(Money.parse('0.01'));
    }

    expect(total.toString()).toBe('10.00');
  });

  it('stays exact above 2^53 cents, where a float would drop cents', () => {
    const big = Money.parse('90071992547409.93');

    expect(big.add(Money.parse('0.01')).toString()).toBe('90071992547409.94');
    expect(big.subtract(Money.parse('0.01')).toString()).toBe('90071992547409.92');
  });

  it('subtracts exactly and can reach zero', () => {
    expect(Money.parse('100.00').subtract(Money.parse('0.01')).toString()).toBe('99.99');
    expect(Money.parse('5.00').subtract(Money.parse('5.00')).isZero()).toBe(true);
  });

  it('refuses a negative result instead of going below zero', () => {
    expect(() => Money.parse('1.00').subtract(Money.parse('1.01'))).toThrow(InvalidMoneyError);
  });

  it('refuses an overflow past the BIGINT maximum', () => {
    expect(() => Money.fromCents(MAX_CENTS).add(Money.fromCents(1n))).toThrow(InvalidMoneyError);
  });

  it('is immutable: operations return new values', () => {
    const original = Money.parse('10.00');

    original.add(Money.parse('1.00'));

    expect(original.toString()).toBe('10.00');
  });

  it('compares and checks equality by value', () => {
    expect(Money.parse('1.5').equals(Money.parse('1.50'))).toBe(true);
    expect(Money.parse('1.00').compareTo(Money.parse('1.01'))).toBe(-1);
    expect(Money.parse('1.01').compareTo(Money.parse('1.00'))).toBe(1);
    expect(Money.parse('1.00').compareTo(Money.parse('1.00'))).toBe(0);
  });
});
