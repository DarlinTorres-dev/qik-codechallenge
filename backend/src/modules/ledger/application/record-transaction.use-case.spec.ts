import { DomainError } from '../../../common/errors/domain.error';
import { Money } from '../../../common/money/money';
import { type Account, AccountStatus, AccountType, Currency } from '../../accounts/domain/account';
import { AccountNotFoundError } from '../../accounts/domain/account.errors';
import {
  AccountNotActiveError,
  BalanceLimitExceededError,
  IdempotencyConflictError,
  IdempotencyKeyTakenError,
  InsufficientFundsError,
  InvalidAmountError,
} from '../domain/ledger.errors';
import { TransactionType } from '../domain/transaction';
import { InMemoryLedger, SpyLedgerCacheInvalidator } from '../testing/in-memory-ledger';
import { RecordTransactionUseCase } from './record-transaction.use-case';

const ANA = '11111111-1111-4111-8111-111111111111';
const BRUNO = '22222222-2222-4222-8222-222222222222';
const MISSING = '99999999-9999-4999-8999-999999999999';

const makeAccount = (
  id: string,
  ownerId: string,
  balance = '100.00',
  status = AccountStatus.ACTIVE,
): Account => ({
  id,
  ownerId,
  accountNumber: '500000000001',
  name: 'Main',
  type: AccountType.CHECKING,
  currency: Currency.DOP,
  balance: Money.parse(balance),
  status,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
});

const ACCOUNT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ACCOUNT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ACCOUNT_BRUNO = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

