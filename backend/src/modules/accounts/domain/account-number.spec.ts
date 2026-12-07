import {
  ACCOUNT_NUMBER_LENGTH,
  generateAccountNumber,
  isValidAccountNumber,
  luhnCheckDigit,
} from './account-number';

/** Deterministic "random" digits for reproducible tests. */
function digitsFrom(sequence: number[]): () => number {
  let index = 0;
  return () => sequence[index++ % sequence.length] ?? 0;
}

describe('luhnCheckDigit', () => {
  it('matches the well-known Luhn example: 7992739871 -> 3', () => {
    expect(luhnCheckDigit('7992739871')).toBe(3);
  });

  it.each([
    ['0', 0],
    ['1', 8],
    ['00000000000', 0],
  ])('payload %s -> check digit %i', (payload, expected) => {
    expect(luhnCheckDigit(payload)).toBe(expected);
  });
});

describe('generateAccountNumber', () => {
  it('builds 12 digits: 11 payload digits plus a valid check digit', () => {
    const number = generateAccountNumber(digitsFrom([3, 1, 4, 1, 5, 9, 2, 6, 5, 3, 5]));

    expect(number).toHaveLength(ACCOUNT_NUMBER_LENGTH);
    expect(number).toMatch(/^\d{12}$/);
    expect(isValidAccountNumber(number)).toBe(true);
  });

  it('never starts with 0, even if the random source returns 0 first', () => {
    const number = generateAccountNumber(() => 0);

    expect(number[0]).toBe('1');
    expect(isValidAccountNumber(number)).toBe(true);
  });

  it('never starts with 0 for any first digit the source can return', () => {
    for (let first = 0; first <= 9; first++) {
      expect(generateAccountNumber(digitsFrom([first, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7]))[0]).not.toBe(
        '0',
      );
    }
  });

  it('is valid for thousands of pseudo-random payloads', () => {
    for (let run = 0; run < 3000; run++) {
      const number = generateAccountNumber(() => Math.floor(Math.random() * 10));

      expect(isValidAccountNumber(number)).toBe(true);
    }
  });
});

describe('isValidAccountNumber', () => {
  const valid = generateAccountNumber(digitsFrom([4, 2, 0, 9, 8, 1, 7, 3, 6, 5, 0]));

  it('accepts a generated number', () => {
    expect(isValidAccountNumber(valid)).toBe(true);
  });

  it('detects EVERY single-digit typo (all 12 positions x 9 wrong digits)', () => {
    for (let position = 0; position < valid.length; position++) {
      for (let wrong = 0; wrong <= 9; wrong++) {
        if (String(wrong) === valid[position]) {
          continue;
        }
        const typo = `${valid.slice(0, position)}${wrong}${valid.slice(position + 1)}`;

        expect(isValidAccountNumber(typo)).toBe(false);
      }
    }
  });

  it.each([
    ['empty', ''],
    ['too short', '12345678901'],
    ['too long', '1234567890123'],
    ['letters', 'abcdefghijkl'],
    ['with spaces', '4209 8173 650'],
    ['with a sign', '+42098173650'],
  ])('rejects a value that is %s', (_label, value) => {
    expect(isValidAccountNumber(value)).toBe(false);
  });
});
