import { Money } from '../../../common/money/money';
import { type Account, AccountStatus, AccountType, Currency } from '../domain/account';
import { accountListCodec } from './account-list.codec';

const OWNER = '11111111-1111-4111-8111-111111111111';
const NOT_THE_OWNER = '99999999-9999-4999-8999-999999999999';

const account = (overrides: Partial<Account> = {}): Account => ({
  id: '3f0d1b2c-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  ownerId: OWNER,
  accountNumber: '500000000001',
  name: 'Emergency fund',
  type: AccountType.SAVINGS,
  currency: Currency.DOP,
  balance: Money.parse('1500.25'),
  status: AccountStatus.ACTIVE,
  createdAt: new Date('2026-01-01T00:00:00.123Z'),
  updatedAt: new Date('2026-01-02T12:30:45.678Z'),
  ...overrides,
});

const codec = accountListCodec(OWNER);
const stored = (accounts: unknown[], extra: object = {}): string =>
  JSON.stringify({ v: 1, accounts, ...extra });
const validStored = JSON.parse(codec.encode([account()])) as {
  accounts: Record<string, unknown>[];
};

describe('accountListCodec', () => {
  it('round-trips a list exactly', () => {
    const list = [
      account(),
      account({ id: '4a1e2c3d-5f60-4b7c-9d8e-0f1a2b3c4d5e', name: 'Ñandú "quoted" ☃' }),
    ];

    expect(codec.decode(codec.encode(list))).toEqual(list);
  });

  it('round-trips an empty list (a user without accounts is a valid cached answer)', () => {
    expect(codec.decode(codec.encode([]))).toEqual([]);
  });

  it('keeps money exact, including cents beyond 2^53 and the BIGINT maximum', () => {
    const big = account({ balance: Money.parse('90071992547409.93') });
    const max = account({
      id: '4a1e2c3d-5f60-4b7c-9d8e-0f1a2b3c4d5e',
      balance: Money.fromCents(9_223_372_036_854_775_807n),
    });

    const decoded = codec.decode(codec.encode([big, max]));

    expect(decoded?.[0]?.balance.cents).toBe(9_007_199_254_740_993n);
    expect(decoded?.[1]?.balance.cents).toBe(9_223_372_036_854_775_807n);
  });

  it('stores money as a string of cents, never as a JSON number', () => {
    const raw = codec.encode([account()]);

    expect(raw).toContain('"balance":"150025"');
    expect(raw).not.toMatch(/"balance":\d/);
  });

  it('does not store the owner: it is taken from the authenticated user it is read for', () => {
    const raw = codec.encode([account()]);

    expect(raw).not.toContain(OWNER);
    expect(accountListCodec(NOT_THE_OWNER).decode(raw)?.[0]?.ownerId).toBe(NOT_THE_OWNER);
  });

  it('a payload that tries to name another owner cannot change the owner', () => {
    const tampered = stored([
      { ...validStored.accounts[0], ownerId: NOT_THE_OWNER, userId: NOT_THE_OWNER },
    ]);

    expect(codec.decode(tampered)?.[0]?.ownerId).toBe(OWNER);
  });

  describe('rejects (as undefined, never throwing) anything it does not fully recognize', () => {
    const base: Record<string, unknown> = validStored.accounts[0] ?? {};

    it.each([
      ['not JSON', 'not json at all'],
      ['an empty string', ''],
      ['a JSON primitive', '42'],
      ['null', 'null'],
      ['an array instead of an object', '[]'],
      ['an unknown format version', JSON.stringify({ v: 2, accounts: [] })],
      ['no version', JSON.stringify({ accounts: [] })],
      ['accounts that is not an array', JSON.stringify({ v: 1, accounts: 'x' })],
      ['an element that is not an object', stored([42])],
      ['an element that is null', stored([null])],
    ])('%s', (_label, raw) => {
      expect(codec.decode(raw)).toBeUndefined();
    });

    it.each([
      ['a missing id', { ...base, id: undefined }],
      ['an id that is not a UUID', { ...base, id: 'not-a-uuid' }],
      ['a missing account number', { ...base, accountNumber: undefined }],
      ['an account number that is too long', { ...base, accountNumber: '1234567890123' }],
      ['a name over 60 characters', { ...base, name: 'x'.repeat(61) }],
      ['an empty name', { ...base, name: '' }],
      ['an unknown type', { ...base, type: 'CREDIT_CARD' }],
      ['an unsupported currency', { ...base, currency: 'EUR' }],
      ['an unknown status', { ...base, status: 'FROZEN' }],
      ['a balance that is a number', { ...base, balance: 150025 }],
      ['a negative balance', { ...base, balance: '-5' }],
      ['a balance with decimals', { ...base, balance: '1500.25' }],
      ['a balance with a leading zero', { ...base, balance: '0150025' }],
      ['a balance above the BIGINT maximum', { ...base, balance: '9223372036854775808' }],
      ['a balance that is empty', { ...base, balance: '' }],
      ['a date that is not ISO', { ...base, createdAt: 'yesterday' }],
      ['a date in a non round-trippable format', { ...base, createdAt: '2026-01-01' }],
      ['an updatedAt that is a number', { ...base, updatedAt: 1767225600000 }],
    ])('an element with %s', (_label, element) => {
      expect(codec.decode(stored([element]))).toBeUndefined();
    });

    it('one bad element invalidates the WHOLE entry: never a partial list', () => {
      const raw = stored([base, { ...base, id: 'broken' }]);

      expect(codec.decode(raw)).toBeUndefined();
    });
  });
});
