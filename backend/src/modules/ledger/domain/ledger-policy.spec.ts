import { DomainError } from '../../../common/errors/domain.error';
import { Money } from '../../../common/money/money';
import { AccountStatus } from '../../accounts/domain/account';
import {
  AccountNotActiveError,
  BalanceLimitExceededError,
  InsufficientFundsError,
  InvalidAmountError,
} from './ledger.errors';
import { LedgerPolicy } from './ledger-policy';
import { TransactionType } from './transaction';

const MAX = Money.fromCents(9_223_372_036_854_775_807n);
const account = (balance: string, status = AccountStatus.ACTIVE) => ({
  status,
  balance: Money.parse(balance),
});
const apply = (balance: string, type: TransactionType, amount: string) =>
  LedgerPolicy.apply(account(balance), type, Money.parse(amount)).toString();

describe('LedgerPolicy.apply', () => {
  describe('credits', () => {
    it.each([
      ['100.00', '50.25', '150.25'],
      ['0.00', '0.01', '0.01'],
      ['0.10', '0.20', '0.30'], // 0.1 + 0.2 !== 0.3 with floats
      ['1500.25', '0.75', '1501.00'],
      ['90071992547409.93', '0.01', '90071992547409.94'], // beyond 2^53 cents
    ])('balance %s + credit %s = %s', (balance, amount, expected) => {
      expect(apply(balance, TransactionType.CREDIT, amount)).toBe(expected);
    });

    it('accepts a credit that reaches exactly the BIGINT maximum', () => {
      const result = LedgerPolicy.apply(
        { status: AccountStatus.ACTIVE, balance: Money.fromCents(9_223_372_036_854_775_806n) },
        TransactionType.CREDIT,
        Money.fromCents(1n),
      );

      expect(result.equals(MAX)).toBe(true);
    });

    it('rejects a credit that would exceed the representable maximum', () => {
      expect(() =>
        LedgerPolicy.apply(
          { status: AccountStatus.ACTIVE, balance: MAX },
          TransactionType.CREDIT,
          Money.fromCents(1n),
        ),
      ).toThrow(BalanceLimitExceededError);
    });
  });

  describe('debits', () => {
    it.each([
      ['100.00', '30.10', '69.90'],
      ['100.00', '0.01', '99.99'],
      ['0.30', '0.10', '0.20'],
      ['90071992547409.94', '0.01', '90071992547409.93'],
    ])('balance %s - debit %s = %s', (balance, amount, expected) => {
      expect(apply(balance, TransactionType.DEBIT, amount)).toBe(expected);
    });

    it('allows debiting the entire balance, leaving exactly zero', () => {
      expect(apply('100.00', TransactionType.DEBIT, '100.00')).toBe('0.00');
    });

    it.each([
      ['one cent more than the balance', '100.00', '100.01'],
      ['any debit from an empty account', '0.00', '0.01'],
      ['a huge debit', '100.00', '92233720368547758.07'],
    ])('rejects %s with INSUFFICIENT_FUNDS', (_label, balance, amount) => {
      expect(() => apply(balance, TransactionType.DEBIT, amount)).toThrow(InsufficientFundsError);
    });
  });

  describe('amount', () => {
    it.each([TransactionType.CREDIT, TransactionType.DEBIT])('a zero %s is invalid', (type) => {
      expect(() => apply('100.00', type, '0.00')).toThrow(InvalidAmountError);
      expect(() => apply('100.00', type, '0')).toThrow(InvalidAmountError);
    });

    it('a zero amount is reported before any funds or status problem', () => {
      expect(() =>
        LedgerPolicy.apply(
          account('0.00', AccountStatus.CLOSED),
          TransactionType.DEBIT,
          Money.ZERO,
        ),
      ).toThrow(InvalidAmountError);
    });
  });

  describe('account status', () => {
    it.each([TransactionType.CREDIT, TransactionType.DEBIT])(
      'a %s on a CLOSED account is refused',
      (type) => {
        expect(() =>
          LedgerPolicy.apply(account('100.00', AccountStatus.CLOSED), type, Money.parse('1.00')),
        ).toThrow(AccountNotActiveError);
      },
    );
  });

  it('is pure: it never mutates the account it is given', () => {
    const subject = account('100.00');

    LedgerPolicy.apply(subject, TransactionType.DEBIT, Money.parse('40.00'));

    expect(subject.balance.toString()).toBe('100.00');
  });

  it('raises controlled domain errors with stable public codes', () => {
    const codes = [
      () => apply('1.00', TransactionType.DEBIT, '2.00'),
      () => apply('1.00', TransactionType.CREDIT, '0'),
      () =>
        LedgerPolicy.apply(
          account('1.00', AccountStatus.CLOSED),
          TransactionType.CREDIT,
          Money.parse('1'),
        ),
      () =>
        LedgerPolicy.apply(
          { status: AccountStatus.ACTIVE, balance: MAX },
          TransactionType.CREDIT,
          Money.parse('1'),
        ),
    ].map((trigger) => {
      try {
        trigger();
      } catch (error) {
        expect(error).toBeInstanceOf(DomainError);
        return (error as DomainError).code;
      }
      return 'NO_ERROR';
    });

    expect(codes).toEqual([
      'INSUFFICIENT_FUNDS',
      'INVALID_AMOUNT',
      'ACCOUNT_NOT_ACTIVE',
      'BALANCE_LIMIT_EXCEEDED',
    ]);
  });
});
