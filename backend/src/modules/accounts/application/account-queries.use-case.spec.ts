import { AccountType, Currency } from '../domain/account';
import { AccountNotFoundError } from '../domain/account.errors';
import { InMemoryAccountRepository } from '../testing/in-memory-account.repository';
import { GetAccountBalanceUseCase } from './get-account-balance.use-case';
import { GetAccountUseCase } from './get-account.use-case';
import { ListAccountsUseCase } from './list-accounts.use-case';

const ANA = '11111111-1111-4111-8111-111111111111';
const BRUNO = '22222222-2222-4222-8222-222222222222';
const MISSING = '99999999-9999-4999-8999-999999999999';

describe('Account queries: ownership comes only from the authenticated user', () => {
  let repository: InMemoryAccountRepository;
  let list: ListAccountsUseCase;
  let get: GetAccountUseCase;
  let balance: GetAccountBalanceUseCase;
  let anaChecking: string;
  let anaSavings: string;
  let brunoAccount: string;

  beforeEach(async () => {
    repository = new InMemoryAccountRepository();
    list = new ListAccountsUseCase(repository);
    get = new GetAccountUseCase(repository);
    balance = new GetAccountBalanceUseCase(get);

    const open = (ownerId: string, accountNumber: string, name: string, type: AccountType) =>
      repository
        .create({ ownerId, accountNumber, name, type, currency: Currency.DOP })
        .then((account) => account.id);
    anaChecking = await open(ANA, '100000000001', 'Ana checking', AccountType.CHECKING);
    brunoAccount = await open(BRUNO, '100000000002', 'Bruno savings', AccountType.SAVINGS);
    anaSavings = await open(ANA, '100000000003', 'Ana savings', AccountType.SAVINGS);
  });

  describe('ListAccountsUseCase', () => {
    it("returns only the caller's accounts, oldest first", async () => {
      const mine = await list.execute(ANA);

      expect(mine.map((account) => account.id)).toEqual([anaChecking, anaSavings]);
      expect(mine.every((account) => account.ownerId === ANA)).toBe(true);
    });

    it('never mixes owners', async () => {
      expect((await list.execute(BRUNO)).map((account) => account.id)).toEqual([brunoAccount]);
    });

    it('returns an empty list for a user without accounts', async () => {
      expect(await list.execute(MISSING)).toEqual([]);
    });
  });

  describe('GetAccountUseCase', () => {
    it('returns the caller’s own account', async () => {
      const account = await get.execute(ANA, anaChecking);

      expect(account).toMatchObject({ id: anaChecking, ownerId: ANA, name: 'Ana checking' });
    });

    it("fails with NOT_FOUND for someone else's account", async () => {
      await expect(get.execute(ANA, brunoAccount)).rejects.toBeInstanceOf(AccountNotFoundError);
    });

    it('answers a missing account and a foreign account with the very same error (no probing)', async () => {
      const foreign = await get.execute(ANA, brunoAccount).catch((error: unknown) => error);
      const missing = await get.execute(ANA, MISSING).catch((error: unknown) => error);

      expect(foreign).toBeInstanceOf(AccountNotFoundError);
      expect(missing).toEqual(foreign);
      expect((foreign as AccountNotFoundError).code).toBe('NOT_FOUND');
    });
  });

  describe('GetAccountBalanceUseCase', () => {
    it('returns the balance of an own account as Money', async () => {
      const result = await balance.execute(ANA, anaSavings);

      expect(result.accountId).toBe(anaSavings);
      expect(result.currency).toBe(Currency.DOP);
      expect(result.balance.toString()).toBe('0.00');
    });

    it("fails with NOT_FOUND for someone else's account", async () => {
      await expect(balance.execute(ANA, brunoAccount)).rejects.toBeInstanceOf(AccountNotFoundError);
    });

    it('fails with NOT_FOUND for an account that does not exist', async () => {
      await expect(balance.execute(ANA, MISSING)).rejects.toBeInstanceOf(AccountNotFoundError);
    });
  });
});
