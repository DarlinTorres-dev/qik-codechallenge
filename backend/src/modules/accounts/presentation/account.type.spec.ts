import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Money } from '../../../common/money/money';
import { type Account, AccountStatus, AccountType, Currency } from '../domain/account';
import { AccountBalanceDto, AccountDto, CreateAccountInput } from './account.type';

const account: Account = {
  id: '3f0d1b2c-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  ownerId: '11111111-1111-4111-8111-111111111111',
  accountNumber: '500000000001',
  name: 'Emergency fund',
  type: AccountType.SAVINGS,
  currency: Currency.USD,
  balance: Money.parse('1500.25'),
  status: AccountStatus.ACTIVE,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-02T00:00:00Z'),
};

describe('AccountDto.from', () => {
  it('exposes the balance as an exact decimal string and hides the owner id', () => {
    const dto = AccountDto.from(account);

    expect(dto.balance).toBe('1500.25');
    expect(typeof dto.balance).toBe('string');
    expect(Object.keys(dto).sort()).toEqual([
      'accountNumber',
      'balance',
      'createdAt',
      'currency',
      'id',
      'name',
      'status',
      'type',
      'updatedAt',
    ]);
    expect(JSON.stringify(dto)).not.toContain(account.ownerId);
  });
});

describe('AccountBalanceDto.from', () => {
  it('maps the balance to a decimal string with two decimals', () => {
    const dto = AccountBalanceDto.from({
      accountId: account.id,
      balance: Money.parse('7'),
      currency: Currency.DOP,
    });

    expect(dto).toEqual({ accountId: account.id, balance: '7.00', currency: 'DOP' });
  });
});

describe('CreateAccountInput', () => {
  const failing = async (plain: object): Promise<string[]> =>
    (await validate(plainToInstance(CreateAccountInput, plain))).map((error) => error.property);

  it('accepts a valid input and defaults the currency to DOP', async () => {
    const input = plainToInstance(CreateAccountInput, { name: 'Savings', type: 'SAVINGS' });

    expect(await validate(input)).toEqual([]);
    expect(input.currency).toBe(Currency.DOP);
  });

  it('trims the name before validation', () => {
    expect(plainToInstance(CreateAccountInput, { name: '  Savings  ', type: 'SAVINGS' }).name).toBe(
      'Savings',
    );
  });

  it.each([
    ['a blank name', { name: '    ', type: 'SAVINGS' }, 'name'],
    ['an empty name', { name: '', type: 'SAVINGS' }, 'name'],
    ['a name over 60 characters', { name: 'x'.repeat(61), type: 'SAVINGS' }, 'name'],
    ['a non-string name', { name: 42, type: 'SAVINGS' }, 'name'],
    ['an unknown type', { name: 'A', type: 'CREDIT_CARD' }, 'type'],
    ['an unsupported currency', { name: 'A', type: 'SAVINGS', currency: 'EUR' }, 'currency'],
  ])('rejects %s', async (_label, plain, field) => {
    expect(await failing(plain)).toEqual([field]);
  });
});
