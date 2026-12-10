import { Money } from '../../../common/money/money';
import { AccountType, Currency } from '../../accounts/domain/account';
import { AccountNotFoundError } from '../../accounts/domain/account.errors';
import { InMemoryAccountRepository } from '../../accounts/testing/in-memory-account.repository';
import type { BalanceHistory } from '../domain/balance-history';
import { InvalidHistoryRangeError, InvalidTimeZoneError } from '../domain/ledger.errors';
import { SpyBalanceHistoryRepository } from '../testing/spy-balance-history.repository';
import { GetBalanceHistoryUseCase } from './get-balance-history.use-case';

const ANA = '11111111-1111-4111-8111-111111111111';
const BRUNO = '22222222-2222-4222-8222-222222222222';
const MISSING = '99999999-9999-4999-8999-999999999999';
const TZ = 'America/Santo_Domingo';

describe('GetBalanceHistoryUseCase', () => {
  let accounts: InMemoryAccountRepository;
  let reads: SpyBalanceHistoryRepository;
  let useCase: GetBalanceHistoryUseCase;
  let anaAccount: string;

  const historyOf = (accountId: string): BalanceHistory => ({
    accountId,
    currency: Currency.USD,
    timeZone: TZ,
    openingBalance: Money.ZERO,
    points: [{ date: '2026-12-08', balance: Money.parse('70.00'), entryCount: 2 }],
  });

  beforeEach(async () => {
    accounts = new InMemoryAccountRepository();
    reads = new SpyBalanceHistoryRepository();
    useCase = new GetBalanceHistoryUseCase(accounts, reads);
    anaAccount = (
      await accounts.create({
        ownerId: ANA,
        accountNumber: '500000000001',
        name: 'Main',
        type: AccountType.CHECKING,
        currency: Currency.USD,
      })
    ).id;
    reads.history = historyOf(anaAccount);
  });

  it("returns the owner's history and asks the repository for exactly the days and time zone requested", async () => {
    const history = await useCase.execute({
      ownerId: ANA,
      accountId: anaAccount,
      days: 30,
      timeZone: TZ,
    });

    expect(history).toBe(reads.history);
    expect(reads.calls).toEqual([{ accountId: anaAccount, request: { days: 30, timeZone: TZ } }]);
  });

  it.each([1, 7, 90, 366])('accepts %i days', async (days) => {
    await expect(
      useCase.execute({ ownerId: ANA, accountId: anaAccount, days, timeZone: TZ }),
    ).resolves.toBeDefined();
  });

  it.each([0, -1, 367, 1000, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects %p days before reading anything',
    async (days) => {
      await expect(
        useCase.execute({ ownerId: ANA, accountId: anaAccount, days, timeZone: TZ }),
      ).rejects.toBeInstanceOf(InvalidHistoryRangeError);
      expect(reads.calls).toEqual([]);
    },
  );

  it.each(['', 'EST', '+04:00', 'GMT-4', 'Mars/Olympus', "UTC'; DROP TABLE accounts;--"])(
    'rejects the time zone %p before reading anything',
    async (timeZone) => {
      await expect(
        useCase.execute({ ownerId: ANA, accountId: anaAccount, days: 30, timeZone }),
      ).rejects.toBeInstanceOf(InvalidTimeZoneError);
      expect(reads.calls).toEqual([]);
    },
  );

  it("answers 'not found' for somebody else's account, and never reads its history", async () => {
    await expect(
      useCase.execute({ ownerId: BRUNO, accountId: anaAccount, days: 30, timeZone: TZ }),
    ).rejects.toBeInstanceOf(AccountNotFoundError);
    expect(reads.calls).toEqual([]);
  });

  it('answers the same for an account that does not exist (it cannot tell the two apart)', async () => {
    await expect(
      useCase.execute({ ownerId: ANA, accountId: MISSING, days: 30, timeZone: TZ }),
    ).rejects.toBeInstanceOf(AccountNotFoundError);
    expect(reads.calls).toEqual([]);
  });

  it('answers not found if the account vanishes between the ownership check and the read', async () => {
    reads.history = null;

    await expect(
      useCase.execute({ ownerId: ANA, accountId: anaAccount, days: 30, timeZone: TZ }),
    ).rejects.toBeInstanceOf(AccountNotFoundError);
  });

  it('lets a time zone refused by the database (unknown to PostgreSQL) reach the caller as is', async () => {
    reads.failWith = new InvalidTimeZoneError();

    await expect(
      useCase.execute({ ownerId: ANA, accountId: anaAccount, days: 30, timeZone: TZ }),
    ).rejects.toBeInstanceOf(InvalidTimeZoneError);
  });
});
