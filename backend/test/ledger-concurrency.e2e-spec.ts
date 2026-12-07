import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createApp, flushCache, resetDatabase } from './helpers/create-app';
import { graphql, type Session, signUp } from './helpers/graphql';
import {
  centsOf,
  dbBalance,
  dbEntries,
  entryOf,
  errorCode,
  lit,
  record,
  type RecordResponse,
  replayChain,
} from './helpers/ledger';

/**
 * REAL concurrency against PostgreSQL: dozens of HTTP requests are in flight at the same moment,
 * each one running its own database transaction on a pooled connection. Nothing is mocked: the
 * only thing that keeps the balance correct is the `SELECT ... FOR UPDATE` row lock.
 */
describe('Ledger concurrency (real PostgreSQL, requests truly in parallel)', () => {
  let app: INestApplication;
  let db: DataSource;
  let ana: Session;
  let bruno: Session;

  const openAccount = async (token: string): Promise<string> => {
    const response = await graphql<{ createAccount: { id: string } }>(
      app,
      'mutation { createAccount(input: { name: "Race", type: CHECKING }) { id } }',
      token,
    );
    const id = response.data?.createAccount.id;
    if (!id) {
      throw new Error(`createAccount failed: ${JSON.stringify(response.errors)}`);
    }
    return id;
  };

  const fundedAccount = async (amount: string, token = ana.accessToken): Promise<string> => {
    const accountId = await openAccount(token);
    entryOf(await record(app, token, { accountId, type: 'CREDIT', amount }));
    return accountId;
  };

  const parallel = (count: number, make: (index: number) => Promise<RecordResponse>) =>
    Promise.all(Array.from({ length: count }, (_unused, index) => make(index)));
  const succeeded = (results: RecordResponse[]) => results.filter((r) => r.data?.recordTransaction);
  const failed = (results: RecordResponse[]) => results.filter((r) => !r.data);

  /** The ledger's own arithmetic must hold: chain of balance_after, no negatives, account row agrees. */
  const expectConsistent = async (accountId: string): Promise<void> => {
    const entries = await dbEntries(db, accountId);
    const { finalCents, problems } = replayChain(entries);
    expect(problems).toEqual([]);
    expect(await dbBalance(db, accountId)).toBe(finalCents.toString());
    const credits = entries
      .filter((e) => e.type === 'CREDIT')
      .reduce((sum, e) => sum + BigInt(e.amount), 0n);
    const debits = entries
      .filter((e) => e.type === 'DEBIT')
      .reduce((sum, e) => sum + BigInt(e.amount), 0n);
    expect(credits - debits).toBe(finalCents);
  };

  beforeAll(async () => {
    app = await createApp();
    db = app.get(DataSource);
    await resetDatabase(app);
    ana = await signUp(app, 'ana@example.com', 'Ana Pérez');
    bruno = await signUp(app, 'bruno@example.com', 'Bruno Díaz');
  });

  beforeEach(async () => {
    await db.query('TRUNCATE TABLE accounts CASCADE');
    await flushCache(app); // raw SQL bypasses the cache invalidation: start every test cold
  });

  afterAll(async () => {
    await app.close();
  });

  describe('CRITICAL: opening balance 100.00, 20 simultaneous debits of 10.00', () => {
    it('completes exactly 10, rejects exactly 10 with INSUFFICIENT_FUNDS, and ends at 0.00 with a perfect ledger', async () => {
      const accountId = await fundedAccount('100.00');

      const results = await parallel(20, () =>
        record(app, ana.accessToken, { accountId, type: 'DEBIT', amount: '10.00' }),
      );

      // 1) Exactly 10 completed and exactly 10 were rejected for lack of funds.
      expect(succeeded(results)).toHaveLength(10);
      expect(failed(results)).toHaveLength(10);
      for (const rejection of failed(results)) {
        expect(rejection.errors?.[0]).toMatchObject({
          message: 'Insufficient funds',
          extensions: { code: 'INSUFFICIENT_FUNDS' },
        });
      }

      // 2) Final balance 0.00, exactly 10 NEW entries (plus the funding credit).
      expect(await dbBalance(db, accountId)).toBe('0');
      const entries = await dbEntries(db, accountId);
      expect(entries).toHaveLength(11);
      expect(entries.filter((e) => e.type === 'DEBIT')).toHaveLength(10);

      // 3) Every balance_after is right: the debits took the balance 90.00, 80.00 ... 0.00 in turn,
      //    each value exactly once, and the history order (created_at, id) is the order they applied.
      const debitBalances = entries.filter((e) => e.type === 'DEBIT').map((e) => e.balance_after);
      expect(debitBalances).toEqual([
        '9000',
        '8000',
        '7000',
        '6000',
        '5000',
        '4000',
        '3000',
        '2000',
        '1000',
        '0',
      ]);
      expect(new Set(debitBalances).size).toBe(10);
      expect(entries.map((e) => e.balance_after)).toEqual([
        '10000',
        '9000',
        '8000',
        '7000',
        '6000',
        '5000',
        '4000',
        '3000',
        '2000',
        '1000',
        '0',
      ]);

      // 4) The responses agree with the database, one by one.
      const reported = succeeded(results)
        .map((r) => r.data?.recordTransaction.balanceAfter ?? '')
        .sort((a, b) => Number(centsOf(b) - centsOf(a)));
      expect(reported).toEqual([
        '90.00',
        '80.00',
        '70.00',
        '60.00',
        '50.00',
        '40.00',
        '30.00',
        '20.00',
        '10.00',
        '0.00',
      ]);

      // 5) Ledger and account agree, and the timestamps never go backwards.
      await expectConsistent(accountId);
      const times = entries.map((e) => e.created_at.getTime());
      expect(times).toEqual([...times].sort((a, b) => a - b));

      // 6) The summary read through the API says the same.
      const summary = await graphql<{ balanceSummary: Record<string, unknown> }>(
        app,
        `{ balanceSummary(accountId: ${lit(accountId)}) { balance totalCredits totalDebits transactionCount } }`,
        ana.accessToken,
      );
      expect(summary.data?.balanceSummary).toEqual({
        balance: '0.00',
        totalCredits: '100.00',
        totalDebits: '100.00',
        transactionCount: 11,
      });
    });

    it('holds in every one of 12 independent rounds (flakiness check, a fresh account each time)', async () => {
      for (let round = 1; round <= 12; round++) {
        const accountId = await fundedAccount('100.00');

        const results = await parallel(20, () =>
          record(app, ana.accessToken, { accountId, type: 'DEBIT', amount: '10.00' }),
        );

        expect({ round, ok: succeeded(results).length, rejected: failed(results).length }).toEqual({
          round,
          ok: 10,
          rejected: 10,
        });
        expect(failed(results).every((r) => errorCode(r) === 'INSUFFICIENT_FUNDS')).toBe(true);
        expect(await dbBalance(db, accountId)).toBe('0');
        expect(await dbEntries(db, accountId)).toHaveLength(11);
        await expectConsistent(accountId);
      }
    });

    it('holds under heavier contention: 60 simultaneous debits on the same 100.00', async () => {
      const accountId = await fundedAccount('100.00');

      const results = await parallel(60, () =>
        record(app, ana.accessToken, { accountId, type: 'DEBIT', amount: '10.00' }),
      );

      expect(succeeded(results)).toHaveLength(10);
      expect(failed(results)).toHaveLength(50);
      expect(failed(results).every((r) => errorCode(r) === 'INSUFFICIENT_FUNDS')).toBe(true);
      expect(await dbBalance(db, accountId)).toBe('0');
      await expectConsistent(accountId);
    });

    it('leaves nothing from the 10 rejected requests behind', async () => {
      const accountId = await fundedAccount('100.00');

      await parallel(20, () =>
        record(app, ana.accessToken, { accountId, type: 'DEBIT', amount: '10.00' }),
      );

      const rows: { count: string }[] = await db.query(
        'SELECT count(*) FROM transactions WHERE account_id = $1',
        [accountId],
      );
      expect(rows[0]?.count).toBe('11');
    });
  });

  describe('other races on a single account', () => {
    it('10 simultaneous debits of the ENTIRE balance: exactly one wins', async () => {
      const accountId = await fundedAccount('100.00');

      const results = await parallel(10, () =>
        record(app, ana.accessToken, { accountId, type: 'DEBIT', amount: '100.00' }),
      );

      expect(succeeded(results)).toHaveLength(1);
      expect(failed(results)).toHaveLength(9);
      expect(entryOf(succeeded(results)[0]).balanceAfter).toBe('0.00');
      await expectConsistent(accountId);
    });

    it('debits of different sizes never overdraw: the accepted total never exceeds the funds', async () => {
      const accountId = await fundedAccount('100.00');
      const sizes = [
        '33.33',
        '33.33',
        '33.33',
        '33.33',
        '20.00',
        '20.00',
        '7.77',
        '7.77',
        '0.01',
        '50.00',
        '25.50',
        '99.99',
      ];

      const results = await parallel(sizes.length, (i) =>
        record(app, ana.accessToken, { accountId, type: 'DEBIT', amount: sizes[i] ?? '1.00' }),
      );

      const acceptedCents = succeeded(results).reduce(
        (sum, r) => sum + centsOf(r.data?.recordTransaction.amount ?? '0'),
        0n,
      );
      expect(acceptedCents).toBeLessThanOrEqual(10000n);
      expect(BigInt(await dbBalance(db, accountId))).toBe(10000n - acceptedCents);
      expect(failed(results).every((r) => errorCode(r) === 'INSUFFICIENT_FUNDS')).toBe(true);
      await expectConsistent(accountId);
    });

    it('mixed credits and debits in parallel: no lost update, no negative balance, exact chain', async () => {
      const accountId = await fundedAccount('50.00');

      const results = await parallel(40, (i) =>
        i % 2 === 0
          ? record(app, ana.accessToken, { accountId, type: 'CREDIT', amount: '7.00' })
          : record(app, ana.accessToken, { accountId, type: 'DEBIT', amount: '9.00' }),
      );

      const credits = succeeded(results).filter(
        (r) => r.data?.recordTransaction.type === 'CREDIT',
      ).length;
      const debits = succeeded(results).filter(
        (r) => r.data?.recordTransaction.type === 'DEBIT',
      ).length;
      expect(credits).toBe(20); // credits can never be refused here
      expect(failed(results).every((r) => errorCode(r) === 'INSUFFICIENT_FUNDS')).toBe(true);
      // The final balance is exactly what the accepted operations add up to: no update was lost.
      expect(BigInt(await dbBalance(db, accountId))).toBe(
        5000n + BigInt(credits) * 700n - BigInt(debits) * 900n,
      );
      await expectConsistent(accountId);
    });

    it('reads running at the same time as the writes always see a consistent snapshot', async () => {
      const accountId = await fundedAccount('100.00');
      const reads: Promise<
        | { balance: string; totalCredits: string; totalDebits: string; transactionCount: number }
        | undefined
      >[] = [];
      const writes: Promise<RecordResponse>[] = [];

      for (let i = 0; i < 20; i++) {
        writes.push(record(app, ana.accessToken, { accountId, type: 'DEBIT', amount: '10.00' }));
        reads.push(
          graphql<{
            balanceSummary: {
              balance: string;
              totalCredits: string;
              totalDebits: string;
              transactionCount: number;
            };
          }>(
            app,
            `{ balanceSummary(accountId: ${lit(accountId)}) { balance totalCredits totalDebits transactionCount } }`,
            ana.accessToken,
          ).then((r) => r.data?.balanceSummary),
        );
      }
      const snapshots = await Promise.all(reads);
      await Promise.all(writes);

      for (const snapshot of snapshots) {
        expect(snapshot).toBeDefined();
        // Balance and totals come from one statement: they ALWAYS satisfy balance = credits - debits.
        expect(centsOf(snapshot?.balance ?? '')).toBe(
          centsOf(snapshot?.totalCredits ?? '') - centsOf(snapshot?.totalDebits ?? ''),
        );
        expect(centsOf(snapshot?.balance ?? '')).toBeGreaterThanOrEqual(0n);
      }
      await expectConsistent(accountId);
    });
  });

  describe('races across accounts', () => {
    it('two accounts hammered at once do not interfere: exactly 10 debits each', async () => {
      const first = await fundedAccount('100.00');
      const second = await fundedAccount('100.00', bruno.accessToken);

      const results = await Promise.all([
        parallel(20, () =>
          record(app, ana.accessToken, { accountId: first, type: 'DEBIT', amount: '10.00' }),
        ),
        parallel(20, () =>
          record(app, bruno.accessToken, { accountId: second, type: 'DEBIT', amount: '10.00' }),
        ),
      ]);

      for (const batch of results) {
        expect(succeeded(batch)).toHaveLength(10);
        expect(failed(batch)).toHaveLength(10);
      }
      await expectConsistent(first);
      await expectConsistent(second);
    });

    it("parallel attempts on someone else's account are all NOT_FOUND and touch nothing", async () => {
      const accountId = await fundedAccount('100.00');

      const results = await parallel(15, () =>
        record(app, bruno.accessToken, { accountId, type: 'DEBIT', amount: '10.00' }),
      );

      expect(results.every((r) => errorCode(r) === 'NOT_FOUND')).toBe(true);
      expect(await dbBalance(db, accountId)).toBe('10000');
      expect(await dbEntries(db, accountId)).toHaveLength(1);
    });
  });

  describe('idempotency under concurrency', () => {
    const KEY = 'parallel-key-0001';

    it('10 simultaneous retries of one request: ONE entry, every caller gets that same entry', async () => {
      const accountId = await fundedAccount('100.00');

      const results = await parallel(10, () =>
        record(app, ana.accessToken, {
          accountId,
          type: 'DEBIT',
          amount: '30.00',
          description: 'Rent',
          idempotencyKey: KEY,
        }),
      );

      expect(failed(results)).toHaveLength(0);
      const ids = new Set(succeeded(results).map((r) => r.data?.recordTransaction.id));
      expect(ids.size).toBe(1);
      expect(await dbEntries(db, accountId)).toHaveLength(2); // funding + exactly one debit
      expect(await dbBalance(db, accountId)).toBe('7000'); // debited ONCE, not ten times
      await expectConsistent(accountId);
    });

    it('simultaneous requests with the same key but DIFFERENT content: one content wins, the rest conflict', async () => {
      const accountId = await fundedAccount('100.00');

      const results = await parallel(10, (i) =>
        record(app, ana.accessToken, {
          accountId,
          type: 'DEBIT',
          amount: i % 2 === 0 ? '10.00' : '20.00',
          idempotencyKey: KEY,
        }),
      );

      const winners = succeeded(results);
      const conflicts = failed(results);
      expect(new Set(winners.map((r) => r.data?.recordTransaction.id)).size).toBe(1); // one stored entry
      const winningAmount = winners[0]?.data?.recordTransaction.amount;
      // Callers whose content matches the winner got the entry; the others got a conflict.
      expect(winners).toHaveLength(5);
      expect(conflicts).toHaveLength(5);
      expect(conflicts.every((r) => errorCode(r) === 'IDEMPOTENCY_CONFLICT')).toBe(true);
      expect(await dbEntries(db, accountId)).toHaveLength(2);
      expect(await dbBalance(db, accountId)).toBe(winningAmount === '10.00' ? '9000' : '8000');
      await expectConsistent(accountId);
    });

    it('many DIFFERENT keys in parallel are all independent operations', async () => {
      const accountId = await fundedAccount('100.00');

      const results = await parallel(10, (i) =>
        record(app, ana.accessToken, {
          accountId,
          type: 'DEBIT',
          amount: '10.00',
          idempotencyKey: `distinct-key-${String(i).padStart(3, '0')}`,
        }),
      );

      expect(succeeded(results)).toHaveLength(10);
      expect(await dbBalance(db, accountId)).toBe('0');
      await expectConsistent(accountId);
    });

    it('a keyed retry storm racing with plain debits keeps the ledger exact', async () => {
      const accountId = await fundedAccount('100.00');

      const results = await parallel(30, (i) =>
        i % 3 === 0
          ? record(app, ana.accessToken, {
              accountId,
              type: 'DEBIT',
              amount: '10.00',
              idempotencyKey: KEY,
            })
          : record(app, ana.accessToken, { accountId, type: 'DEBIT', amount: '10.00' }),
      );

      // The 10 keyed requests are ONE debit; with 20 plain debits that is 21 attempts at 10.00
      // against 100.00: ten fit, and the keyed requests either all succeeded or all replayed it.
      const keyedIds = new Set(
        results
          .filter((_r, i) => i % 3 === 0)
          .map((r) => r.data?.recordTransaction.id)
          .filter(Boolean),
      );
      expect(keyedIds.size).toBeLessThanOrEqual(1);
      expect(
        succeeded(results)
          .map((r) => r.data?.recordTransaction.id)
          .filter((id) => !keyedIds.has(id)),
      ).toHaveLength(10 - keyedIds.size);
      expect(await dbBalance(db, accountId)).toBe('0');
      await expectConsistent(accountId);
    });
  });
});
