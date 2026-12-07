import './helpers/lock-timeout-env'; // must stay first: sets LEDGER_LOCK_TIMEOUT_MS=300 before AppModule loads
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createApp, flushCache, resetDatabase } from './helpers/create-app';
import { graphql, type Session, signUp } from './helpers/graphql';
import { dbBalance, dbEntries, entryOf, errorCode, lit, record } from './helpers/ledger';

/**
 * A stuck transaction must not leave every other request for the same account waiting forever.
 * The test plays the stuck transaction itself: it takes the account's row lock from a separate
 * connection and keeps it, exactly what a hung operation would do.
 */
describe('Ledger lock timeout (LEDGER_LOCK_TIMEOUT_MS=300, real PostgreSQL)', () => {
  let app: INestApplication;
  let db: DataSource;
  let ana: Session;
  const held: { release: () => Promise<void> }[] = [];

  const openAccount = async (): Promise<string> => {
    const response = await graphql<{ createAccount: { id: string } }>(
      app,
      'mutation { createAccount(input: { name: "Locked", type: CHECKING }) { id } }',
      ana.accessToken,
    );
    const id = response.data?.createAccount.id;
    if (!id) {
      throw new Error(`createAccount failed: ${JSON.stringify(response.errors)}`);
    }
    return id;
  };

  /** Locks the account row (SELECT ... FOR UPDATE) from a separate connection and holds it. */
  const holdLock = async (accountId: string): Promise<{ release: () => Promise<void> }> => {
    const runner = db.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    await runner.query('SELECT id FROM accounts WHERE id = $1 FOR UPDATE', [accountId]);
    let released = false;
    const handle = {
      release: async (): Promise<void> => {
        if (released) {
          return;
        }
        released = true;
        await runner.rollbackTransaction();
        await runner.release();
      },
    };
    held.push(handle);
    return handle;
  };

  const timed = async <T>(work: Promise<T>): Promise<{ result: T; ms: number }> => {
    const started = Date.now();
    const result = await work;
    return { result, ms: Date.now() - started };
  };

  beforeAll(async () => {
    app = await createApp();
    db = app.get(DataSource);
    await resetDatabase(app);
    ana = await signUp(app, 'ana@example.com', 'Ana Pérez');
  });

  beforeEach(async () => {
    await db.query('TRUNCATE TABLE accounts CASCADE');
    await flushCache(app);
  });

  afterEach(async () => {
    await Promise.all(held.splice(0).map((lock) => lock.release())); // never leave a lock behind
  });

  afterAll(async () => {
    await app.close();
  });

  it('an operation waiting for a held account fails with LEDGER_BUSY after about 300 ms, writing nothing', async () => {
    const accountId = await openAccount();
    entryOf(await record(app, ana.accessToken, { accountId, type: 'CREDIT', amount: '100.00' }));
    await holdLock(accountId);

    const { result, ms } = await timed(
      record(app, ana.accessToken, { accountId, type: 'DEBIT', amount: '10.00' }),
    );

    expect(result.data).toBeNull();
    expect(result.errors?.[0]).toMatchObject({
      message: 'The account is busy with another operation; please retry shortly',
      extensions: { code: 'LEDGER_BUSY' },
    });
    expect(ms).toBeGreaterThanOrEqual(250);
    expect(ms).toBeLessThan(3000); // bounded: it did not wait indefinitely
    expect(await dbEntries(db, accountId)).toHaveLength(1); // only the funding credit
    expect(await dbBalance(db, accountId)).toBe('10000');
  });

  it('an operation that gets the lock within the timeout simply waits and succeeds', async () => {
    const accountId = await openAccount();
    entryOf(await record(app, ana.accessToken, { accountId, type: 'CREDIT', amount: '100.00' }));
    const lock = await holdLock(accountId);

    const waiting = record(app, ana.accessToken, { accountId, type: 'DEBIT', amount: '10.00' });
    await new Promise((resolve) => setTimeout(resolve, 100)); // well below the 300 ms limit
    await lock.release();

    expect(entryOf(await waiting).balanceAfter).toBe('90.00');
  });

  it('retrying after LEDGER_BUSY with the same idempotency key applies the operation exactly once', async () => {
    const accountId = await openAccount();
    entryOf(await record(app, ana.accessToken, { accountId, type: 'CREDIT', amount: '100.00' }));
    const lock = await holdLock(accountId);
    const request = {
      accountId,
      type: 'DEBIT' as const,
      amount: '10.00',
      idempotencyKey: 'busy-retry-0001',
    };

    const busy = await record(app, ana.accessToken, request);
    await lock.release();
    const retry = entryOf(await record(app, ana.accessToken, request));
    const again = entryOf(await record(app, ana.accessToken, request));

    expect(errorCode(busy)).toBe('LEDGER_BUSY');
    expect(again.id).toBe(retry.id);
    expect(await dbEntries(db, accountId)).toHaveLength(2); // funding + ONE debit
    expect(await dbBalance(db, accountId)).toBe('9000');
  });

  it('only the locked account is affected: other accounts of the same user keep working at full speed', async () => {
    const locked = await openAccount();
    const free = await openAccount();
    entryOf(
      await record(app, ana.accessToken, { accountId: free, type: 'CREDIT', amount: '5.00' }),
    );
    await holdLock(locked);

    const { result, ms } = await timed(
      record(app, ana.accessToken, { accountId: free, type: 'CREDIT', amount: '1.00' }),
    );

    expect(entryOf(result).balanceAfter).toBe('6.00');
    expect(ms).toBeLessThan(250);
  });

  it('reads are not blocked by the lock: summary, list and detail answer immediately', async () => {
    const accountId = await openAccount();
    entryOf(await record(app, ana.accessToken, { accountId, type: 'CREDIT', amount: '100.00' }));
    await flushCache(app); // force PostgreSQL reads, not cache hits
    await holdLock(accountId);

    const { ms } = await timed(
      Promise.all([
        graphql(
          app,
          `{ balanceSummary(accountId: ${lit(accountId)}) { balance } }`,
          ana.accessToken,
        ),
        graphql(app, '{ accounts { id balance } }', ana.accessToken),
        graphql(app, `{ account(id: ${lit(accountId)}) { balance } }`, ana.accessToken),
        graphql(
          app,
          `{ transactions(accountId: ${lit(accountId)}) { totalCount } }`,
          ana.accessToken,
        ),
      ]),
    );

    expect(ms).toBeLessThan(250); // a plain SELECT never waits for FOR UPDATE
  });

  it('many waiters all time out cleanly and release their connections: the service recovers at once', async () => {
    const accountId = await openAccount();
    const other = await openAccount();
    entryOf(await record(app, ana.accessToken, { accountId, type: 'CREDIT', amount: '100.00' }));
    const lock = await holdLock(accountId);

    const { result: waiters, ms } = await timed(
      Promise.all(
        Array.from({ length: 15 }, () =>
          record(app, ana.accessToken, { accountId, type: 'DEBIT', amount: '1.00' }),
        ),
      ),
    );

    expect(waiters.every((response) => errorCode(response) === 'LEDGER_BUSY')).toBe(true);
    expect(ms).toBeLessThan(4000); // all 15 together, not 15 x the timeout one after another
    // Their connections went back to the pool: new work is served immediately.
    expect(
      entryOf(
        await record(app, ana.accessToken, { accountId: other, type: 'CREDIT', amount: '1.00' }),
      ).balanceAfter,
    ).toBe('1.00');
    await lock.release();
    expect(
      entryOf(await record(app, ana.accessToken, { accountId, type: 'DEBIT', amount: '1.00' }))
        .balanceAfter,
    ).toBe('99.00');
    expect(await dbEntries(db, accountId)).toHaveLength(2); // funding + the one debit after release
  });

  it('lock_timeout is local to each transaction: it never leaks to the next user of a pooled connection', async () => {
    const accountId = await openAccount();
    entryOf(await record(app, ana.accessToken, { accountId, type: 'CREDIT', amount: '1.00' }));
    await holdLock(accountId).then(async (lock) => {
      await record(app, ana.accessToken, { accountId, type: 'DEBIT', amount: '1.00' }); // LEDGER_BUSY
      await lock.release();
    });

    const settings = await Promise.all(
      Array.from({ length: 10 }, () => db.query('SHOW lock_timeout')),
    );

    for (const rows of settings as { lock_timeout: string }[][]) {
      expect(rows[0]?.lock_timeout).toBe('0'); // the server default: no timeout for anything else
    }
  });

  it('the timeout and the unit of work do not weaken atomicity or the balance', async () => {
    const accountId = await openAccount();
    entryOf(await record(app, ana.accessToken, { accountId, type: 'CREDIT', amount: '100.00' }));
    const lock = await holdLock(accountId);

    const busy = await Promise.all(
      Array.from({ length: 5 }, () =>
        record(app, ana.accessToken, { accountId, type: 'DEBIT', amount: '10.00' }),
      ),
    );
    await lock.release();
    const afterwards = await Promise.all(
      Array.from({ length: 12 }, () =>
        record(app, ana.accessToken, { accountId, type: 'DEBIT', amount: '10.00' }),
      ),
    );

    expect(busy.every((response) => errorCode(response) === 'LEDGER_BUSY')).toBe(true);
    expect(afterwards.filter((response) => response.data?.recordTransaction)).toHaveLength(10);
    expect(
      afterwards.filter((response) => errorCode(response) === 'INSUFFICIENT_FUNDS'),
    ).toHaveLength(2);
    expect(await dbBalance(db, accountId)).toBe('0');
  });
});