describe('RecordTransactionUseCase', () => {
  let ledger: InMemoryLedger;
  let invalidator: SpyLedgerCacheInvalidator;
  let useCase: RecordTransactionUseCase;

  const run = (
    type: TransactionType,
    amount: string,
    extra: {
      accountId?: string;
      ownerId?: string;
      description?: string | null;
      idempotencyKey?: string | null;
    } = {},
  ) =>
    useCase.execute({
      ownerId: extra.ownerId ?? ANA,
      accountId: extra.accountId ?? ACCOUNT_A,
      type,
      amount: Money.parse(amount),
      description: extra.description,
      idempotencyKey: extra.idempotencyKey,
    });
  const balanceOf = (id: string): string =>
    ledger.accounts.get(id)?.balance.toString() ?? 'missing';

  beforeEach(() => {
    ledger = new InMemoryLedger();
    ledger.addAccount(makeAccount(ACCOUNT_A, ANA, '100.00'));
    ledger.addAccount(makeAccount(ACCOUNT_B, ANA, '0.00'));
    ledger.addAccount(makeAccount(ACCOUNT_BRUNO, BRUNO, '500.00'));
    invalidator = new SpyLedgerCacheInvalidator(ledger);
    useCase = new RecordTransactionUseCase(ledger, invalidator);
  });

  describe('credits and debits', () => {
    it('applies a credit: stores the entry with balance_after and updates the balance', async () => {
      const entry = await run(TransactionType.CREDIT, '50.25', { description: 'Salary' });

      expect(entry).toMatchObject({
        accountId: ACCOUNT_A,
        type: TransactionType.CREDIT,
        description: 'Salary',
        idempotencyKey: null,
      });
      expect(entry.amount.toString()).toBe('50.25');
      expect(entry.balanceAfter.toString()).toBe('150.25');
      expect(balanceOf(ACCOUNT_A)).toBe('150.25');
      expect(ledger.entries).toEqual([entry]);
    });

    it('applies a debit', async () => {
      const entry = await run(TransactionType.DEBIT, '30.10');

      expect(entry.balanceAfter.toString()).toBe('69.90');
      expect(balanceOf(ACCOUNT_A)).toBe('69.90');
    });

    it('allows a debit of the whole balance and leaves exactly zero', async () => {
      await run(TransactionType.DEBIT, '100.00');

      expect(balanceOf(ACCOUNT_A)).toBe('0.00');
    });

    it('is exact: 0.10 + 0.20 credited on an empty account is 0.30', async () => {
      await run(TransactionType.CREDIT, '0.10', { accountId: ACCOUNT_B });
      await run(TransactionType.CREDIT, '0.20', { accountId: ACCOUNT_B });

      expect(balanceOf(ACCOUNT_B)).toBe('0.30');
    });

    it('trims the description and stores a blank one as no description', async () => {
      const trimmed = await run(TransactionType.CREDIT, '1.00', { description: '  Gift  ' });
      const blank = await run(TransactionType.CREDIT, '1.00', { description: '    ' });
      const absent = await run(TransactionType.CREDIT, '1.00');

      expect([trimmed.description, blank.description, absent.description]).toEqual([
        'Gift',
        null,
        null,
      ]);
    });
  });

  describe('rejections leave NOTHING behind', () => {
    const untouched = (): void => {
      expect(ledger.entries).toHaveLength(0);
      expect(balanceOf(ACCOUNT_A)).toBe('100.00');
    };

    it('a debit larger than the balance fails with INSUFFICIENT_FUNDS', async () => {
      await expect(run(TransactionType.DEBIT, '100.01')).rejects.toBeInstanceOf(
        InsufficientFundsError,
      );
      untouched();
    });

    it.each([TransactionType.CREDIT, TransactionType.DEBIT])(
      'a zero %s fails with INVALID_AMOUNT',
      async (type) => {
        await expect(run(type, '0.00')).rejects.toBeInstanceOf(InvalidAmountError);
        untouched();
      },
    );

    it('a credit beyond the representable maximum fails with BALANCE_LIMIT_EXCEEDED', async () => {
      ledger.addAccount(makeAccount(ACCOUNT_A, ANA, '92233720368547758.07'));

      await expect(run(TransactionType.CREDIT, '0.01')).rejects.toBeInstanceOf(
        BalanceLimitExceededError,
      );
      expect(ledger.entries).toHaveLength(0);
    });

    it('an operation on a CLOSED account fails with ACCOUNT_NOT_ACTIVE', async () => {
      ledger.addAccount(makeAccount(ACCOUNT_A, ANA, '100.00', AccountStatus.CLOSED));

      await expect(run(TransactionType.CREDIT, '1.00')).rejects.toBeInstanceOf(
        AccountNotActiveError,
      );
      expect(ledger.entries).toHaveLength(0);
    });

    it("someone else's account fails with NOT_FOUND and does not touch it", async () => {
      await expect(
        run(TransactionType.DEBIT, '1.00', { ownerId: BRUNO, accountId: ACCOUNT_A }),
      ).rejects.toBeInstanceOf(AccountNotFoundError);
      untouched();
    });

    it('a missing account fails with the very same NOT_FOUND error', async () => {
      const foreign = await run(TransactionType.DEBIT, '1.00', {
        ownerId: BRUNO,
        accountId: ACCOUNT_A,
      }).catch((e: unknown) => e);
      const missing = await run(TransactionType.DEBIT, '1.00', { accountId: MISSING }).catch(
        (e: unknown) => e,
      );

      expect(missing).toEqual(foreign);
      expect((foreign as DomainError).code).toBe('NOT_FOUND');
    });
  });

  describe('atomicity', () => {
    it('rolls back the entry when the balance update fails', async () => {
      ledger.failAt = { point: 'afterUpdateBalance', error: new Error('connection lost') };

      await expect(run(TransactionType.DEBIT, '40.00')).rejects.toThrow('connection lost');

      expect(ledger.entries).toHaveLength(0);
      expect(balanceOf(ACCOUNT_A)).toBe('100.00');
    });

    it('rolls back everything when the failure happens right after the insert', async () => {
      ledger.failAt = { point: 'afterInsert', error: new Error('disk full') };

      await expect(run(TransactionType.CREDIT, '40.00')).rejects.toThrow('disk full');

      expect(ledger.entries).toHaveLength(0);
      expect(balanceOf(ACCOUNT_A)).toBe('100.00');
    });

    it('works normally again after a rolled back failure', async () => {
      ledger.failAt = { point: 'afterUpdateBalance', error: new Error('boom') };
      await run(TransactionType.DEBIT, '40.00').catch(() => undefined);

      await run(TransactionType.DEBIT, '40.00');

      expect(ledger.entries).toHaveLength(1);
      expect(balanceOf(ACCOUNT_A)).toBe('60.00');
    });

    it('runs each operation in exactly one unit of work', async () => {
      await run(TransactionType.CREDIT, '1.00');

      expect(ledger.runs).toBe(1);
    });
  });

  describe('idempotency', () => {
    const KEY = 'retry-key-0001';

    it('same key and same content returns the ORIGINAL entry without writing again', async () => {
      const first = await run(TransactionType.DEBIT, '30.00', {
        idempotencyKey: KEY,
        description: 'Rent',
      });
      const retry = await run(TransactionType.DEBIT, '30.00', {
        idempotencyKey: KEY,
        description: 'Rent',
      });

      expect(retry).toEqual(first);
      expect(retry.id).toBe(first.id);
      expect(ledger.entries).toHaveLength(1);
      expect(balanceOf(ACCOUNT_A)).toBe('70.00'); // debited once, not twice
    });

    it('replays even when the funds would no longer allow the operation', async () => {
      const first = await run(TransactionType.DEBIT, '100.00', { idempotencyKey: KEY });

      const retry = await run(TransactionType.DEBIT, '100.00', { idempotencyKey: KEY });

      expect(retry.id).toBe(first.id); // not INSUFFICIENT_FUNDS: the original already succeeded
      expect(balanceOf(ACCOUNT_A)).toBe('0.00');
    });

    it('treats a description that differs only by surrounding spaces as the same content', async () => {
      const first = await run(TransactionType.CREDIT, '5.00', {
        idempotencyKey: KEY,
        description: 'Gift',
      });
      const retry = await run(TransactionType.CREDIT, '5.00', {
        idempotencyKey: KEY,
        description: '  Gift ',
      });

      expect(retry.id).toBe(first.id);
    });

    interface Variant {
      type: TransactionType;
      amount: string;
      description?: string | null;
    }
    it.each<[string, Variant]>([
      ['a different amount', { type: TransactionType.DEBIT, amount: '30.01' }],
      ['a different type', { type: TransactionType.CREDIT, amount: '30.00' }],
      [
        'a different description',
        { type: TransactionType.DEBIT, amount: '30.00', description: 'Other' },
      ],
      [
        'a missing description',
        { type: TransactionType.DEBIT, amount: '30.00', description: null },
      ],
    ])('same key with %s is an IDEMPOTENCY_CONFLICT and changes nothing', async (_label, other) => {
      await run(TransactionType.DEBIT, '30.00', { idempotencyKey: KEY, description: 'Rent' });

      await expect(
        run(other.type, other.amount, {
          idempotencyKey: KEY,
          description: other.description ?? undefined,
        }),
      ).rejects.toBeInstanceOf(IdempotencyConflictError);

      expect(ledger.entries).toHaveLength(1);
      expect(balanceOf(ACCOUNT_A)).toBe('70.00');
    });

    it('keys are per account: the same key on another account is an independent operation', async () => {
      await run(TransactionType.CREDIT, '10.00', { idempotencyKey: KEY, accountId: ACCOUNT_A });
      await run(TransactionType.CREDIT, '99.00', { idempotencyKey: KEY, accountId: ACCOUNT_B });

      expect(ledger.entries).toHaveLength(2);
      expect(balanceOf(ACCOUNT_B)).toBe('99.00');
    });

    it('without a key, identical requests are independent operations', async () => {
      await run(TransactionType.CREDIT, '1.00');
      await run(TransactionType.CREDIT, '1.00');

      expect(ledger.entries).toHaveLength(2);
      expect(balanceOf(ACCOUNT_A)).toBe('102.00');
    });

    it("another user cannot probe or reuse a key of someone else's account: plain NOT_FOUND", async () => {
      await run(TransactionType.DEBIT, '30.00', { idempotencyKey: KEY });

      const probe = await run(TransactionType.DEBIT, '30.00', {
        idempotencyKey: KEY,
        ownerId: BRUNO,
        accountId: ACCOUNT_A,
      }).catch((error: unknown) => error);

      expect(probe).toBeInstanceOf(AccountNotFoundError);
      expect(ledger.entries).toHaveLength(1);
    });

    it('a rejected operation does not "use up" its key', async () => {
      await expect(
        run(TransactionType.DEBIT, '500.00', { idempotencyKey: KEY }),
      ).rejects.toBeInstanceOf(InsufficientFundsError);

      const ok = await run(TransactionType.DEBIT, '50.00', { idempotencyKey: KEY });

      expect(ok.amount.toString()).toBe('50.00');
    });
  });

  describe('cache invalidation (derived read data, never the source of truth)', () => {
    it('invalidates the owner and the account after a new entry is stored', async () => {
      await run(TransactionType.CREDIT, '5.00');

      expect(invalidator.calls).toEqual([{ ownerId: ANA, accountId: ACCOUNT_A }]);
    });

    it('invalidates only AFTER the entry is committed, never before it exists', async () => {
      await run(TransactionType.CREDIT, '5.00');

      expect(invalidator.seenEntries).toEqual([1]); // the entry was already stored when it ran
    });

    it('does not invalidate when the operation is rejected', async () => {
      await run(TransactionType.DEBIT, '500.00').catch(() => undefined); // insufficient funds
      await run(TransactionType.CREDIT, '0.00').catch(() => undefined); // invalid amount
      await run(TransactionType.CREDIT, '1.00', { ownerId: BRUNO }).catch(() => undefined); // not theirs

      expect(invalidator.calls).toEqual([]);
    });

    it('does not invalidate when the transaction is rolled back', async () => {
      ledger.failAt = { point: 'afterUpdateBalance', error: new Error('boom') };

      await run(TransactionType.DEBIT, '10.00').catch(() => undefined);

      expect(invalidator.calls).toEqual([]);
    });

    it('does not invalidate on an idempotent replay: nothing changed', async () => {
      await run(TransactionType.DEBIT, '10.00', { idempotencyKey: 'replay-key-0001' });
      await run(TransactionType.DEBIT, '10.00', { idempotencyKey: 'replay-key-0001' });
      await run(TransactionType.DEBIT, '10.00', { idempotencyKey: 'replay-key-0001' });

      expect(invalidator.calls).toHaveLength(1);
    });

    it('invalidates once for a retry that ends up creating the entry (UNIQUE backstop path)', async () => {
      ledger.blindLookups = 1; // no winner exists, so the retry pass simply creates the entry

      await run(TransactionType.CREDIT, '1.00', { idempotencyKey: 'retry-key-0002' });

      expect(invalidator.calls).toHaveLength(1);
    });

    it('a failing invalidation NEVER fails the committed operation, nor changes its result', async () => {
      invalidator.failWith = new Error('redis exploded');

      const entry = await run(TransactionType.DEBIT, '30.00');

      expect(entry.balanceAfter.toString()).toBe('70.00');
      expect(balanceOf(ACCOUNT_A)).toBe('70.00'); // the write is intact
      expect(ledger.entries).toHaveLength(1);
      expect(invalidator.calls).toHaveLength(1); // it was attempted
    });

    it('invalidates once per created entry in a sequence', async () => {
      await run(TransactionType.CREDIT, '1.00');
      await run(TransactionType.DEBIT, '1.00');
      await run(TransactionType.CREDIT, '1.00', { accountId: ACCOUNT_B });

      expect(invalidator.calls.map((call) => call.accountId)).toEqual([
        ACCOUNT_A,
        ACCOUNT_A,
        ACCOUNT_B,
      ]);
    });
  });

  describe('UNIQUE backstop for concurrent retries', () => {
    const KEY = 'concurrent-key-1';

    beforeEach(async () => {
      // A concurrent request already committed an entry with this key...
      await run(TransactionType.DEBIT, '30.00', { idempotencyKey: KEY });
      // ...but our look-up does not see it yet, so the INSERT hits the UNIQUE constraint.
      ledger.blindLookups = 1;
    });

    it('retries once and answers from the winner when the content matches', async () => {
      const winner = ledger.entries[0];

      const result = await run(TransactionType.DEBIT, '30.00', { idempotencyKey: KEY });

      expect(result.id).toBe(winner?.id);
      expect(ledger.entries).toHaveLength(1);
      expect(balanceOf(ACCOUNT_A)).toBe('70.00');
    });

    it('retries once and reports a conflict when the content differs', async () => {
      await expect(
        run(TransactionType.DEBIT, '31.00', { idempotencyKey: KEY }),
      ).rejects.toBeInstanceOf(IdempotencyConflictError);
      expect(ledger.entries).toHaveLength(1);
    });

    it('does not retry forever: a second collision surfaces as an internal error', async () => {
      ledger.blindLookups = 2;

      await expect(
        run(TransactionType.DEBIT, '30.00', { idempotencyKey: KEY }),
      ).rejects.toBeInstanceOf(IdempotencyKeyTakenError);
      expect(IdempotencyKeyTakenError.prototype).not.toBeInstanceOf(DomainError);
    });
  });

  describe('invariants over a long random sequence (against an independent bigint model)', () => {
    it('never goes negative, chains balance_after exactly and ends with credits - successful debits', async () => {
      // mulberry32: a small deterministic PRNG, so the run is reproducible. (A plain LCG was tried
      // first: its lowest bit strictly alternates, which made credits and debits alternate and
      // never produced an insufficient-funds case.)
      let state = 0x9e3779b9;
      const next = (max: number): number => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) % max;
      };
      ledger.addAccount(makeAccount(ACCOUNT_A, ANA, '0.00'));
      let model = 0n; // independent reference, in cents
      let accepted = 0;
      let rejected = 0;

      for (let step = 0; step < 200; step++) {
        const type = next(2) === 0 ? TransactionType.CREDIT : TransactionType.DEBIT;
        const cents = BigInt(1 + next(20_000)); // 0.01 .. 200.00
        const amount = Money.fromCents(cents).toString();
        try {
          const entry = await run(type, amount);
          model += type === TransactionType.CREDIT ? cents : -cents;
          expect(entry.balanceAfter.cents).toBe(model);
          accepted++;
        } catch (error) {
          expect(error).toBeInstanceOf(InsufficientFundsError);
          expect(type).toBe(TransactionType.DEBIT);
          rejected++;
        }
        expect(model).toBeGreaterThanOrEqual(0n);
        expect(ledger.accounts.get(ACCOUNT_A)?.balance.cents).toBe(model);
      }

      expect(accepted + rejected).toBe(200);
      expect(rejected).toBeGreaterThan(0); // the sequence really exercised both outcomes
      expect(ledger.entries).toHaveLength(accepted);
      const credits = ledger.entries
        .filter((e) => e.type === TransactionType.CREDIT)
        .reduce((s, e) => s + e.amount.cents, 0n);
      const debits = ledger.entries
        .filter((e) => e.type === TransactionType.DEBIT)
        .reduce((s, e) => s + e.amount.cents, 0n);
      expect(credits - debits).toBe(model);
    });
  });
});
