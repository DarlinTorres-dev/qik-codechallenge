import './helpers/pool-env'; // must stay first: DB_POOL_MAX=2, DB_POOL_CONNECTION_TIMEOUT_MS=500 before AppModule loads
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createApp, flushCache, resetDatabase } from './helpers/create-app';
import { graphql, type Session, signUp } from './helpers/graphql';
import { dbBalance, entryOf, errorCode, lit, record } from './helpers/ledger';

/**
 * The connection pool is bounded, and waiting for a connection is bounded too: an exhausted pool
 * makes requests fail fast instead of piling up forever. The pool here has only 2 connections.
 */
describe('PostgreSQL connection pool (max 2 connections, 500 ms to obtain one)', () => {
  let app: INestApplication;
  let db: DataSource;
  let ana: Session;
  const runners: ReturnType<DataSource['createQueryRunner']>[] = [];

  const takeConnection = async (): Promise<void> => {
    const runner = db.createQueryRunner();
    await runner.connect(); // checks one connection out of the pool and keeps it
    runners.push(runner);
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
    await Promise.all(runners.splice(0).map((runner) => runner.release()));
  });

  afterAll(async () => {
    await app.close();
  });

  const openAccount = async (): Promise<string> => {
    const response = await graphql<{ createAccount: { id: string } }>(
      app,
      'mutation { createAccount(input: { name: "Pool", type: CHECKING }) { id } }',
      ana.accessToken,
    );
    const id = response.data?.createAccount.id;
    if (!id) {
      throw new Error(`createAccount failed: ${JSON.stringify(response.errors)}`);
    }
    return id;
  };

  it('never opens more connections than DB_POOL_MAX, however many requests arrive at once', async () => {
    const accountId = await openAccount();
    await flushCache(app);

    await Promise.all(
      Array.from({ length: 30 }, () =>
        graphql(app, `{ account(id: ${lit(accountId)}) { balance } }`, ana.accessToken),
      ),
    );

    const rows: { count: string }[] = await db.query(
      `SELECT count(*) FROM pg_stat_activity WHERE application_name = 'qik-ledger-api' AND datname = current_database()`,
    );
    expect(Number(rows[0]?.count)).toBeLessThanOrEqual(2);
    expect(Number(rows[0]?.count)).toBeGreaterThan(0);
  });

  it('every connection is named, so lock waits and leaks can be traced in pg_stat_activity', async () => {
    const rows: { application_name: string }[] = await db.query(
      `SELECT DISTINCT application_name FROM pg_stat_activity WHERE pid = pg_backend_pid()`,
    );

    expect(rows[0]?.application_name).toBe('qik-ledger-api');
  });

  it('with the pool exhausted, a request fails after about 500 ms instead of hanging', async () => {
    const accountId = await openAccount();
    await takeConnection();
    await takeConnection(); // both connections are now busy

    const started = Date.now();
    const response = await graphql(
      app,
      `{ account(id: ${lit(accountId)}) { balance } }`,
      ana.accessToken,
    );
    const elapsed = Date.now() - started;

    expect(response.data).toBeNull();
    expect(errorCode(response)).toBe('INTERNAL_SERVER_ERROR'); // no connection: an unexpected failure
    expect(elapsed).toBeGreaterThanOrEqual(400);
    expect(elapsed).toBeLessThan(3000);
  });

  it('recovers the moment connections are returned to the pool', async () => {
    const accountId = await openAccount();
    await takeConnection();
    await takeConnection();
    await graphql(app, `{ account(id: ${lit(accountId)}) { balance } }`, ana.accessToken); // fails (exhausted)
    await Promise.all(runners.splice(0).map((runner) => runner.release()));

    const response = await graphql<{ account: { balance: string } }>(
      app,
      `{ account(id: ${lit(accountId)}) { balance } }`,
      ana.accessToken,
    );

    expect(response.data?.account.balance).toBe('0.00');
  });

  it('an operation that cannot get a connection writes NOTHING and leaves the account intact', async () => {
    const accountId = await openAccount();
    entryOf(await record(app, ana.accessToken, { accountId, type: 'CREDIT', amount: '100.00' }));
    await takeConnection();
    await takeConnection();

    const response = await record(app, ana.accessToken, {
      accountId,
      type: 'DEBIT',
      amount: '10.00',
    });
    await Promise.all(runners.splice(0).map((runner) => runner.release()));

    expect(response.data).toBeNull();
    expect(await dbBalance(db, accountId)).toBe('10000');
    const rows: { count: string }[] = await db.query(
      'SELECT count(*) FROM transactions WHERE account_id = $1',
      [accountId],
    );
    expect(rows[0]?.count).toBe('1');
  });

  it('under heavy contention on ONE account with a 2-connection pool the ledger stays exact', async () => {
    const accountId = await openAccount();
    entryOf(await record(app, ana.accessToken, { accountId, type: 'CREDIT', amount: '100.00' }));

    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        record(app, ana.accessToken, { accountId, type: 'DEBIT', amount: '10.00' }),
      ),
    );

    // Some requests may fail to get a connection in time (that is the point of a bounded pool),
    // but money is never wrong: successes are exactly what the balance reflects, never an overdraft.
    const succeeded = results.filter((response) => response.data?.recordTransaction).length;
    const failures = results.filter((response) => !response.data);
    expect(succeeded).toBeLessThanOrEqual(10);
    expect(await dbBalance(db, accountId)).toBe(String(10000 - succeeded * 1000));
    expect(
      failures.every((response) =>
        ['INSUFFICIENT_FUNDS', 'INTERNAL_SERVER_ERROR', 'LEDGER_BUSY'].includes(
          errorCode(response) ?? '',
        ),
      ),
    ).toBe(true);
  });
});
