import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Money } from '../../../common/money/money';
import { Currency } from '../../accounts/domain/account';
import { type LedgerTransaction, TransactionType } from '../domain/transaction';
import {
  BalanceSummaryDto,
  PaginationInput,
  RecordTransactionInput,
  TransactionDto,
  TransactionFilterInput,
} from './transaction.type';

const validInput = {
  accountId: '3f0d1b2c-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  type: 'CREDIT',
  amount: '10.00',
};

const failing = async <T extends object>(cls: new () => T, plain: object): Promise<string[]> =>
  (await validate(plainToInstance(cls, plain))).map((error) => error.property);

describe('RecordTransactionInput', () => {
  it('accepts a minimal and a full input', async () => {
    expect(await failing(RecordTransactionInput, validInput)).toEqual([]);
    expect(
      await failing(RecordTransactionInput, {
        ...validInput,
        description: 'Salary',
        idempotencyKey: 'a1b2c3d4-e5f6',
      }),
    ).toEqual([]);
  });

  it.each([
    ['a malformed account id', { accountId: 'not-a-uuid' }, 'accountId'],
    ['an unknown type', { type: 'TRANSFER' }, 'type'],
    ['a lowercase type', { type: 'credit' }, 'type'],
    ['an amount that is a number, not a string', { amount: 10.5 }, 'amount'],
    ['an amount that is null', { amount: null }, 'amount'],
    ['an absurdly long amount', { amount: '1'.repeat(33) }, 'amount'],
    ['a description over 140 characters', { description: 'x'.repeat(141) }, 'description'],
    ['a non-string description', { description: 42 }, 'description'],
  ])('rejects %s', async (_label, override, field) => {
    expect(await failing(RecordTransactionInput, { ...validInput, ...override })).toEqual([field]);
  });

  it('trims the description before validating it', () => {
    expect(
      plainToInstance(RecordTransactionInput, { ...validInput, description: '  Gift  ' })
        .description,
    ).toBe('Gift');
  });

  describe('idempotencyKey: 8-64 characters of A-Z a-z 0-9 . _ : -', () => {
    it.each([
      'abcdefgh',
      'a'.repeat(64),
      '3f0d1b2c-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
      'order.2026:01_ok-1',
    ])('accepts %j', async (idempotencyKey) => {
      expect(await failing(RecordTransactionInput, { ...validInput, idempotencyKey })).toEqual([]);
    });

    it.each([
      ['7 characters', 'abcdefg'],
      ['65 characters', 'a'.repeat(65)],
      ['an empty string', ''],
      ['a space', 'abcd efgh'],
      ['a slash', 'abcd/efgh'],
      ['a quote', "abcd'efgh"],
      ['a newline', 'abcdefgh\n'],
      ['non-ASCII letters', 'ñandú-key-1'],
    ])('rejects %s', async (_label, idempotencyKey) => {
      expect(await failing(RecordTransactionInput, { ...validInput, idempotencyKey })).toEqual([
        'idempotencyKey',
      ]);
    });
  });
});

describe('PaginationInput', () => {
  it('defaults to page 1, 20 per page', () => {
    const input = plainToInstance(PaginationInput, {});

    expect([input.page, input.pageSize]).toEqual([1, 20]);
  });

  it.each([
    [{ page: 1, pageSize: 1 }],
    [{ page: 1, pageSize: 100 }],
    [{ page: 500, pageSize: 25 }],
  ])('accepts %j', async (plain) => {
    expect(await failing(PaginationInput, plain)).toEqual([]);
  });

  it.each([
    ['page 0', { page: 0 }, 'page'],
    ['a negative page', { page: -1 }, 'page'],
    ['a fractional page', { page: 1.5 }, 'page'],
    ['pageSize 0', { pageSize: 0 }, 'pageSize'],
    ['pageSize 101', { pageSize: 101 }, 'pageSize'],
    ['a string pageSize', { pageSize: '10' }, 'pageSize'],
  ])('rejects %s', async (_label, plain, field) => {
    expect(await failing(PaginationInput, plain)).toEqual([field]);
  });
});

describe('TransactionFilterInput', () => {
  it('accepts an empty filter, a type and valid dates', async () => {
    expect(await failing(TransactionFilterInput, {})).toEqual([]);
    expect(
      await failing(TransactionFilterInput, {
        type: 'DEBIT',
        from: new Date('2026-01-01T00:00:00Z'),
        to: new Date('2026-02-01T00:00:00Z'),
      }),
    ).toEqual([]);
  });

  it.each([
    ['an unknown type', { type: 'OTHER' }, 'type'],
    ['an invalid date', { from: new Date('not a date') }, 'from'],
    ['a non-date "to"', { to: '2026-01-01' }, 'to'],
  ])('rejects %s', async (_label, plain, field) => {
    expect(await failing(TransactionFilterInput, plain)).toEqual([field]);
  });
});

describe('output DTOs expose money as exact strings', () => {
  const entry: LedgerTransaction = {
    id: '3f0d1b2c-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
    accountId: '11111111-1111-4111-8111-111111111111',
    type: TransactionType.DEBIT,
    amount: Money.parse('30.10'),
    balanceAfter: Money.parse('90071992547409.93'),
    description: null,
    idempotencyKey: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  };

  it('TransactionDto', () => {
    const dto = TransactionDto.from(entry);

    expect(dto.amount).toBe('30.10');
    expect(dto.balanceAfter).toBe('90071992547409.93');
    expect(typeof dto.amount).toBe('string');
    expect(typeof dto.balanceAfter).toBe('string');
  });

  it('BalanceSummaryDto', () => {
    const dto = BalanceSummaryDto.from({
      accountId: entry.accountId,
      currency: Currency.USD,
      balance: Money.parse('120.15'),
      totalCredits: Money.parse('150.25'),
      totalDebits: Money.parse('30.10'),
      transactionCount: 3,
    });

    expect([dto.balance, dto.totalCredits, dto.totalDebits]).toEqual(['120.15', '150.25', '30.10']);
    expect(dto.transactionCount).toBe(3);
  });
});
