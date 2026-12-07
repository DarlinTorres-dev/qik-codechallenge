import './helpers/production-env'; // must stay first: it sets NODE_ENV=production before AppModule loads
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { GetCurrentUserUseCase } from '../src/modules/users/application/get-current-user.use-case';
import { createApp, httpServer } from './helpers/create-app';
import { forgeToken, nowInSeconds } from './helpers/tokens';

interface GraphqlBody {
  data: unknown;
  errors?: { message: string; extensions?: Record<string, unknown> }[];
}

/** A validly signed token for a user id (signed with the random production secret). */
const tokenFor = (sub: string): string =>
  forgeToken({ payload: { sub, iat: nowInSeconds(), exp: nowInSeconds() + 600 } });

const ME = '{ me { id } }';

describe('Application booted with NODE_ENV=production', () => {
  describe('GraphQL hardening', () => {
    let app: INestApplication;

    beforeAll(async () => {
      app = await createApp();
    });

    afterAll(async () => {
      await app.close();
    });

    const gql = (query: string, token?: string) => {
      const call = request(httpServer(app)).post('/graphql').send({ query });
      return token === undefined ? call : call.set('Authorization', `Bearer ${token}`);
    };

    it('disables introspection', async () => {
      const response = await gql('{ __schema { queryType { name } } }');

      expect(response.status).toBe(400);
      const body = response.body as GraphqlBody;
      expect(body.errors?.[0]?.extensions).toMatchObject({
        validationErrorCode: 'INTROSPECTION_DISABLED',
      });
    });

    it('answers UNAUTHENTICATED without stack trace or original error', async () => {
      const body = (await gql(ME).expect(200)).body as GraphqlBody;

      expect(body.errors?.[0]?.extensions).toEqual({ code: 'UNAUTHENTICATED' });
      expect(JSON.stringify(body)).not.toMatch(/stacktrace|originalError|\.js:\d+/);
    });

    it('keeps a controlled domain error readable, with its public code', async () => {
      // Valid token, but the user does not exist: the use case raises a domain error.
      const body = (await gql(ME, tokenFor(randomUUID())).expect(200)).body as GraphqlBody;

      expect(body.errors?.[0]).toMatchObject({
        message: 'User not found',
        extensions: { code: 'NOT_FOUND' },
      });
    });
  });

  describe('unexpected internal failures', () => {
    let app: INestApplication;
    const leakyMessage =
      'relation "users" does not exist; constraint "UQ_users_email" key (email)=(x@y.z)';

    beforeAll(async () => {
      app = await createApp((builder) =>
        builder.overrideProvider(GetCurrentUserUseCase).useValue({
          execute: () => Promise.reject(new Error(leakyMessage)),
        }),
      );
    });

    afterAll(async () => {
      await app.close();
    });

    it('masks the error in GraphQL: generic message, no SQL, no stack trace', async () => {
      const body = (
        await request(httpServer(app))
          .post('/graphql')
          .set('Authorization', `Bearer ${tokenFor(randomUUID())}`)
          .send({ query: ME })
          .expect(200)
      ).body as GraphqlBody;

      expect(body.errors?.[0]).toMatchObject({
        message: 'Internal server error',
        extensions: { code: 'INTERNAL_SERVER_ERROR' },
      });
      expect(Object.keys(body.errors?.[0]?.extensions ?? {})).toEqual(['code']);
      expect(JSON.stringify(body)).not.toMatch(/relation|constraint|UQ_users_email|stack/i);
    });

    it('masks the error in REST as well', async () => {
      const response = await request(httpServer(app))
        .get('/auth/me')
        .set('Authorization', `Bearer ${tokenFor(randomUUID())}`)
        .expect(500);

      expect(response.body).toEqual({ statusCode: 500, message: 'Internal server error' });
    });
  });

  describe('auth rate limiting with the production configuration', () => {
    it('allows 10 attempts per window and rejects the 11th with 429', async () => {
      const app = await createApp();

      const statuses: number[] = [];
      for (let attempt = 0; attempt < 11; attempt++) {
        const response = await request(httpServer(app))
          .post('/auth/login')
          .send({ email: 'nobody@example.com', password: 'wrong-password' });
        statuses.push(response.status);
      }

      expect(statuses).toEqual([...Array<number>(10).fill(401), 429]);
      await app.close();
    });
  });
});
