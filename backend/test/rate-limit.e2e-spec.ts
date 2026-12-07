import './helpers/rate-limit-env'; // must stay first: 5 mutations per user per 3 s before AppModule loads
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createApp, flushCache, httpServer, resetDatabase } from './helpers/create-app';
import { graphql, type Session, signUp } from './helpers/graphql';
import { dbBalance, entryOf, errorCode, record } from './helpers/ledger';

/** Per-user, configurable rate limit on mutations (limit 5, window 3 s in this suite). */
describe('Per-user rate limit (USER_RATE_LIMIT=5, USER_RATE_TTL_SECONDS=3, real Redis)', () => {
  let app: INestApplication;
  let db: DataSource;
  let ana: Session;
  let beto: Session;

  const openAccount = async (session: Session): Promise<string> => {
    const response = await graphql<{ createAccount: { id: string } }>(
      app,
      'mutation { createAccount(input: { name: "Limited", type: CHECKING }) { id } }',
      session.accessToken,
    );
    const id = response.data?.createAccount.id;
    if (!id) {
      throw new Error(`createAccount failed: ${JSON.stringify(response.errors)}`);
    }
    return id;
  };

  const credit = (session: Session, accountId: string) =>
    record(app, session.accessToken, { accountId, type: 'CREDIT', amount: '1.00' });

  beforeAll(async () => {
    app = await createApp();
    db = app.get(DataSource);
    await resetDatabase(app);
    ana = await signUp(app, 'ana@example.com', 'Ana Pérez');
    beto = await signUp(app, 'beto@example.com', 'Beto Gómez');
  });

  beforeEach(async () => {
    await db.query('TRUNCATE TABLE accounts CASCADE');
    await flushCache(app); // also resets the rate-limit counters (they live in Redis)
  });

  afterAll(async () => {
    await app.close();
  });

  it('allows exactly the configured number of mutations, then rejects with RATE_LIMITED and writes nothing', async () => {
    const accountId = await openAccount(ana); // hit 1 of 5 (createAccount counts on its own scope)
    const results = [];
    for (let i = 0; i < 7; i++) {
      results.push(await credit(ana, accountId));
    }

    // recordTransaction has its own budget of 5: the first five pass, the rest are rejected.
    expect(results.slice(0, 5).every((response) => response.data?.recordTransaction)).toBe(true);
    for (const response of results.slice(5)) {
      expect(response.data).toBeNull();
      expect(errorCode(response)).toBe('RATE_LIMITED');
    }
    expect(await dbBalance(db, accountId)).toBe('500'); // exactly five credits of 1.00
  });

  it('is per user: one user exhausting the budget does not affect another', async () => {
    const anaAccount = await openAccount(ana);
    const betoAccount = await openAccount(beto);
    for (let i = 0; i < 5; i++) {
      entryOf(await credit(ana, anaAccount));
    }

    expect(errorCode(await credit(ana, anaAccount))).toBe('RATE_LIMITED');
    expect(entryOf(await credit(beto, betoAccount)).balanceAfter).toBe('1.00');
  });

  it('counts each mutation separately: exhausting recordTransaction leaves createAccount available', async () => {
    const accountId = await openAccount(ana);
    for (let i = 0; i < 5; i++) {
      entryOf(await credit(ana, accountId));
    }

    expect(errorCode(await credit(ana, accountId))).toBe('RATE_LIMITED');
    expect(await openAccount(ana)).toEqual(expect.any(String)); // a different scope, still has budget
  });

  it('does not limit reads', async () => {
    const accountId = await openAccount(ana);

    const responses = await Promise.all(
      Array.from({ length: 25 }, () =>
        graphql(app, '{ accounts { id balance } }', ana.accessToken),
      ),
    );

    expect(responses.every((response) => response.errors === undefined)).toBe(true);
    expect(accountId).toEqual(expect.any(String));
  });

  it('a concurrent burst cannot exceed the limit (the counter is atomic)', async () => {
    const accountId = await openAccount(ana);

    const responses = await Promise.all(Array.from({ length: 20 }, () => credit(ana, accountId)));

    expect(responses.filter((response) => response.data?.recordTransaction)).toHaveLength(5);
    expect(responses.filter((response) => errorCode(response) === 'RATE_LIMITED')).toHaveLength(15);
    expect(await dbBalance(db, accountId)).toBe('500');
  });

  it('the budget returns when the window ends', async () => {
    const accountId = await openAccount(ana);
    for (let i = 0; i < 5; i++) {
      entryOf(await credit(ana, accountId));
    }
    expect(errorCode(await credit(ana, accountId))).toBe('RATE_LIMITED');

    await new Promise((resolve) => setTimeout(resolve, 3200));

    expect(entryOf(await credit(ana, accountId)).balanceAfter).toBe('6.00');
  });

  it('reports the limit state in headers, and Retry-After when blocked', async () => {
    const accountId = await openAccount(ana);
    const send = () =>
      request(httpServer(app))
        .post('/graphql')
        .set('Authorization', `Bearer ${ana.accessToken}`)
        .send({
          query: `mutation { recordTransaction(input: { accountId: "${accountId}", type: CREDIT, amount: "1.00" }) { id } }`,
        });

    const first = await send();
    for (let i = 0; i < 4; i++) {
      await send();
    }
    const blocked = await send();

    expect(first.headers['x-ratelimit-limit']).toBe('5');
    expect(first.headers['x-ratelimit-remaining']).toBe('4');
    expect(blocked.headers['x-ratelimit-remaining']).toBe('0');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(3);
  });

  it('a rejected mutation does not weaken the balance rules: authorization still comes first', async () => {
    const anaAccount = await openAccount(ana);

    // Beto cannot touch Ana's account, and (without a valid token) cannot spend anyone's budget.
    const foreign = await credit(beto, anaAccount);
    const anonymous = await graphql(
      app,
      `mutation { recordTransaction(input: { accountId: "${anaAccount}", type: CREDIT, amount: "1.00" }) { id } }`,
    );

    expect(errorCode(foreign)).toBe('NOT_FOUND');
    expect(errorCode(anonymous)).toBe('UNAUTHENTICATED');
    expect(await dbBalance(db, anaAccount)).toBe('0');
  });
});
