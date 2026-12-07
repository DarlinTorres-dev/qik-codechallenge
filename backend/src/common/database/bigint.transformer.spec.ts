import { bigintTransformer } from './bigint.transformer';

type Transformer = {
  to: (value: unknown) => unknown;
  from: (value: string | null | undefined) => unknown;
};
const transformer: Transformer = bigintTransformer;

describe('bigintTransformer.to (writes are strict)', () => {
  it('writes a bigint as its exact decimal string, which the pg driver sends losslessly', () => {
    expect(transformer.to(0n)).toBe('0');
    expect(transformer.to(150025n)).toBe('150025');
    expect(transformer.to(2n ** 53n + 1n)).toBe('9007199254740993');
    expect(transformer.to(9_223_372_036_854_775_807n)).toBe('9223372036854775807');
  });

  it('leaves null and undefined untouched (NULL and omitted columns)', () => {
    expect(transformer.to(null)).toBeNull();
    expect(transformer.to(undefined)).toBeUndefined();
  });

  describe('rejects a number: it may already have lost cents', () => {
    it.each([
      ['an integer', 5],
      ['zero', 0],
      ['negative zero', -0],
      ['a fraction', 0.5],
      ['the classic float sum', 0.1 + 0.2],
      ['a value above 2^53', 2 ** 60],
      ['NaN', NaN],
      ['Infinity', Infinity],
      ['a value in exponent range', 1e21],
    ])('%s', (_label, value) => {
      expect(() => transformer.to(value)).toThrow(TypeError);
      expect(() => transformer.to(value)).toThrow(
        /only accept bigint, null or undefined; received number/,
      );
    });
  });

  describe('rejects a string too: only bigint is part of the contract', () => {
    it.each([
      ['a numeric string', '100'],
      ['a decimal string', '1.50'],
      ['a BIGINT-looking string', '9223372036854775807'],
      ['an empty string', ''],
    ])('%s', (_label, value) => {
      expect(() => transformer.to(value)).toThrow(TypeError);
      expect(() => transformer.to(value)).toThrow(/received string/);
    });
  });

  it.each([
    ['a boolean', true, 'boolean'],
    ['an object', { cents: 1n }, 'object'],
    ['an array', [1n], 'array'],
    ['a Money-like decimal object', { toString: () => '1.00' }, 'object'],
    ['a symbol', Symbol('x'), 'symbol'],
    ['a function', () => 1n, 'function'],
  ])('rejects %s', (_label, value, typeName) => {
    expect(() => transformer.to(value)).toThrow(new RegExp(`received ${typeName}`));
  });

  it('never echoes the rejected value in the error message', () => {
    const error = (() => {
      try {
        transformer.to(12345.6789);
      } catch (caught) {
        return caught as Error;
      }
    })();

    expect(error?.message).not.toContain('12345');
    expect(error?.message).toContain('Money');
  });
});

describe('bigintTransformer.from (reads, unchanged)', () => {
  it('reads the string returned by pg as an exact bigint', () => {
    expect(transformer.from('0')).toBe(0n);
    expect(transformer.from('9223372036854775807')).toBe(9_223_372_036_854_775_807n);
  });

  it('leaves null and undefined untouched', () => {
    expect(transformer.from(null)).toBeNull();
    expect(transformer.from(undefined)).toBeUndefined();
  });

  it('round-trips values beyond 2^53 without losing a single cent', () => {
    for (const value of [2n ** 53n + 1n, 2n ** 60n + 7n, 123_456_789_012_345_678n]) {
      expect(transformer.from(transformer.to(value) as string)).toBe(value);
    }
  });
});
