import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, httpServer } from './helpers/create-app';

const credentials = { email: 'nadie@example.com', password: 'correct-horse-battery' };

/**
 * Default setup (TRUST_PROXY=0, as in local development): no proxy is trusted, so X-Forwarded-For
 * is ignored and the per-IP limit on /auth uses the socket address. A client therefore cannot
 * get a fresh budget by sending a different X-Forwarded-For on every request.
 */
describe('Per-IP rate limiting without a trusted proxy (TRUST_PROXY=0, the default)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp((builder) =>
      builder.overrideProvider('THROTTLER:MODULE_OPTIONS').useValue([{ limit: 3, ttl: 60_000 }]),
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('ignores X-Forwarded-For: rotating it does not reset the limit', async () => {
    const statuses: number[] = [];
    for (let n = 0; n < 5; n++) {
      const response = await request(httpServer(app))
        .post('/auth/login')
        .set('X-Forwarded-For', `203.0.113.${n + 1}`) // a "different client" on every request
        .send(credentials);
      statuses.push(response.status);
    }

    expect(statuses).toEqual([401, 401, 401, 429, 429]);
  });
});
