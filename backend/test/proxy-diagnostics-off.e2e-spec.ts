import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp, httpServer } from './helpers/create-app';

/**
 * Default setup: PROXY_DIAGNOSTICS is off, so the route is not mounted at all. Not even a caller that
 * guesses a header named like the secret gets anything: it is a plain 404, like any unknown route.
 */
describe('Temporary proxy diagnostics (off, the default)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('does not exist: 404 with or without a secret header', async () => {
    for (const token of [undefined, 'e2e-diagnostics-secret-0123456789abcdef0123456789']) {
      let req = request(httpServer(app)).get('/__diag/proxy');
      if (token !== undefined) {
        req = req.set('X-Diag-Token', token);
      }
      const response = await req;

      expect(response.status).toBe(404);
      expect(JSON.stringify(response.body)).not.toMatch(/chain|trustProxy|commit/);
    }
  });

  it('leaves the rest of the application untouched', async () => {
    const response = await request(httpServer(app)).get('/health');

    expect(response.status).toBe(200);
  });
});
