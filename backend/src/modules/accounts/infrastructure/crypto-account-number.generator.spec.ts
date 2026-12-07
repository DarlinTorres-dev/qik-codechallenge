import { isValidAccountNumber } from '../domain/account-number';
import { CryptoAccountNumberGenerator } from './crypto-account-number.generator';

describe('CryptoAccountNumberGenerator', () => {
  const generator = new CryptoAccountNumberGenerator();

  it('produces valid 12-digit account numbers', () => {
    for (let run = 0; run < 500; run++) {
      expect(isValidAccountNumber(generator.generate())).toBe(true);
    }
  });

  it('does not repeat numbers in practice (9 x 10^10 possibilities)', () => {
    const numbers = new Set(Array.from({ length: 2000 }, () => generator.generate()));

    expect(numbers.size).toBeGreaterThanOrEqual(1995);
  });

  it('uses the cryptographic source, never Math.random', () => {
    const insecure = jest.spyOn(Math, 'random');

    generator.generate();

    expect(insecure).not.toHaveBeenCalled();
    insecure.mockRestore();
  });

  it('spreads digits roughly uniformly (no obvious bias in the unbiased CSPRNG)', () => {
    const counts = new Array<number>(10).fill(0);
    for (let run = 0; run < 2000; run++) {
      // Skip the first digit (constrained to 1-9) and the check digit (derived).
      for (const digit of generator.generate().slice(1, 11)) {
        counts[Number(digit)] = (counts[Number(digit)] ?? 0) + 1;
      }
    }

    // 20,000 samples, expected 2,000 each: allow a very generous +/-15 %.
    for (const count of counts) {
      expect(count).toBeGreaterThan(1700);
      expect(count).toBeLessThan(2300);
    }
  });
});
