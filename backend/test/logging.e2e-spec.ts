import './helpers/logging-env'; // must stay first: LOG_LEVEL=info before AppModule loads
import { INestApplication } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { LOG_STREAM } from '../src/logging/logging.module';
import { createApp, flushCache, httpServer, resetDatabase } from './helpers/create-app';
import { graphql, type Session, signUp } from './helpers/graphql';

type LogLine = Record<string, unknown> & {
  req?: Record<string, unknown>;
  res?: Record<string, unknown>;
};

const PASSWORD = 'correct-horse-battery';

/** Structured JSON logging: what is written, and above all what must NEVER be written. */
describe('Structured logging (pino, JSON, redaction)', () => {
  let app: INestApplication;
  let session: Session;
  const raw: string[] = [];
  const stream = {
    write: (line: string): void => {
      raw.push(line);
    },
  };

  const lines = (): LogLine[] => raw.map((line) => JSON.parse(line) as LogLine);
  const requestLogs = (): LogLine[] => lines().filter((line) => line.req !== undefined);

  beforeAll(async () => {
    app = await createApp((builder) => {
      builder.overrideProvider(LOG_STREAM).useValue(stream);
    });
    await resetDatabase(app);
    session = await signUp(app, 'ana@example.com', 'Ana PÃ©rez');
  });

  beforeEach(() => {
    raw.length = 0;
  });

  afterAll(async () => {
    await app.get(DataSource).query('TRUNCATE TABLE "users" CASCADE');
    await flushCache(app);
    await app.close();
  });

  it('writes every line as valid JSON, one per request, with method, path, status, timing and request id', async () => {
    await graphql(app, '{ accounts { id } }', session.accessToken);

    const [entry, ...others] = requestLogs();
    expect(others).toHaveLength(0);
    expect(raw.every((line) => line.endsWith('\n'))).toBe(true);
    expect(entry).toMatchObject({
      level: 30,
      req: { method: 'POST', url: '/graphql' },
      res: { statusCode: 200 },
      userId: session.user.id,
    });
    expect(typeof entry?.responseTime).toBe('number');
    expect(entry?.req?.id).toEqual(expect.any(String));
  });

  it('never logs credentials: not the password, not the token, not the Authorization header', async () => {
    await request(httpServer(app))
      .post('/auth/login')
      .send({ email: 'ana@example.com', password: PASSWORD })
      .expect(200);
    await request(httpServer(app))
      .post('/auth/login')
      .send({ email: 'ana@example.com', password: 'wrong-password-123' })
      .expect(401);
    await graphql(app, '{ accounts { id } }', session.accessToken);

    const everything = raw.join('');
    expect(everything).not.toContain(PASSWORD);
    expect(everything).not.toContain('wrong-password-123');
    expect(everything).not.toContain(session.accessToken);
    expect(everything.toLowerCase()).not.toContain('bearer');
    expect(everything.toLowerCase()).not.toContain('"authorization"');
    expect(everything).not.toContain('passwordHash');
  });

  it('never logs the query text, variables or amounts of a GraphQL operation', async () => {
    await graphql(
      app,
      'mutation { createAccount(input: { name: "SecretSavingsName", type: SAVINGS }) { id } }',
      session.accessToken,
    );

    const everything = raw.join('');
    expect(everything).not.toContain('SecretSavingsName');
    expect(everything).not.toContain('createAccount');
  });

  it('drops the query string from the logged URL (a token in a URL must not reach the logs)', async () => {
    await request(httpServer(app)).get('/missing?access_token=SUPERSECRETVALUE&x=1');

    const everything = raw.join('');
    expect(everything).not.toContain('SUPERSECRETVALUE');
    expect(requestLogs()[0]?.req?.url).toBe('/missing');
  });

  it('echoes a harmless X-Request-Id and uses it in the log, so a caller can quote it', async () => {
    const response = await request(httpServer(app))
      .post('/graphql')
      .set('X-Request-Id', 'client-trace-12345')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ query: '{ accounts { id } }' });

    expect(response.headers['x-request-id']).toBe('client-trace-12345');
    expect(requestLogs()[0]?.req?.id).toBe('client-trace-12345');
  });

  it('replaces a dangerous X-Request-Id (log injection) with a generated one', async () => {
    const response = await request(httpServer(app))
      .post('/graphql')
      .set('X-Request-Id', 'x"},"level":60,"msg":"forged')
      .set('Authorization', `Bearer ${session.accessToken}`)
      .send({ query: '{ accounts { id } }' });

    const id = response.headers['x-request-id'];
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(raw.join('')).not.toContain('forged');
    expect(requestLogs()[0]?.req?.id).toBe(id);
  });

  it('logs an unauthenticated request as a rejection (warn, UNAUTHENTICATED) without a user id, not as a server error', async () => {
    await request(httpServer(app)).post('/graphql').send({ query: '{ accounts { id } }' });

    const rejection = lines().find((line) => line.msg === 'GraphQL operation rejected');
    expect(rejection).toMatchObject({ level: 40, code: 'UNAUTHENTICATED' });
    expect(rejection?.userId).toBeUndefined();
    expect(lines().some((line) => line.level === 50)).toBe(false);
  });

  it('logs a failed GraphQL operation (HTTP 200) with its public code, operation and user, but no arguments', async () => {
    await graphql(
      app,
      'query FindIt { account(id: "00000000-0000-4000-8000-000000000000") { id } }',
      session.accessToken,
    );

    const failure = lines().find((line) => line.msg === 'GraphQL operation rejected');
    expect(failure).toMatchObject({
      level: 40,
      operation: 'FindIt',
      code: 'NOT_FOUND',
      userId: session.user.id,
    });
    expect(raw.join('')).not.toContain('00000000-0000-4000-8000-000000000000');
  });

  it('does not log health checks (probes would drown real traffic)', async () => {
    await request(httpServer(app)).get('/health');

    expect(requestLogs()).toHaveLength(0);
  });

  it('redacts sensitive fields in any other log line that carries them', async () => {
    const logger = await app.resolve(PinoLogger);
    logger.info(
      { user: { password: 'p4ssw0rd-LEAK', passwordHash: 'hash-LEAK', accessToken: 'jwt-LEAK' } },
      'probe',
    );

    const everything = raw.join('');
    expect(everything).toContain('[REDACTED]');
    expect(everything).not.toContain('LEAK');
  });
});
