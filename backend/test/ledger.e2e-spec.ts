import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { LedgerSession, LedgerUnitOfWork } from '../src/modules/ledger/domain/ports';
import { TypeOrmLedgerUnitOfWork } from '../src/modules/ledger/infrastructure/typeorm-ledger.unit-of-work';
import { createApp, flushCache, resetDatabase } from './helpers/create-app';
import { graphql, type GraphqlResponse, type Session, signUp } from './helpers/graphql';
import {
  centsOf,
  dbBalance,
  dbEntries,
  entryOf,
  errorCode,
  lit,
  record,
  recordMutation,
  replayChain,
  TX_FIELDS,
  type TxView,
} from './helpers/ledger';

const MISSING_ID = '99999999-9999-4999-8999-999999999999';

interface Page {
  items: TxView[];
  totalCount: number;
  page: number;
  pageSize: number;
  hasNextPage: boolean;
}

interface Summary {
  accountId: string;
  currency: string;
  balance: string;
  totalCredits: string;
  totalDebits: string;
  transactionCount: number;
}

describe('Ledger (GraphQL, real PostgreSQL)', () => {
  let app: INestApplication;
  let db: DataSource;
  let ana: Session;
  let bruno: Session;

  const openAccount = async (token: string, currency = 'DOP'): Promise<string> => {
    const response = await graphql<{ createAccount: { id: string } }>(
      app,
      `mutation { createAccount(input: { name: "Ledger test", type: CHECKING, currency: ${currency} }) { id } }`,
      token,
    );
    const id = response.data?.createAccount.id;
    if (!id) {
      throw new Error(`createAccount failed: ${JSON.stringify(response.errors)}`);
    }
    return id;
  };

  const credit = (token: string, accountId: string, amount: string, extra = {}) =>
    record(app, token, { accountId, type: 'CREDIT', amount, ...extra });
  const debit = (token: string, accountId: string, amount: string, extra = {}) =>
    record(app, token, { accountId, type: 'DEBIT', amount, ...extra });
  const countEntries = async (): Promise<number> => {
    const rows: { count: string }[] = await db.query('SELECT count(*) FROM transactions');
    return Number(rows[0]?.count);
  };

  beforeAll(async () => {
    app = await createApp();
    db = app.get(DataSource);
    // Registered ONCE: /auth/register is rate limited per IP (see accounts.e2e-spec.ts).
    await resetDatabase(app);
    ana = await signUp(app, 'ana@example.com', 'Ana Pérez');
    bruno = await signUp(app, 'bruno@example.com', 'Bruno Díaz');
  });

  beforeEach(async () => {
    await db.query('TRUNCATE TABLE accounts CASCADE'); // also empties transactions
    await flushCache(app); // raw SQL bypasses the cache invalidation: start every test cold
  });

  afterAll(async () => {
    await app.close();
  });

  describe('recordTransaction: credits and debits', () => {
    it('credits an account and returns the stored entry', async () => {
      const accountId = await openAccount(ana.accessToken);

      const entry = entryOf(
        await credit(ana.accessToken, accountId, '50.25', { description: 'Salary' }),
      );

      expect(entry).toMatchObject({
        accountId,
        type: 'CREDIT',
        amount: '50.25',
        balanceAfter: '50.25',
        description: 'Salary',
        idempotencyKey: null,
      });
      expect(entry.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(Number.isNaN(Date.parse(entry.createdAt))).toBe(false);
      expect(await dbBalance(db, accountId)).toBe('5025');
    });

    it('debits an account, and the balance seen through the accounts API matches', async () => {
      const accountId = await openAccount(ana.accessToken);
      await credit(ana.accessToken, accountId, '100.00');

      const entry = entryOf(await debit(ana.accessToken, accountId, '30.10'));
      const balance = await graphql<{ accountBalance: { balance: string } }>(
        app,
        `{ accountBalance(accountId: ${lit(accountId)}) { balance } }`,
        ana.accessToken,
      );

      expect(entry.balanceAfter).toBe('69.90');
      expect(balance.data?.accountBalance.balance).toBe('69.90');
    });

    it('allows debiting the whole balance, leaving exactly 0.00', async () => {
      const accountId = await openAccount(ana.accessToken);
      await credit(ana.accessToken, accountId, '100.00');

      expect(entryOf(await debit(ana.accessToken, accountId, '100.00')).balanceAfter).toBe('0.00');
    });

    it('rejects a debit larger than the balance with INSUFFICIENT_FUNDS and changes nothing', async () => {
      const accountId = await openAccount(ana.accessToken);
      await credit(ana.accessToken, accountId, '100.00');

      const response = await debit(ana.accessToken, accountId, '100.01');

      expect(response.data).toBeNull();
      expect(response.errors?.[0]).toMatchObject({
        message: 'Insufficient funds',
        extensions: { code: 'INSUFFICIENT_FUNDS' },
      });
      expect(await countEntries()).toBe(1);
      expect(await dbBalance(db, accountId)).toBe('10000');
    });

    it('rejects any debit from an empty account', async () => {
      const accountId = await openAccount(ana.accessToken);

      expect(errorCode(await debit(ana.accessToken, accountId, '0.01'))).toBe('INSUFFICIENT_FUNDS');
      expect(await countEntries()).toBe(0);
    });

    it.each(['CREDIT', 'DEBIT'] as const)('rejects a zero %s with INVALID_AMOUNT', async (type) => {
      const accountId = await openAccount(ana.accessToken);
      await credit(ana.accessToken, accountId, '10.00');

      for (const zero of ['0', '0.0', '0.00']) {
        const response = await record(app, ana.accessToken, { accountId, type, amount: zero });
        expect(errorCode(response)).toBe('INVALID_AMOUNT');
      }
      expect(await countEntries()).toBe(1);
    });

    it.each([
      ['a negative amount', '-5.00'],
      ['three decimals', '1.005'],
      ['an exponent', '1e3'],
      ['a comma decimal', '1,50'],
      ['thousands separators', '1,000.00'],
      ['letters', 'abc'],
      ['an empty string', ''],
      ['surrounding spaces', ' 5.00 '],
      ['a leading plus', '+5'],
      ['leading zeros', '007.50'],
      ['a non-ASCII digit', '٥'],
      ['an amount above the BIGINT maximum', '92233720368547758.08'],
    ])('rejects %s (%j) with INVALID_MONEY and writes nothing', async (_label, amount) => {
      const accountId = await openAccount(ana.accessToken);

      const response = await credit(ana.accessToken, accountId, amount);

      expect(errorCode(response)).toBe('INVALID_MONEY');
      expect(await countEntries()).toBe(0);
    });

    it.each([
      ['an integer literal', '5'],
      ['a float literal', '5.5'],
      ['null', 'null'],
      ['a boolean', 'true'],
    ])('rejects %s: amounts are never numbers (schema level)', async (_label, literal) => {
      const accountId = await openAccount(ana.accessToken);

      const response = await graphql(
        app,
        recordMutation({ accountId, type: 'CREDIT', amount: literal }),
        ana.accessToken,
      );

      expect(errorCode(response)).toBe('GRAPHQL_VALIDATION_FAILED');
      expect(await countEntries()).toBe(0);
    });

    it('applies exact arithmetic: 0.10 + 0.20 = 0.30 and 100 x 0.01 = 1.00', async () => {
      const accountId = await openAccount(ana.accessToken);
      await credit(ana.accessToken, accountId, '0.10');
      expect(entryOf(await credit(ana.accessToken, accountId, '0.20')).balanceAfter).toBe('0.30');

      for (let i = 0; i < 70; i++) {
        await credit(ana.accessToken, accountId, '0.01');
      }

      const summary = await graphql<{ balanceSummary: Summary }>(
        app,
        `{ balanceSummary(accountId: ${lit(accountId)}) { balance } }`,
        ana.accessToken,
      );
      expect(summary.data?.balanceSummary.balance).toBe('1.00');
    });

    it('keeps exact cents beyond 2^53 and refuses to exceed the BIGINT maximum', async () => {
      const accountId = await openAccount(ana.accessToken);
      expect(
        entryOf(await credit(ana.accessToken, accountId, '90071992547409.93')).balanceAfter,
      ).toBe('90071992547409.93');
      expect(entryOf(await credit(ana.accessToken, accountId, '0.01')).balanceAfter).toBe(
        '90071992547409.94',
      );
      expect(entryOf(await debit(ana.accessToken, accountId, '0.02')).balanceAfter).toBe(
        '90071992547409.92',
      );

      const topUp = entryOf(await credit(ana.accessToken, accountId, '92143648376000348.15'));
      expect(topUp.balanceAfter).toBe('92233720368547758.07'); // exactly the maximum

      const overflow = await credit(ana.accessToken, accountId, '0.01');
      expect(errorCode(overflow)).toBe('BALANCE_LIMIT_EXCEEDED');
      expect(await dbBalance(db, accountId)).toBe('9223372036854775807');
    });

    it('trims the description and stores a blank one as null', async () => {
      const accountId = await openAccount(ana.accessToken);

      const trimmed = entryOf(
        await credit(ana.accessToken, accountId, '1.00', { description: '  Gift  ' }),
      );
      const blank = entryOf(
        await credit(ana.accessToken, accountId, '1.00', { description: '    ' }),
      );

      expect([trimmed.description, blank.description]).toEqual(['Gift', null]);
    });

    it('rejects a description over 140 characters, a bad idempotency key and a malformed account id', async () => {
      const accountId = await openAccount(ana.accessToken);

      const longText = await credit(ana.accessToken, accountId, '1.00', {
        description: 'x'.repeat(141),
      });
      const shortKey = await credit(ana.accessToken, accountId, '1.00', {
        idempotencyKey: 'short',
      });
      const badAccount = await credit(ana.accessToken, 'not-a-uuid', '1.00');

      expect([errorCode(longText), errorCode(shortKey), errorCode(badAccount)]).toEqual([
        'BAD_REQUEST',
        'BAD_REQUEST',
        'BAD_REQUEST',
      ]);
      expect(JSON.stringify([longText, shortKey, badAccount])).not.toMatch(
        /INTERNAL_SERVER_ERROR|invalid input syntax/i,
      );
      expect(await countEntries()).toBe(0);
    });

    it('refuses an input that tries to choose the owner (no userId field exists)', async () => {
      const accountId = await openAccount(ana.accessToken);

      const response = await graphql(
        app,
        `mutation { recordTransaction(input: { accountId: ${lit(accountId)}, type: CREDIT, amount: "1.00", userId: ${lit(bruno.user.id)} }) { id } }`,
        ana.accessToken,
      );

      expect(errorCode(response)).toBe('GRAPHQL_VALIDATION_FAILED');
      expect(await countEntries()).toBe(0);
    });

    it('requires authentication for every operation', async () => {
      const accountId = await openAccount(ana.accessToken);
      const operations = [
        recordMutation({ accountId, type: 'CREDIT', amount: '"1.00"' }),
        `{ transactions(accountId: ${lit(accountId)}) { totalCount } }`,
        `{ balanceSummary(accountId: ${lit(accountId)}) { balance } }`,
      ];

      for (const operation of operations) {
        expect(errorCode(await graphql(app, operation))).toBe('UNAUTHENTICATED');
        expect(errorCode(await graphql(app, operation, 'not.a.jwt'))).toBe('UNAUTHENTICATED');
      }
      expect(await countEntries()).toBe(0);
    });

    it('refuses to operate on a CLOSED account', async () => {
      const accountId = await openAccount(ana.accessToken);
      await credit(ana.accessToken, accountId, '10.00');
      await db.query(`UPDATE accounts SET status = 'CLOSED' WHERE id = $1`, [accountId]);

      expect(errorCode(await credit(ana.accessToken, accountId, '1.00'))).toBe(
        'ACCOUNT_NOT_ACTIVE',
      );
      expect(errorCode(await debit(ana.accessToken, accountId, '1.00'))).toBe('ACCOUNT_NOT_ACTIVE');
      expect(await countEntries()).toBe(1);
    });

    it('moves updated_at forward on every balance change (real time, never backwards)', async () => {
      const accountId = await openAccount(ana.accessToken);
      const readUpdatedAt = async (): Promise<number> => {
        const rows: { updated_at: Date }[] = await db.query(
          'SELECT updated_at FROM accounts WHERE id = $1',
          [accountId],
        );
        return rows[0]?.updated_at.getTime() ?? 0;
      };
      const before = await readUpdatedAt();

      await credit(ana.accessToken, accountId, '5.00');
      const afterFirst = await readUpdatedAt();
      await debit(ana.accessToken, accountId, '1.00');
      const afterSecond = await readUpdatedAt();

      expect(afterFirst).toBeGreaterThan(before);
      expect(afterSecond).toBeGreaterThanOrEqual(afterFirst);
    });
  });

  describe('ownership isolation (the owner always comes from the JWT)', () => {
    let anasAccount: string;

    beforeEach(async () => {
      anasAccount = await openAccount(ana.accessToken);
      await credit(ana.accessToken, anasAccount, '100.00', { idempotencyKey: 'anas-secret-key-1' });
    });

    it("answers NOT_FOUND when another user tries to credit or debit someone else's account", async () => {
      for (const attempt of [credit, debit]) {
        const response = await attempt(bruno.accessToken, anasAccount, '10.00');

        expect(response.data).toBeNull();
        expect(response.errors?.[0]).toMatchObject({
          message: 'Account not found',
          extensions: { code: 'NOT_FOUND' },
        });
      }
      expect(await countEntries()).toBe(1);
      expect(await dbBalance(db, anasAccount)).toBe('10000');
    });

    it('gives the exact same answer for a foreign account and for one that does not exist', async () => {
      const foreign = await debit(bruno.accessToken, anasAccount, '1.00');
      const missing = await debit(bruno.accessToken, MISSING_ID, '1.00');

      expect(missing.errors?.[0]?.message).toBe(foreign.errors?.[0]?.message);
      expect(errorCode(missing)).toBe(errorCode(foreign));
    });

    it("cannot reveal or reuse another account's idempotency key", async () => {
      const probe = await credit(bruno.accessToken, anasAccount, '100.00', {
        idempotencyKey: 'anas-secret-key-1',
      });

      expect(errorCode(probe)).toBe('NOT_FOUND'); // not IDEMPOTENCY_CONFLICT, not the original entry
      expect(JSON.stringify(probe)).not.toContain('anas-secret-key-1');
    });

    it('cannot list the entries or read the summary of a foreign account', async () => {
      const list = await graphql(
        app,
        `{ transactions(accountId: ${lit(anasAccount)}) { totalCount items { id } } }`,
        bruno.accessToken,
      );
      const summary = await graphql(
        app,
        `{ balanceSummary(accountId: ${lit(anasAccount)}) { balance } }`,
        bruno.accessToken,
      );

      expect(list.data).toBeNull();
      expect(errorCode(list)).toBe('NOT_FOUND');
      expect(summary.data).toBeNull();
      expect(errorCode(summary)).toBe('NOT_FOUND');
    });

    it('lets each user work independently on their own accounts', async () => {
      const brunosAccount = await openAccount(bruno.accessToken);

      await credit(bruno.accessToken, brunosAccount, '7.00');

      expect(await dbBalance(db, brunosAccount)).toBe('700');
      expect(await dbBalance(db, anasAccount)).toBe('10000');
    });
  });

  describe('idempotency', () => {
    const KEY = 'retry-key-0001';
    let accountId: string;

    beforeEach(async () => {
      accountId = await openAccount(ana.accessToken);
      await credit(ana.accessToken, accountId, '100.00');
    });

    it('a retry with the same key and content returns the ORIGINAL entry and does not duplicate it', async () => {
      const first = entryOf(
        await debit(ana.accessToken, accountId, '30.00', {
          idempotencyKey: KEY,
          description: 'Rent',
        }),
      );
      const retry = entryOf(
        await debit(ana.accessToken, accountId, '30.00', {
          idempotencyKey: KEY,
          description: 'Rent',
        }),
      );

      expect(retry).toEqual(first);
      expect(retry.idempotencyKey).toBe(KEY);
      expect(await countEntries()).toBe(2); // the funding credit + ONE debit
      expect(await dbBalance(db, accountId)).toBe('7000'); // debited once
    });

    it('answers a retry from the original even when the funds are gone', async () => {
      const first = entryOf(
        await debit(ana.accessToken, accountId, '100.00', { idempotencyKey: KEY }),
      );

      const retry = await debit(ana.accessToken, accountId, '100.00', { idempotencyKey: KEY });

      expect(entryOf(retry).id).toBe(first.id); // not INSUFFICIENT_FUNDS: the original succeeded
      expect(await dbBalance(db, accountId)).toBe('0');
    });

    it.each([
      ['a different amount', 'DEBIT', '30.01', 'Rent'],
      ['a different type', 'CREDIT', '30.00', 'Rent'],
      ['a different description', 'DEBIT', '30.00', 'Other'],
    ] as const)(
      'the same key with %s is an IDEMPOTENCY_CONFLICT and changes nothing',
      async (_label, type, amount, description) => {
        await debit(ana.accessToken, accountId, '30.00', {
          idempotencyKey: KEY,
          description: 'Rent',
        });

        const conflict = await record(app, ana.accessToken, {
          accountId,
          type,
          amount,
          description,
          idempotencyKey: KEY,
        });

        expect(conflict.data).toBeNull();
        expect(conflict.errors?.[0]).toMatchObject({
          message: 'The idempotency key was already used with different parameters',
          extensions: { code: 'IDEMPOTENCY_CONFLICT' },
        });
        expect(await countEntries()).toBe(2);
        expect(await dbBalance(db, accountId)).toBe('7000');
      },
    );

    it('keys are per account: the same key on another account is an independent operation', async () => {
      const other = await openAccount(ana.accessToken);

      const a = entryOf(await credit(ana.accessToken, accountId, '1.00', { idempotencyKey: KEY }));
      const b = entryOf(await credit(ana.accessToken, other, '9.00', { idempotencyKey: KEY }));

      expect(a.id).not.toBe(b.id);
      expect(await dbBalance(db, other)).toBe('900');
    });

    it('without a key, identical requests are independent operations', async () => {
      await credit(ana.accessToken, accountId, '1.00');
      await credit(ana.accessToken, accountId, '1.00');

      expect(await dbBalance(db, accountId)).toBe('10200');
    });

    it('a rejected operation does not consume its key', async () => {
      const failed = await debit(ana.accessToken, accountId, '500.00', { idempotencyKey: KEY });
      expect(errorCode(failed)).toBe('INSUFFICIENT_FUNDS');

      const ok = entryOf(await debit(ana.accessToken, accountId, '50.00', { idempotencyKey: KEY }));

      expect(ok.amount).toBe('50.00');
      expect(await dbBalance(db, accountId)).toBe('5000');
    });
  });

  describe('atomicity: a failure at any point rolls the whole operation back (real PostgreSQL transaction)', () => {
    /** Delegates to the REAL unit of work, but makes the work fail at a chosen point. */
    class FailingUnitOfWork extends LedgerUnitOfWork {
      constructor(
        private readonly real: LedgerUnitOfWork,
        private readonly failAt: 'afterInsert' | 'onUpdateBalance',
      ) {
        super();
      }

      run<T>(work: (session: LedgerSession) => Promise<T>): Promise<T> {
        return this.real.run((session) =>
          work({
            lockAccount: (owner, account) => session.lockAccount(owner, account),
            findByIdempotencyKey: (account, key) => session.findByIdempotencyKey(account, key),
            insert: async (entry) => {
              const stored = await session.insert(entry); // really written inside the transaction...
              if (this.failAt === 'afterInsert') {
                throw new Error('simulated crash right after the INSERT');
              }
              return stored;
            },
            updateBalance: async (account, balance) => {
              if (this.failAt === 'onUpdateBalance') {
                throw new Error('simulated crash before the balance update');
              }
              await session.updateBalance(account, balance);
            },
          }),
        );
      }
    }

    it.each([
      ['right after the entry is inserted', 'afterInsert'],
      ['when the balance is about to be updated', 'onUpdateBalance'],
    ] as const)('%s: no entry survives and the balance is untouched', async (_label, failAt) => {
      const accountId = await openAccount(ana.accessToken);
      await credit(ana.accessToken, accountId, '100.00');
      const failing = await createApp((builder) =>
        builder.overrideProvider(LedgerUnitOfWork).useFactory({
          factory: (dataSource: DataSource) =>
            new FailingUnitOfWork(new TypeOrmLedgerUnitOfWork(dataSource), failAt),
          inject: [DataSource],
        }),
      );

      const response = await record(failing, ana.accessToken, {
        accountId,
        type: 'DEBIT',
        amount: '40.00',
        idempotencyKey: 'crash-key-0001',
      });
      await failing.close();

      expect(response.data).toBeNull();
      expect(errorCode(response)).toBe('INTERNAL_SERVER_ERROR');
      expect(await countEntries()).toBe(1); // only the funding credit
      expect(await dbBalance(db, accountId)).toBe('10000');
      const chain = replayChain(await dbEntries(db, accountId));
      expect(chain.problems).toEqual([]);
    });

    it('after a rolled back failure the same request, with the same key, succeeds normally', async () => {
      const accountId = await openAccount(ana.accessToken);
      await credit(ana.accessToken, accountId, '100.00');
      const failing = await createApp((builder) =>
        builder.overrideProvider(LedgerUnitOfWork).useFactory({
          factory: (dataSource: DataSource) =>
            new FailingUnitOfWork(new TypeOrmLedgerUnitOfWork(dataSource), 'afterInsert'),
          inject: [DataSource],
        }),
      );
      await record(failing, ana.accessToken, {
        accountId,
        type: 'DEBIT',
        amount: '40.00',
        idempotencyKey: 'crash-key-0002',
      });
      await failing.close();

      const retry = await debit(ana.accessToken, accountId, '40.00', {
        idempotencyKey: 'crash-key-0002',
      });

      expect(entryOf(retry).balanceAfter).toBe('60.00');
      expect(await countEntries()).toBe(2);
    });
  });

  describe('transactions query: filters and pagination', () => {
    let accountId: string;
    let otherAccountId: string;
    const BASE = Date.UTC(2026, 2, 1, 0, 0, 0); // 2026-03-01T00:00:00Z
    const hour = 3_600_000;
    /** Entry i is created at BASE + i hours; even i are CREDITs, odd i are DEBITs. */
    const at = (i: number): string => new Date(BASE + i * hour).toISOString();

    const page = (args: string, id = accountId, token = ana.accessToken) =>
      graphql<{ transactions: Page }>(
        app,
        `{ transactions(accountId: ${lit(id)}${args}) { totalCount page pageSize hasNextPage items { ${TX_FIELDS} } } }`,
        token,
      );

    beforeEach(async () => {
      accountId = await openAccount(ana.accessToken);
      otherAccountId = await openAccount(ana.accessToken);
      // Seeded straight into PostgreSQL to control timestamps (25 entries on one account, 5 on another).
      const seed = async (account: string, count: number, offset = 0): Promise<void> => {
        for (let i = 0; i < count; i++) {
          await db.query(
            `INSERT INTO transactions (account_id, type, amount, balance_after, description, created_at)
             VALUES ($1, $2, $3, 1000, $4, $5)`,
            [account, i % 2 === 0 ? 'CREDIT' : 'DEBIT', 100 + i, `entry ${i}`, at(i + offset)],
          );
        }
      };
      await seed(accountId, 25);
      await seed(otherAccountId, 5, 100);
    });

    it('returns the newest 20 by default, with the totals needed to paginate', async () => {
      const result = (await page('')).data?.transactions as Page;

      expect(result).toMatchObject({ totalCount: 25, page: 1, pageSize: 20, hasNextPage: true });
      expect(result.items).toHaveLength(20);
      expect(result.items[0]?.description).toBe('entry 24'); // newest first
      expect(result.items[19]?.description).toBe('entry 5');
    });

    it('walks every page without duplicates or gaps, in exactly the database order', async () => {
      const collected: string[] = [];
      const sizes: number[] = [];
      for (const p of [1, 2, 3]) {
        const result = (await page(`, pagination: { page: ${p}, pageSize: 10 }`)).data
          ?.transactions as Page;
        sizes.push(result.items.length);
        expect(result.hasNextPage).toBe(p < 3);
        collected.push(...result.items.map((entry) => entry.id));
      }

      const expected: { id: string }[] = await db.query(
        'SELECT id FROM transactions WHERE account_id = $1 ORDER BY created_at DESC, id DESC',
        [accountId],
      );
      expect(sizes).toEqual([10, 10, 5]);
      expect(new Set(collected).size).toBe(25);
      expect(collected).toEqual(expected.map((row) => row.id));
    });

    it('answers an empty page beyond the last one', async () => {
      const result = (await page(', pagination: { page: 4, pageSize: 10 }')).data
        ?.transactions as Page;

      expect(result).toMatchObject({ items: [], totalCount: 25, hasNextPage: false });
    });

    it('orders entries with the same timestamp by id, descending, so pages stay stable', async () => {
      await db.query('TRUNCATE TABLE transactions');
      for (let i = 0; i < 6; i++) {
        await db.query(
          `INSERT INTO transactions (account_id, type, amount, balance_after, created_at)
           VALUES ($1, 'CREDIT', 1, 1, $2)`,
          [accountId, at(0)],
        );
      }

      const first = (await page(', pagination: { page: 1, pageSize: 3 }')).data
        ?.transactions as Page;
      const second = (await page(', pagination: { page: 2, pageSize: 3 }')).data
        ?.transactions as Page;

      const ids = [...first.items, ...second.items].map((entry) => entry.id);
      expect(ids).toEqual([...ids].sort().reverse());
      expect(new Set(ids).size).toBe(6);
    });

    it.each([
      ['pageSize 1', 1],
      ['pageSize 100', 100],
    ])('accepts %s', async (_label, pageSize) => {
      const result = (await page(`, pagination: { pageSize: ${pageSize} }`)).data
        ?.transactions as Page;

      expect(result.pageSize).toBe(pageSize);
      expect(result.items).toHaveLength(Math.min(pageSize, 25));
    });

    it.each([
      ['pageSize 0', '{ pageSize: 0 }'],
      ['pageSize 101', '{ pageSize: 101 }'],
      ['a negative pageSize', '{ pageSize: -1 }'],
      ['page 0', '{ page: 0 }'],
      ['a negative page', '{ page: -3 }'],
    ])('rejects %s', async (_label, pagination) => {
      const response = await page(`, pagination: ${pagination}`);

      expect(response.data).toBeNull();
      expect(errorCode(response)).toBe('BAD_REQUEST');
    });

    it('filters by type and reports the filtered total', async () => {
      const credits = (await page(', filter: { type: CREDIT }, pagination: { pageSize: 100 }')).data
        ?.transactions as Page;
      const debits = (await page(', filter: { type: DEBIT }, pagination: { pageSize: 100 }')).data
        ?.transactions as Page;

      expect([credits.totalCount, debits.totalCount]).toEqual([13, 12]);
      expect(credits.items.every((entry) => entry.type === 'CREDIT')).toBe(true);
      expect(debits.items.every((entry) => entry.type === 'DEBIT')).toBe(true);
    });

    it('filters by date with INCLUSIVE bounds', async () => {
      // entries 5..9 are created at BASE+5h .. BASE+9h
      const range = (
        await page(
          `, filter: { from: ${lit(at(5))}, to: ${lit(at(9))} }, pagination: { pageSize: 100 }`,
        )
      ).data?.transactions as Page;

      expect(range.totalCount).toBe(5);
      expect(range.items.map((entry) => entry.description)).toEqual([
        'entry 9',
        'entry 8',
        'entry 7',
        'entry 6',
        'entry 5',
      ]);
    });

    it('supports only "from" or only "to"', async () => {
      const fromOnly = (await page(`, filter: { from: ${lit(at(20))} }`)).data
        ?.transactions as Page;
      const toOnly = (await page(`, filter: { to: ${lit(at(2))} }`)).data?.transactions as Page;

      expect(fromOnly.totalCount).toBe(5); // 20..24
      expect(toOnly.totalCount).toBe(3); // 0..2
    });

    it('combines type and date filters', async () => {
      const result = (
        await page(`, filter: { type: DEBIT, from: ${lit(at(4))}, to: ${lit(at(11))} }`)
      ).data?.transactions as Page;

      expect(result.items.map((entry) => entry.description)).toEqual([
        'entry 11',
        'entry 9',
        'entry 7',
        'entry 5',
      ]);
    });

    it('returns an empty page for a range without entries', async () => {
      const result = (await page(`, filter: { from: ${lit('2030-01-01T00:00:00Z')} }`)).data
        ?.transactions as Page;

      expect(result).toMatchObject({ items: [], totalCount: 0, hasNextPage: false });
    });

    it('rejects a range where "from" is after "to"', async () => {
      const response = await page(`, filter: { from: ${lit(at(9))}, to: ${lit(at(5))} }`);

      expect(response.data).toBeNull();
      expect(response.errors?.[0]).toMatchObject({ extensions: { code: 'INVALID_DATE_RANGE' } });
    });

    it('rejects an invalid date and an unknown type as client errors, never an internal one', async () => {
      const badDate = await page(`, filter: { from: ${lit('yesterday')} }`);
      const badType = await page(', filter: { type: TRANSFER }');

      // The date is refused by the input validation (BAD_REQUEST); the unknown enum value by GraphQL itself.
      expect([errorCode(badDate), errorCode(badType)]).toEqual([
        'BAD_REQUEST',
        'GRAPHQL_VALIDATION_FAILED',
      ]);
      expect(badDate.data).toBeNull();
      expect(JSON.stringify([badDate, badType])).not.toContain('INTERNAL_SERVER_ERROR');
    });

    it('never mixes in the entries of another account', async () => {
      const mine = (await page(', pagination: { pageSize: 100 }')).data?.transactions as Page;
      const other = (await page(', pagination: { pageSize: 100 }', otherAccountId)).data
        ?.transactions as Page;

      expect([mine.totalCount, other.totalCount]).toEqual([25, 5]);
      expect(mine.items.every((entry) => entry.accountId === accountId)).toBe(true);
      expect(other.items.every((entry) => entry.accountId === otherAccountId)).toBe(true);
    });

    it('serves amounts as exact decimal strings', async () => {
      const result = (await page(', pagination: { pageSize: 1 }')).data?.transactions as Page;

      expect(result.items[0]).toMatchObject({ amount: '1.24', balanceAfter: '10.00' }); // 124 cents, 1000 cents
      expect(typeof result.items[0]?.amount).toBe('string');
    });
  });

  describe('transactions query: date bounds are inclusive to the millisecond (created_at has microseconds)', () => {
    let accountId: string;

    const listIds = async (filter: string): Promise<string[]> => {
      const response = await graphql<{ transactions: Page }>(
        app,
        `{ transactions(accountId: ${lit(accountId)}, filter: ${filter}, pagination: { pageSize: 100 }) { items { id } } }`,
        ana.accessToken,
      );
      return (response.data?.transactions.items ?? []).map((item) => item.id);
    };
    /** Independent expectation, computed by PostgreSQL itself with plain SQL. */
    const sqlIds = async (condition: string, ...params: string[]): Promise<string[]> => {
      const rows: { id: string }[] = await db.query(
        `SELECT id FROM transactions WHERE account_id = $1 AND ${condition} ORDER BY created_at DESC, id DESC`,
        [accountId, ...params],
      );
      return rows.map((row) => row.id);
    };

    beforeEach(async () => {
      accountId = await openAccount(ana.accessToken);
    });

    describe('entries created through the API (real timestamps, microsecond precision)', () => {
      let entries: TxView[];

      beforeEach(async () => {
        entries = [];
        for (let i = 0; i < 8; i++) {
          entries.push(entryOf(await credit(ana.accessToken, accountId, '1.00')));
        }
      });

      it('has the precision the bug needs (guard: the stored timestamps really carry microseconds)', async () => {
        const rows: { sub_millisecond: boolean }[] = await db.query(
          `SELECT (extract(microseconds FROM created_at)::bigint % 1000) <> 0 AS sub_millisecond
             FROM transactions WHERE account_id = $1`,
          [accountId],
        );

        expect(rows.some((row) => row.sub_millisecond)).toBe(true);
        // ...while the API only ever reports whole milliseconds, e.g. 2026-03-01T12:00:00.123Z
        expect(entries.every((entry) => /\.\d{3}Z$/.test(entry.createdAt))).toBe(true);
      });

      it('includes every entry when its own returned createdAt is used as "to" (the reported case)', async () => {
        for (const entry of entries) {
          const ids = await listIds(`{ to: ${lit(entry.createdAt)} }`);

          expect(ids).toContain(entry.id);
          // Exactly what PostgreSQL says lies before the end of that millisecond: nothing missing, nothing extra.
          expect(ids).toEqual(
            await sqlIds(
              `created_at < $2::timestamptz + interval '1 millisecond'`,
              entry.createdAt,
            ),
          );
        }
      });

      it('still includes the entry when its createdAt is used as "from" (the other bound was always right)', async () => {
        for (const entry of entries) {
          const ids = await listIds(`{ from: ${lit(entry.createdAt)} }`);

          expect(ids).toContain(entry.id);
          expect(ids).toEqual(await sqlIds(`created_at >= $2::timestamptz`, entry.createdAt));
        }
      });

      it('from = to = createdAt returns that entry (and only entries from that same millisecond)', async () => {
        for (const entry of entries) {
          const ids = await listIds(
            `{ from: ${lit(entry.createdAt)}, to: ${lit(entry.createdAt)} }`,
          );

          expect(ids).toContain(entry.id);
          expect(ids).toEqual(
            await sqlIds(
              `created_at >= $2::timestamptz AND created_at < $2::timestamptz + interval '1 millisecond'`,
              entry.createdAt,
            ),
          );
        }
      });

      it('walking backwards with "to" = createdAt of the last seen entry never loses an entry at the boundary', async () => {
        interface Slim {
          id: string;
          createdAt: string;
        }
        const seen = new Set<string>();
        let to: string = entries[entries.length - 1]?.createdAt ?? ''; // start at the newest entry
        for (let step = 0; step < 20; step++) {
          const response: GraphqlResponse<{ transactions: { items: Slim[] } }> = await graphql<{
            transactions: { items: Slim[] };
          }>(
            app,
            `{ transactions(accountId: ${lit(accountId)}, filter: { to: ${lit(to)} }, pagination: { pageSize: 3 }) { items { id createdAt } } }`,
            ana.accessToken,
          );
          const items: Slim[] = response.data?.transactions.items ?? [];
          items.forEach((item) => seen.add(item.id));
          const oldest = items[items.length - 1];
          if (items.length < 3 || !oldest) {
            break; // reached the oldest entries
          }
          // "to" is inclusive: the boundary entry comes back once more, and nothing is skipped.
          to = oldest.createdAt;
        }

        expect(seen.size).toBe(entries.length);
      });
    });

    describe('entries with controlled microseconds around the boundary', () => {
      const seed = (label: string, createdAt: string) =>
        db.query(
          `INSERT INTO transactions (account_id, type, amount, balance_after, description, created_at)
           VALUES ($1, 'CREDIT', 100, 100, $2, $3)`,
          [accountId, label, createdAt],
        );
      const labels = async (filter: string): Promise<string[]> => {
        const response = await graphql<{ transactions: Page }>(
          app,
          `{ transactions(accountId: ${lit(accountId)}, filter: ${filter}, pagination: { pageSize: 100 }) { items { description } } }`,
          ana.accessToken,
        );
        return (response.data?.transactions.items ?? []).map((item) => item.description ?? '');
      };

      beforeEach(async () => {
        await seed('.122999', '2026-03-01T12:00:00.122999Z');
        await seed('.123000', '2026-03-01T12:00:00.123000Z');
        await seed('.123456', '2026-03-01T12:00:00.123456Z');
        await seed('.123999', '2026-03-01T12:00:00.123999Z');
        await seed('.124000', '2026-03-01T12:00:00.124000Z');
      });

      it('to = .123 includes everything up to .123999 and excludes .124000', async () => {
        expect(await labels(`{ to: ${lit('2026-03-01T12:00:00.123Z')} }`)).toEqual([
          '.123999',
          '.123456',
          '.123000',
          '.122999',
        ]);
      });

      it('to = .122 includes .122999 but not .123000', async () => {
        expect(await labels(`{ to: ${lit('2026-03-01T12:00:00.122Z')} }`)).toEqual(['.122999']);
      });

      it('to = .124 now includes the whole last millisecond too', async () => {
        expect(await labels(`{ to: ${lit('2026-03-01T12:00:00.124Z')} }`)).toHaveLength(5);
      });

      it('to = .121 includes nothing', async () => {
        expect(await labels(`{ to: ${lit('2026-03-01T12:00:00.121Z')} }`)).toEqual([]);
      });

      it('from stays inclusive from the START of its millisecond', async () => {
        expect(await labels(`{ from: ${lit('2026-03-01T12:00:00.123Z')} }`)).toEqual([
          '.124000',
          '.123999',
          '.123456',
          '.123000',
        ]);
      });

      it('from = to = .123 selects exactly the entries within that one millisecond', async () => {
        expect(
          await labels(
            `{ from: ${lit('2026-03-01T12:00:00.123Z')}, to: ${lit('2026-03-01T12:00:00.123Z')} }`,
          ),
        ).toEqual(['.123999', '.123456', '.123000']);
      });

      it('the filtered total counts the same entries as the page', async () => {
        const response = await graphql<{ transactions: Page }>(
          app,
          `{ transactions(accountId: ${lit(accountId)}, filter: { to: ${lit('2026-03-01T12:00:00.123Z')} }) { totalCount items { id } } }`,
          ana.accessToken,
        );

        expect(response.data?.transactions.totalCount).toBe(4);
        expect(response.data?.transactions.items).toHaveLength(4);
      });

      it('combines with the type filter', async () => {
        await db.query(
          `INSERT INTO transactions (account_id, type, amount, balance_after, description, created_at)
           VALUES ($1, 'DEBIT', 100, 0, 'debit .123777', '2026-03-01T12:00:00.123777Z')`,
          [accountId],
        );

        expect(await labels(`{ type: DEBIT, to: ${lit('2026-03-01T12:00:00.123Z')} }`)).toEqual([
          'debit .123777',
        ]);
      });

      it('accepts a "to" far in the future and returns everything, without overflow', async () => {
        expect(await labels(`{ to: ${lit('9999-12-31T23:59:59.999Z')} }`)).toHaveLength(5);
      });

      it('accepts a "to" in the distant past and returns nothing', async () => {
        expect(await labels(`{ to: ${lit('1970-01-01T00:00:00.000Z')} }`)).toEqual([]);
      });

      it('still rejects "from" later than "to" by even a single millisecond', async () => {
        const response = await graphql(
          app,
          `{ transactions(accountId: ${lit(accountId)}, filter: { from: ${lit('2026-03-01T12:00:00.124Z')}, to: ${lit('2026-03-01T12:00:00.123Z')} }) { totalCount } }`,
          ana.accessToken,
        );

        expect(errorCode(response)).toBe('INVALID_DATE_RANGE');
      });
    });
  });

  describe('balanceSummary', () => {
    it('reports the balance, the totals and the entry count, and balance = credits - debits', async () => {
      const accountId = await openAccount(ana.accessToken, 'USD');
      await credit(ana.accessToken, accountId, '100.00');
      await credit(ana.accessToken, accountId, '50.25');
      await debit(ana.accessToken, accountId, '30.10');
      await debit(ana.accessToken, accountId, '999.00'); // rejected: must not count

      const summary = (
        await graphql<{ balanceSummary: Summary }>(
          app,
          `{ balanceSummary(accountId: ${lit(accountId)}) { accountId currency balance totalCredits totalDebits transactionCount } }`,
          ana.accessToken,
        )
      ).data?.balanceSummary as Summary;

      expect(summary).toEqual({
        accountId,
        currency: 'USD',
        balance: '120.15',
        totalCredits: '150.25',
        totalDebits: '30.10',
        transactionCount: 3,
      });
      expect(centsOf(summary.balance)).toBe(
        centsOf(summary.totalCredits) - centsOf(summary.totalDebits),
      );
    });

    it('is all zeros for an account without entries', async () => {
      const accountId = await openAccount(ana.accessToken);

      const summary = (
        await graphql<{ balanceSummary: Summary }>(
          app,
          `{ balanceSummary(accountId: ${lit(accountId)}) { balance totalCredits totalDebits transactionCount } }`,
          ana.accessToken,
        )
      ).data?.balanceSummary;

      expect(summary).toEqual({
        balance: '0.00',
        totalCredits: '0.00',
        totalDebits: '0.00',
        transactionCount: 0,
      });
    });

    it('sums exactly in PostgreSQL even far beyond 2^53', async () => {
      const accountId = await openAccount(ana.accessToken);
      await credit(ana.accessToken, accountId, '46116860184273879.03');
      await credit(ana.accessToken, accountId, '46116860184273879.03');
      await debit(ana.accessToken, accountId, '0.01');

      const summary = (
        await graphql<{ balanceSummary: Summary }>(
          app,
          `{ balanceSummary(accountId: ${lit(accountId)}) { balance totalCredits totalDebits } }`,
          ana.accessToken,
        )
      ).data?.balanceSummary;

      expect(summary).toEqual({
        balance: '92233720368547758.05',
        totalCredits: '92233720368547758.06',
        totalDebits: '0.01',
      });
    });

    it('answers a malformed id with a client error and an unknown id with NOT_FOUND', async () => {
      const malformed = await graphql(
        app,
        '{ balanceSummary(accountId: "abc") { balance } }',
        ana.accessToken,
      );
      const unknown = await graphql(
        app,
        `{ balanceSummary(accountId: ${lit(MISSING_ID)}) { balance } }`,
        ana.accessToken,
      );

      expect([errorCode(malformed), errorCode(unknown)]).toEqual(['BAD_REQUEST', 'NOT_FOUND']);
    });
  });

  describe('money in the schema is always a String, never a Float', () => {
    it('Transaction, BalanceSummary and the input expose amounts as String!', async () => {
      const introspection = await graphql<
        Record<string, { fields?: Field[]; inputFields?: Field[] }>
      >(
        app,
        `
          {
            tx: __type(name: "Transaction") {
              fields {
                name
                type {
                  kind
                  ofType {
                    name
                  }
                }
              }
            }
            sum: __type(name: "BalanceSummary") {
              fields {
                name
                type {
                  kind
                  ofType {
                    name
                  }
                }
              }
            }
            input: __type(name: "RecordTransactionInput") {
              inputFields {
                name
                type {
                  kind
                  ofType {
                    name
                  }
                }
              }
            }
          }
        `,
        ana.accessToken,
      );
      const stringNonNull = { kind: 'NON_NULL', ofType: { name: 'String' } };
      const find = (list: Field[] | undefined, name: string) =>
        list?.find((f) => f.name === name)?.type;

      expect(find(introspection.data?.tx?.fields, 'amount')).toEqual(stringNonNull);
      expect(find(introspection.data?.tx?.fields, 'balanceAfter')).toEqual(stringNonNull);
      for (const name of ['balance', 'totalCredits', 'totalDebits']) {
        expect(find(introspection.data?.sum?.fields, name)).toEqual(stringNonNull);
      }
      expect(find(introspection.data?.input?.inputFields, 'amount')).toEqual(stringNonNull);
    });
  });

  describe('database integrity (PostgreSQL itself, independent of the application)', () => {
    let accountId: string;
    let otherAccountId: string;

    interface Row {
      accountId?: string;
      type?: string;
      amount?: string;
      balanceAfter?: string;
      description?: string | null;
      key?: string | null;
    }
    const insertRaw = (row: Row) =>
      db.query(
        `INSERT INTO transactions (account_id, type, amount, balance_after, description, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          row.accountId ?? accountId,
          row.type ?? 'CREDIT',
          row.amount ?? '100',
          row.balanceAfter ?? '100',
          row.description ?? null,
          row.key ?? null,
        ],
      );
    const checkViolation = (constraint: string) => ({ driverError: { code: '23514', constraint } });

    beforeEach(async () => {
      accountId = await openAccount(ana.accessToken);
      otherAccountId = await openAccount(ana.accessToken);
    });

    it.each([
      ['zero', '0'],
      ['negative', '-1'],
    ])('refuses a %s amount (CK_transactions_amount_positive)', async (_label, amount) => {
      await expect(insertRaw({ amount })).rejects.toMatchObject(
        checkViolation('CK_transactions_amount_positive'),
      );
    });

    it('accepts the smallest positive amount, one cent', async () => {
      await insertRaw({ amount: '1' });

      expect(await countEntries()).toBe(1);
    });

    it('refuses a negative resulting balance (CK_transactions_balance_after_non_negative)', async () => {
      await expect(insertRaw({ balanceAfter: '-1' })).rejects.toMatchObject(
        checkViolation('CK_transactions_balance_after_non_negative'),
      );
      await insertRaw({ balanceAfter: '0' }); // zero is fine
    });

    it.each([
      ['an empty string', ''],
      ['spaces', '   '],
      ['whitespace characters', '\t\n'],
    ])(
      'refuses a blank description: %s (CK_transactions_description_not_blank)',
      async (_label, description) => {
        await expect(insertRaw({ description })).rejects.toMatchObject(
          checkViolation('CK_transactions_description_not_blank'),
        );
      },
    );

    it('accepts a null or a real description, and refuses one over 140 characters', async () => {
      await insertRaw({ description: null });
      await insertRaw({ description: 'x'.repeat(140) });

      await expect(insertRaw({ description: 'x'.repeat(141) })).rejects.toMatchObject({
        driverError: { code: '22001' },
      });
    });

    it.each([
      ['7 characters', 'abcdefg'],
      ['65 characters', 'a'.repeat(65)],
    ])(
      'refuses an idempotency key of %s (CK_transactions_idempotency_key_length)',
      async (_label, key) => {
        await expect(insertRaw({ key })).rejects.toMatchObject(
          key.length > 64
            ? { driverError: { code: '22001' } }
            : checkViolation('CK_transactions_idempotency_key_length'),
        );
      },
    );

    it('accepts idempotency keys of 8 and 64 characters', async () => {
      await insertRaw({ key: 'abcdefgh' });
      await insertRaw({ key: 'a'.repeat(64) });

      expect(await countEntries()).toBe(2);
    });

    it('refuses the same key twice on one account (UQ_transactions_account_idempotency_key)', async () => {
      await insertRaw({ key: 'same-key-001' });

      await expect(insertRaw({ key: 'same-key-001' })).rejects.toMatchObject({
        driverError: { code: '23505', constraint: 'UQ_transactions_account_idempotency_key' },
      });
    });

    it('allows the same key on different accounts, and any number of entries without a key', async () => {
      await insertRaw({ key: 'same-key-001' });
      await insertRaw({ key: 'same-key-001', accountId: otherAccountId });
      await insertRaw({ key: null });
      await insertRaw({ key: null });

      expect(await countEntries()).toBe(4);
    });

    it('refuses an unknown transaction type and an unknown account', async () => {
      await expect(insertRaw({ type: 'TRANSFER' })).rejects.toMatchObject({
        driverError: { code: '22P02' },
      });
      await expect(insertRaw({ accountId: MISSING_ID })).rejects.toMatchObject({
        driverError: { code: '23503' },
      });
    });

    it('refuses to delete an account that has history (ON DELETE RESTRICT)', async () => {
      await insertRaw({});

      await expect(
        db.query('DELETE FROM accounts WHERE id = $1', [accountId]),
      ).rejects.toMatchObject({
        driverError: { code: '23503' },
      });
    });

    describe('append-only: no one can edit or delete an entry, not even with direct SQL', () => {
      let entryId: string;

      beforeEach(async () => {
        await insertRaw({
          amount: '500',
          balanceAfter: '500',
          description: 'original',
          key: 'append-only-1',
        });
        const rows: { id: string }[] = await db.query('SELECT id FROM transactions LIMIT 1');
        entryId = rows[0]?.id ?? '';
      });

      it.each([
        ['amount', `amount = 1`],
        ['balance_after', `balance_after = 1`],
        ['type', `type = 'DEBIT'`],
        ['description', `description = 'tampered'`],
        ['idempotency_key', `idempotency_key = 'tampered-key-1'`],
        ['created_at', `created_at = now() - interval '1 year'`],
        ['account_id', `account_id = '${MISSING_ID}'`],
      ])('refuses UPDATE of %s', async (_column, assignment) => {
        await expect(
          db.query(`UPDATE transactions SET ${assignment} WHERE id = $1`, [entryId]),
        ).rejects.toMatchObject({
          message: expect.stringContaining('append-only') as string,
          driverError: { code: '23001' }, // restrict_violation, raised by the trigger
        });
      });

      it('refuses DELETE of one entry and of all entries', async () => {
        await expect(
          db.query('DELETE FROM transactions WHERE id = $1', [entryId]),
        ).rejects.toMatchObject({
          driverError: { code: '23001' },
        });
        await expect(db.query('DELETE FROM transactions')).rejects.toMatchObject({
          driverError: { code: '23001' },
        });
      });

      it('leaves the entry exactly as it was written', async () => {
        await db
          .query(`UPDATE transactions SET amount = 1 WHERE id = $1`, [entryId])
          .catch(() => undefined);
        await db.query(`DELETE FROM transactions WHERE id = $1`, [entryId]).catch(() => undefined);

        const rows: { amount: string; description: string }[] = await db.query(
          'SELECT amount::text AS amount, description FROM transactions WHERE id = $1',
          [entryId],
        );
        expect(rows).toEqual([{ amount: '500', description: 'original' }]);
      });

      it('the application has no way to do it either: the API exposes no edit or delete operation', async () => {
        const schema = await graphql<{
          __schema: { mutationType: { fields: { name: string }[] } };
        }>(app, '{ __schema { mutationType { fields { name } } } }', ana.accessToken);

        const mutations = schema.data?.__schema.mutationType.fields
          .map((field) => field.name)
          .sort();
        expect(mutations).toEqual(['createAccount', 'recordTransaction']);
      });
    });

    it('has the index (account_id, created_at DESC, id DESC) for the listing', async () => {
      const rows: { indexdef: string }[] = await db.query(
        `SELECT indexdef FROM pg_indexes WHERE tablename = 'transactions' AND indexname = 'IDX_transactions_account_created_id'`,
      );

      expect(rows).toHaveLength(1);
      expect(rows[0]?.indexdef).toContain('(account_id, created_at DESC, id DESC)');
    });
  });
});

interface Field {
  name: string;
  type: { kind: string; ofType: { name: string } };
}
