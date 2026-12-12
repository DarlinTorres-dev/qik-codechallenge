import './helpers/trust-proxy-env'; // must stay first: sets TRUST_PROXY=1 before AppModule loads
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, httpServer } from './helpers/create-app';

const credentials = { email: 'nadie@example.com', password: 'correct-horse-battery' };

/**
 * Per-IP limit on /auth behind ONE trusted proxy (TRUST_PROXY=1), as on a PaaS: the socket peer is
 * the proxy, and the proxy appends the real client address to the END of X-Forwarded-For.
 * The limit is lowered to 3 per window so it can be hit quickly (as in the auth spec).
 */
describe('Per-IP rate limiting behind a trusted proxy (TRUST_PROXY=1)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp((builder) =>
      builder.overrideProvider('THROTTLER:MODULE_OPTIONS').useValue([{ limit: 3, ttl: 60_000 }]),
    );
  });

  afterAll(async () => {
    await app.close();
  });

  const loginFrom = (forwardedFor: string) =>
    request(httpServer(app))
      .post('/auth/login')
      .set('X-Forwarded-For', forwardedFor)
      .send(credentials)
      .then((response) => response.status);

  const attempts = async (header: (n: number) => string, count: number): Promise<number[]> => {
    const statuses: number[] = [];
    for (let n = 0; n < count; n++) {
      statuses.push(await loginFrom(header(n)));
    }
    return statuses;
  };

  it('counts each client IP separately instead of sharing one limit among all clients', async () => {
    // Client A exhausts its own budget of 3...
    expect(await attempts(() => '203.0.113.10', 5)).toEqual([401, 401, 401, 429, 429]);

    // ...and client B, reaching the same app through the same proxy, still has a fresh one.
    expect(await attempts(() => '203.0.113.11', 4)).toEqual([401, 401, 401, 429]);
  });

  it('cannot be dodged by forging entries to the LEFT of the one the proxy appended', async () => {
    // The attacker rotates a fake leftmost address on every request; the proxy still appends the
    // attacker's real address (198.51.100.7) at the end, and only that one counts.
    const statuses = await attempts((n) => `10.0.0.${n + 1}, 198.51.100.7`, 5);

    expect(statuses).toEqual([401, 401, 401, 429, 429]);
  });
});
