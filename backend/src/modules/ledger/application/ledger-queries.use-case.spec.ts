import { Money } from '../../../common/money/money';
import { AccountType, Currency } from '../../accounts/domain/account';
import { AccountNotFoundError } from '../../accounts/domain/account.errors';
import { InMemoryAccountRepository } from '../../accounts/testing/in-memory-account.repository';
import { InvalidDateRangeError, InvalidPaginationError } from '../domain/ledger.errors';
import { TransactionType } from '../domain/transaction';
import { SpyTransactionReadRepository } from '../testing/in-memory-ledger';
import { GetBalanceSummaryUseCase } from './get-balance-summary.use-case';
import { ListTransactionsUseCase } from './list-transactions.use-case';

const ANA = '11111111-1111-4111-8111-111111111111';
const BRUNO = '22222222-2222-4222-8222-222222222222';
const MISSING = '99999999-9999-4999-8999-999999999999';

describe('Ledger queries', () => {
  let accounts: InMemoryAccountRepository;
  let reads: SpyTransactionReadRepository;
  let list: ListTransactionsUseCase;
  let summary: GetBalanceSummaryUseCase;
  let anaAccount: string;

  beforeEach(async () => {
    accounts = new InMemoryAccountRepository();
    reads = new SpyTransactionReadRepository();
    list = new ListTransactionsUseCase(accounts, reads);
    summary = new GetBalanceSummaryUseCase(accounts, reads);
    anaAccount = (
      await accounts.create({
        ownerId: ANA,
        accountNumber: '500000000001',
        name: 'Main',
        type: AccountType.CHECKING,
        currency: Currency.DOP,
      })
    ).id;
  });

  describe('ListTransactionsUseCase', () => {
    it('defaults to page 1 with 20 entries and no filter', async () => {
      await list.execute({ ownerId: ANA, accountId: anaAccount });

      expect(reads.pageCalls).toEqual([
        { accountId: anaAccount, filter: {}, page: { page: 1, pageSize: 20 } },
      ]);
    });

    it('passes the filter and the requested page through', async () => {
      const from = new Date('2026-01-01T00:00:00Z');
      const to = new Date('2026-02-01T00:00:00Z');

      await list.execute({
        ownerId: ANA,
        accountId: anaAccount,
        filter: { type: TransactionType.DEBIT, from, to },
        page: { page: 3, pageSize: 50 },
      });

      expect(reads.pageCalls[0]).toEqual({
        accountId: anaAccount,
        filter: { type: TransactionType.DEBIT, from, to },
        page: { page: 3, pageSize: 50 },
      });
    });

    it('accepts the pageSize limits 1 and 100', async () => {
      await list.execute({ ownerId: ANA, accountId: anaAccount, page: { pageSize: 1 } });
      await list.execute({ ownerId: ANA, accountId: anaAccount, page: { pageSize: 100 } });

      expect(reads.pageCalls.map((call) => call.page.pageSize)).toEqual([1, 100]);
    });

    it.each([
      ['page 0', { page: 0 }],
      ['a negative page', { page: -1 }],
      ['a fractional page', { page: 1.5 }],
      ['pageSize 0', { pageSize: 0 }],
      ['pageSize 101', { pageSize: 101 }],
      ['a negative pageSize', { pageSize: -5 }],
      ['a fractional pageSize', { pageSize: 10.5 }],
      ['NaN', { page: NaN }],
    ])('rejects %s without reading anything', async (_label, page) => {
      await expect(
        list.execute({ ownerId: ANA, accountId: anaAccount, page }),
      ).rejects.toBeInstanceOf(InvalidPaginationError);
      expect(reads.pageCalls).toHaveLength(0);
    });

    it('rejects a date range where "from" is after "to"', async () => {
      await expect(
        list.execute({
          ownerId: ANA,
          accountId: anaAccount,
          filter: { from: new Date('2026-02-01T00:00:00Z'), to: new Date('2026-01-01T00:00:00Z') },
        }),
      ).rejects.toBeInstanceOf(InvalidDateRangeError);
    });

    it('accepts "from" equal to "to" (a single instant)', async () => {
      const instant = new Date('2026-01-01T00:00:00Z');

      await list.execute({
        ownerId: ANA,
        accountId: anaAccount,
        filter: { from: instant, to: instant },
      });

      expect(reads.pageCalls).toHaveLength(1);
    });

    it("answers NOT_FOUND for someone else's account WITHOUT reading its entries", async () => {
      await expect(list.execute({ ownerId: BRUNO, accountId: anaAccount })).rejects.toBeInstanceOf(
        AccountNotFoundError,
      );
      expect(reads.pageCalls).toHaveLength(0);
    });

    it('answers NOT_FOUND for a missing account', async () => {
      await expect(list.execute({ ownerId: ANA, accountId: MISSING })).rejects.toBeInstanceOf(
        AccountNotFoundError,
      );
    });
  });

  describe('GetBalanceSummaryUseCase', () => {
    it("returns the summary of the caller's account", async () => {
      reads.summary = {
        accountId: anaAccount,
        currency: Currency.DOP,
        balance: Money.parse('120.15'),
        totalCredits: Money.parse('150.25'),
        totalDebits: Money.parse('30.10'),
        transactionCount: 3,
      };

      const result = await summary.execute(ANA, anaAccount);

      expect(result.balance.toString()).toBe('120.15');
      expect(reads.summaryCalls).toEqual([anaAccount]);
    });

    it("answers NOT_FOUND for someone else's account WITHOUT reading the totals", async () => {
      await expect(summary.execute(BRUNO, anaAccount)).rejects.toBeInstanceOf(AccountNotFoundError);
      expect(reads.summaryCalls).toHaveLength(0);
    });

    it('answers NOT_FOUND if the account disappears between the ownership check and the totals', async () => {
      reads.summary = null;

      await expect(summary.execute(ANA, anaAccount)).rejects.toBeInstanceOf(AccountNotFoundError);
    });
  });
});
