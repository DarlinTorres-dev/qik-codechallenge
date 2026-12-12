import './helpers/proxy-diagnostics-env'; // must stay first: switches the diagnostics on before AppModule loads
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, httpServer } from './helpers/create-app';
import { DIAGNOSTICS_TEST_TOKEN } from './helpers/proxy-diagnostics-env';

const PATH = '/__diag/proxy';

interface Label {
  label: string;
  position: number;
}
interface Report {
  express: { trustProxySetting: number; ip: string | null; ips: string[]; protocol: string };
  forwardedFor: { entryCount: number };
  chain: Label[];
  expected: { provided: boolean; matchesPositions?: number[] };
  untrustedClientHeaders: Record<string, { present: boolean; trusted: boolean }>;
}

/**
 * The temporary proxy diagnostics, enabled, behind TRUST_PROXY=2. The per-IP limit on /auth is lowered to 3 so
 * the "does not touch the rate limiter" test can reach it quickly.
 */
describe('Temporary proxy diagnostics (enabled, TRUST_PROXY=2)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp((builder) =>
      builder.overrideProvider('THROTTLER:MODULE_OPTIONS').useValue([{ limit: 3, ttl: 60_000 }]),
    );
  });

  afterAll(async () => {
    await app.close();
  });

  const diag = (
    headers: Record<string, string> = {},
    token: string | null = DIAGNOSTICS_TEST_TOKEN,
  ) => {
    let req = request(httpServer(app)).get(PATH);
    if (token !== null) {
      req = req.set('X-Diag-Token', token);
    }
    for (const [name, value] of Object.entries(headers)) {
      req = req.set(name, value);
    }
    return req;
  };

  describe('access control: anything but the right secret looks like a missing route', () => {
    it.each([
      ['no secret', null],
      ['a wrong secret', 'not-the-secret'],
      ['an empty secret', ''],
      ['the secret with an extra character', `${DIAGNOSTICS_TEST_TOKEN}x`],
    ])('answers 404 and reveals nothing with %s', async (_name, token) => {
      const response = await diag({}, token);

      expect(response.status).toBe(404);
      expect(JSON.stringify(response.body)).not.toMatch(/chain|trustProxy|commit/);
    });

    it('answers 404 to a method other than GET, even with the right secret', async () => {
      const response = await request(httpServer(app))
        .post(PATH)
        .set('X-Diag-Token', DIAGNOSTICS_TEST_TOKEN);

      expect(response.status).toBe(404);
    });
  });

  describe('the report', () => {
    const FORWARDED = '203.0.113.5, 198.51.100.7'; // [client-ish, proxy] as a proxy chain would send it

    it('describes the chain and the Express view for the configured TRUST_PROXY', async () => {
      const response = await diag({ 'X-Forwarded-For': FORWARDED });
      const report = response.body as Report;

      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(report.express.trustProxySetting).toBe(2); // the value Express really applied
      expect(report.forwardedFor.entryCount).toBe(2);
      expect(report.chain.map((entry) => entry.position)).toEqual([0, 1, 2]); // socket + 2 entries
    });

    it('lets a caller who knows its own address locate it in the chain, and agrees with Express', async () => {
      const response = await diag({
        'X-Forwarded-For': FORWARDED,
        'X-Diag-Expect-Ip': '203.0.113.5',
      });
      const report = response.body as Report;

      // Two trusted hops: Express takes the left-most entry as the client, which is position 2 of the chain.
      expect(report.expected).toEqual({ provided: true, valid: true, matchesPositions: [2] });
      expect(report.express.ip).toBe(report.chain[2].label);
      // `req.ips` lists the addresses from the client to the proxy closest to the app (the socket is left out).
      expect(report.express.ips).toEqual([report.chain[2].label, report.chain[1].label]);
    });

    it('never returns an address, the expected address, the secret or a header value', async () => {
      const response = await diag({
        'X-Forwarded-For': FORWARDED,
        'X-Diag-Expect-Ip': '203.0.113.5',
        'CF-Connecting-IP': '192.0.2.200',
      });
      const text = JSON.stringify(response.body) + JSON.stringify(response.headers);

      for (const secret of [
        '203.0.113.5',
        '198.51.100.7',
        '192.0.2.200',
        '127.0.0.1',
        DIAGNOSTICS_TEST_TOKEN,
      ]) {
        expect(text).not.toContain(secret);
      }
    });

    it('never treats CF-Connecting-IP (or similar headers) as trustworthy', async () => {
      const response = await diag({
        'X-Forwarded-For': FORWARDED,
        'CF-Connecting-IP': '203.0.113.5',
        'True-Client-IP': '203.0.113.5',
      });
      const headers = (response.body as Report).untrustedClientHeaders;

      expect(headers['cf-connecting-ip']).toMatchObject({ present: true, trusted: false });
      expect(headers['true-client-ip']).toMatchObject({ present: true, trusted: false });
      expect(headers['x-real-ip']).toMatchObject({ present: false, trusted: false });
      expect(JSON.stringify(response.body)).not.toContain('"trusted":true');
    });

    it('keeps the same label for the same hop and changes it when the hop changes', async () => {
      const a = (await diag({ 'X-Forwarded-For': '203.0.113.5, 198.51.100.7' })).body as Report;
      const b = (await diag({ 'X-Forwarded-For': '203.0.113.5, 198.51.100.7' })).body as Report;
      const c = (await diag({ 'X-Forwarded-For': '203.0.113.5, 198.51.100.8' })).body as Report;

      expect(b.chain[2].label).toBe(a.chain[2].label); // same client, stable
      expect(b.chain[1].label).toBe(a.chain[1].label);
      expect(c.chain[1].label).not.toBe(a.chain[1].label); // a different proxy hop
    });
  });

  describe('it does not touch the rate limiter', () => {
    it('does not consume the per-IP budget of /auth/login (3 per window here)', async () => {
      for (let i = 0; i < 6; i++) {
        expect((await diag({ 'X-Forwarded-For': '203.0.113.5, 198.51.100.7' })).status).toBe(200);
      }

      const statuses: number[] = [];
      for (let i = 0; i < 4; i++) {
        const response = await request(httpServer(app))
          .post('/auth/login')
          .set('X-Forwarded-For', '203.0.113.5, 198.51.100.7')
          .send({});
        statuses.push(response.status);
      }

      // The same client: invalid bodies (400) count; the 4th hits the limit. The 6 diagnostics added nothing.
      expect(statuses).toEqual([400, 400, 400, 429]);
    });
  });
});
