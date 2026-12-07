import { DomainError } from '../errors/domain.error';

export class InvalidMoneyError extends DomainError {
  readonly code = 'INVALID_MONEY';
}

/** Largest value a PostgreSQL BIGINT can hold: 2^63 - 1 cents. */
const MAX_CENTS = 9_223_372_036_854_775_807n;
const CENTS_PER_UNIT = 100n;

/**
 * Plain decimal with at most two fraction digits: no sign, no exponent, no separators, no
 * surrounding spaces, no leading zeros ("01.50" is rejected, "0.50" is fine).
 */
const DECIMAL_PATTERN = /^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/;
/** Longest accepted input: 2^63-1 cents has 19 digits, so 17 integer digits + '.' + 2 decimals. */
const MAX_INPUT_LENGTH = 20;

/**
 * An amount of money, immutable and always non-negative, stored as an integer number of cents.
 *
 * Floating point is never involved: `0.1 + 0.2 !== 0.3` in JavaScript, and a `number` cannot
 * even represent every cent above 2^53 (about 90 trillion units). Amounts travel as decimal
 * STRINGS ("1500.25") and are held as `bigint` cents, which maps 1:1 onto PostgreSQL BIGINT.
 */
export class Money {
  static readonly ZERO = new Money(0n);

  private constructor(readonly cents: bigint) {}

  static fromCents(cents: bigint): Money {
    if (typeof cents !== 'bigint') {
      throw new InvalidMoneyError('Cents must be a bigint');
    }
    if (cents < 0n) {
      throw new InvalidMoneyError('Amount cannot be negative');
    }
    if (cents > MAX_CENTS) {
      throw new InvalidMoneyError('Amount is too large');
    }
    return new Money(cents);
  }

  /** Parses a decimal string such as "1500.25", "7", "0.5". Strict: anything else is rejected. */
  static parse(decimal: string): Money {
    if (typeof decimal !== 'string' || decimal.length > MAX_INPUT_LENGTH) {
      throw new InvalidMoneyError('Amount must be a decimal string like "1500.25"');
    }
    const match = DECIMAL_PATTERN.exec(decimal);
    if (!match) {
      throw new InvalidMoneyError(
        'Amount must be a non-negative decimal with at most 2 decimals, e.g. "1500.25"',
      );
    }
    const [, whole = '0', fraction = ''] = match;
    return Money.fromCents(BigInt(whole) * CENTS_PER_UNIT + BigInt(fraction.padEnd(2, '0')));
  }

  add(other: Money): Money {
    return Money.fromCents(this.cents + other.cents);
  }

  /** @throws InvalidMoneyError when the result would be negative. */
  subtract(other: Money): Money {
    return Money.fromCents(this.cents - other.cents);
  }

  isZero(): boolean {
    return this.cents === 0n;
  }

  equals(other: Money): boolean {
    return this.cents === other.cents;
  }

  /** Negative when this < other, 0 when equal, positive when this > other. */
  compareTo(other: Money): number {
    return this.cents < other.cents ? -1 : this.cents > other.cents ? 1 : 0;
  }

  /** Canonical decimal string, always with two decimals: "0.00", "0.05", "1500.25". */
  toString(): string {
    const whole = this.cents / CENTS_PER_UNIT;
    const fraction = (this.cents % CENTS_PER_UNIT).toString().padStart(2, '0');
    return `${whole}.${fraction}`;
  }
}
