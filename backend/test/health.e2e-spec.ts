import { INestApplication } from '@nestjs/common';
import { TypeOrmHealthIndicator } from '@nestjs/terminus';
import Redis from 'ioredis';
import request from 'supertest';
import { REDIS_CLIENT } from '../src/cache/redis.constants';
import { createApp, httpServer } from './helpers/create-app';

describe('GET /health (real PostgreSQL + Redis)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('is public and returns 200 with database and redis up', async () => {
    const response = await request(httpServer(app)).get('/health').expect(200);

    expect(response.body).toMatchObject({
      status: 'ok',
      info: { database: { status: 'up' }, redis: { status: 'up' } },
      error: {},
    });
  });

  it('serves the public GraphQL ping without a token', async () => {
    const response = await request(httpServer(app))
      .post('/graphql')
      .send({ query: '{ ping }' })
      .expect(200);

    expect(response.body).toEqual({ data: { ping: 'pong' } });
  });
});

describe('GET /health when a dependency is down', () => {
  it('returns 503 and flags redis when Redis is unreachable', async () => {
    // Port 1 is never listening: a real connection failure, without stopping any container.
    const unreachableRedis = new Redis({
      host: '127.0.0.1',
      port: 1,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    });
    unreachableRedis.on('error', () => undefined);
    const app = await createApp((builder) =>
      builder.overrideProvider(REDIS_CLIENT).useValue(unreachableRedis),
    );

    const response = await request(httpServer(app)).get('/health').expect(503);

    expect(response.body).toMatchObject({
      status: 'error',
      info: { database: { status: 'up' } },
      error: { redis: { status: 'down' } },
    });
    await app.close();
  });

  it('returns 503 and flags the database when PostgreSQL does not answer', async () => {
    const app = await createApp((builder) =>
      builder.overrideProvider(TypeOrmHealthIndicator).useValue({
        pingCheck: (key: string) =>
          Promise.resolve({ [key]: { status: 'down', message: 'connection refused' } }),
      }),
    );

    const response = await request(httpServer(app)).get('/health').expect(503);

    expect(response.body).toMatchObject({
      status: 'error',
      info: { redis: { status: 'up' } },
      error: { database: { status: 'down' } },
    });
    await app.close();
  });
});
