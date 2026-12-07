import { Money } from '../../../common/money/money';
import { Currency } from '../../accounts/domain/account';
import type { BalanceSummary } from '../domain/transaction';
import { balanceSummaryCodec } from './balance-summary.codec';

const summary = (overrides: Partial<BalanceSummary> = {}): BalanceSummary => ({
  accountId: '3f0d1b2c-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  currency: Currency.USD,
  balance: Money.parse('120.15'),
  totalCredits: Money.parse('150.25'),
  totalDebits: Money.parse('30.10'),
  transactionCount: 3,
  ...overrides,
});

const valid = JSON.parse(balanceSummaryCodec.encode(summary())) as Record<string, unknown>;
const decode = (payload: object): BalanceSummary | undefined =>
  balanceSummaryCodec.decode(JSON.stringify(payload));

describe('balanceSummaryCodec', () => {
  it('round-trips a summary exactly', () => {
    expect(balanceSummaryCodec.decode(balanceSummaryCodec.encode(summary()))).toEqual(summary());
  });

  it('round-trips an empty account', () => {
    const empty = summary({
      balance: Money.ZERO,
      totalCredits: Money.ZERO,
      totalDebits: Money.ZERO,
      transactionCount: 0,
    });

    expect(balanceSummaryCodec.decode(balanceSummaryCodec.encode(empty))).toEqual(empty);
  });

  it('keeps every amount exact above 2^53 and at the BIGINT maximum', () => {
    const extreme = summary({
      balance: Money.fromCents(9_007_199_254_740_993n),
      totalCredits: Money.fromCents(9_223_372_036_854_775_807n),
      totalDebits: Money.fromCents(9_223_372_036_854_775_806n),
    });

    const decoded = balanceSummaryCodec.decode(balanceSummaryCodec.encode(extreme));

    expect(decoded?.balance.cents).toBe(9_007_199_254_740_993n);
    expect(decoded?.totalCredits.cents).toBe(9_223_372_036_854_775_807n);
    expect(decoded?.totalDebits.cents).toBe(9_223_372_036_854_775_806n);
  });

  it('stores every amount as a string of cents, never as a JSON number', () => {
    const raw = balanceSummaryCodec.encode(summary());

    expect(raw).toContain('"balance":"12015"');
    expect(raw).toContain('"totalCredits":"15025"');
    expect(raw).toContain('"totalDebits":"3010"');
    expect(raw).not.toMatch(/"(balance|totalCredits|totalDebits)":\d/);
  });

  it.each([
    ['not JSON', 'nope'],
    ['an array', '[]'],
    ['null', 'null'],
    ['a primitive', '7'],
  ])('rejects %s without throwing', (_label, raw) => {
    expect(balanceSummaryCodec.decode(raw)).toBeUndefined();
  });

  it.each([
    ['an unknown format version', { ...valid, v: 9 }],
    ['no version', { ...valid, v: undefined }],
    ['an account id that is not a UUID', { ...valid, accountId: 'x' }],
    ['an unsupported currency', { ...valid, currency: 'EUR' }],
    ['a balance that is a number', { ...valid, balance: 12015 }],
    ['a negative balance', { ...valid, balance: '-1' }],
    ['a decimal balance', { ...valid, balance: '120.15' }],
    ['a credits total above the BIGINT maximum', { ...valid, totalCredits: '9223372036854775808' }],
    ['a missing debits total', { ...valid, totalDebits: undefined }],
    ['a count that is a string', { ...valid, transactionCount: '3' }],
    ['a negative count', { ...valid, transactionCount: -1 }],
    ['a fractional count', { ...valid, transactionCount: 1.5 }],
    ['an unsafe count', { ...valid, transactionCount: 2 ** 60 }],
    ['a NaN count (serialized as null)', { ...valid, transactionCount: Number.NaN }],
  ])('rejects %s', (_label, payload) => {
    expect(decode(payload)).toBeUndefined();
  });

  it('ignores extra unknown fields instead of copying them', () => {
    const decoded = decode({ ...valid, isAdmin: true, ownerId: 'someone' });

    expect(decoded).toEqual(summary());
    expect(Object.keys(decoded ?? {})).toEqual([
      'accountId',
      'currency',
      'balance',
      'totalCredits',
      'totalDebits',
      'transactionCount',
    ]);
  });
});
