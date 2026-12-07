import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createApp, httpServer, resetDatabase } from './helpers/create-app';
import { forgeToken, nowInSeconds } from './helpers/tokens';

interface Session {
  accessToken: string;
  user: { id: string; email: string; fullName: string };
}

interface GraphqlBody {
  data: { me?: Record<string, unknown>; __type?: { fields: { name: string }[] } } | null;
  errors?: { message: string; extensions: { code: string } }[];
}

describe('Authorization: global JWT guard on REST and GraphQL', () => {
  let app: INestApplication;
  let ana: Session;
  let bruno: Session;

  const signUp = async (email: string, fullName: string): Promise<Session> =>
    (
      await request(httpServer(app))
        .post('/auth/register')
        .send({ email, password: 'correct-horse-battery', fullName })
        .expect(201)
    ).body as Session;

  const restMe = (token?: string) => {
    const call = request(httpServer(app)).get('/auth/me');
    return token === undefined ? call : call.set('Authorization', `Bearer ${token}`);
  };

  const gql = (query: string, token?: string) => {
    const call = request(httpServer(app)).post('/graphql').send({ query });
    return token === undefined ? call : call.set('Authorization', `Bearer ${token}`);
  };
  const ME = '{ me { id email fullName } }';

  beforeAll(async () => {
    app = await createApp();
  });

  beforeEach(async () => {
    await resetDatabase(app);
    ana = await signUp('ana@example.com', 'Ana Pérez');
    bruno = await signUp('bruno@example.com', 'Bruno Díaz');
  });

  afterAll(async () => {
    await app.close();
  });

  /** Tokens the guard must refuse, each one exercising a different attack or failure mode. */
  // Built lazily (thunks): `ana` only exists once beforeEach has run, not when tests are defined.
  const valid = () => ({ sub: ana.user.id, iat: nowInSeconds(), exp: nowInSeconds() + 3600 });
  const invalidTokens: [string, () => string][] = [
    ['garbage', () => 'not-a-jwt'],
    [
      'signed with a foreign secret',
      () => forgeToken({ secret: 'x'.repeat(40), payload: valid() }),
    ],
    ['expired', () => forgeToken({ payload: { ...valid(), exp: nowInSeconds() - 10 } })],
    ['alg none (unsigned)', () => forgeToken({ alg: 'none', payload: valid() })],
    [
      'HS512 even with the right secret (algorithm pinned)',
      () => forgeToken({ alg: 'HS512', payload: valid() }),
    ],
    [
      'without a sub claim',
      () => forgeToken({ payload: { iat: nowInSeconds(), exp: nowInSeconds() + 3600 } }),
    ],
    ['with a non-string sub', () => forgeToken({ payload: { ...valid(), sub: { $ne: null } } })],
    [
      'with a non-UUID sub (never reaches the database)',
      () => forgeToken({ payload: { ...valid(), sub: 'not-a-uuid' } }),
    ],
  ];

  describe('REST: GET /auth/me', () => {
    it('rejects a request without a token (401)', async () => {
      await restMe().expect(401);
    });

    it('rejects a non-Bearer scheme (401)', async () => {
      await request(httpServer(app))
        .get('/auth/me')
        .set('Authorization', 'Basic YW5hOnB3')
        .expect(401);
    });

    it.each(invalidTokens)('rejects a token that is %s (401)', async (_label, buildToken) => {
      await restMe(buildToken()).expect(401);
    });

    it('returns the authenticated user for a valid token', async () => {
      const response = await restMe(ana.accessToken).expect(200);

      expect(response.body).toMatchObject({ id: ana.user.id, email: 'ana@example.com' });
      expect(Object.keys(response.body as object).sort()).toEqual([
        'createdAt',
        'email',
        'fullName',
        'id',
      ]);
    });

    it('ignores any user id sent by the client: identity comes only from the token', async () => {
      const response = await request(httpServer(app))
        .get('/auth/me')
        .query({ userId: bruno.user.id, id: bruno.user.id })
        .set('Authorization', `Bearer ${ana.accessToken}`)
        .set('x-user-id', bruno.user.id)
        .expect(200);

      expect(response.body).toMatchObject({ id: ana.user.id });
    });

    it('answers 404 when the token is valid but the user no longer exists', async () => {
      await app.get(DataSource).query('DELETE FROM users WHERE id = $1', [ana.user.id]);

      const response = await restMe(ana.accessToken).expect(404);

      expect(response.body).toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  describe('GraphQL: me', () => {
    it('rejects an unauthenticated query with an UNAUTHENTICATED error and no data', async () => {
      const body = (await gql(ME).expect(200)).body as GraphqlBody;

      expect(body.data).toBeNull();
      expect(body.errors?.[0]?.extensions.code).toBe('UNAUTHENTICATED');
    });

    it.each(invalidTokens)('rejects a token that is %s', async (_label, buildToken) => {
      const body = (await gql(ME, buildToken()).expect(200)).body as GraphqlBody;

      expect(body.data).toBeNull();
      expect(body.errors?.[0]?.extensions.code).toBe('UNAUTHENTICATED');
    });

    it('returns each caller their own user, never someone else’s', async () => {
      const asAna = (await gql(ME, ana.accessToken).expect(200)).body as GraphqlBody;
      const asBruno = (await gql(ME, bruno.accessToken).expect(200)).body as GraphqlBody;

      expect(asAna.data?.me).toEqual({
        id: ana.user.id,
        email: 'ana@example.com',
        fullName: 'Ana Pérez',
      });
      expect(asBruno.data?.me).toEqual({
        id: bruno.user.id,
        email: 'bruno@example.com',
        fullName: 'Bruno Díaz',
      });
    });

    it('does not expose any credential field in the schema', async () => {
      const introspection = (
        await gql('{ __type(name: "User") { fields { name } } }', ana.accessToken).expect(200)
      ).body as GraphqlBody;
      const fieldNames = introspection.data?.__type?.fields.map((field) => field.name).sort();
      expect(fieldNames).toEqual(['createdAt', 'email', 'fullName', 'id']);

      const probe = (await gql('{ me { passwordHash } }', ana.accessToken)).body as GraphqlBody;
      expect(probe.data).toBeUndefined();
      expect(probe.errors?.[0]?.message).toMatch(/Cannot query field "passwordHash"/);
    });

    it('returns a NOT_FOUND domain error when the token is valid but the user was deleted', async () => {
      await app.get(DataSource).query('DELETE FROM users WHERE id = $1', [ana.user.id]);

      const body = (await gql(ME, ana.accessToken).expect(200)).body as GraphqlBody;

      expect(body.errors?.[0]?.extensions.code).toBe('NOT_FOUND');
    });
  });

  describe('public operations', () => {
    it('keeps /health, register, login and GraphQL ping reachable without a token', async () => {
      await request(httpServer(app)).get('/health').expect(200);
      await request(httpServer(app))
        .post('/auth/login')
        .send({ email: 'ana@example.com', password: 'correct-horse-battery' })
        .expect(200);
      const ping = (await gql('{ ping }').expect(200)).body as { data: { ping: string } };
      expect(ping.data.ping).toBe('pong');
    });
  });
});
