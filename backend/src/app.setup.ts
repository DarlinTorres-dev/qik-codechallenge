import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import type { EnvironmentVariables } from './config/env.validation';
import { createProxyDiagnosticsHandler, DIAGNOSTICS_PATH } from './diagnostics/proxy-diagnostics';

/**
 * Behind a reverse proxy (a PaaS load balancer) the socket peer is the proxy, so `req.ip` would be
 * the same for every client and the per-IP limit on /auth would be shared by all of them. With
 * `hops` > 0 Express reads the client IP from the X-Forwarded-For entry added by the N-th trusted
 * proxy (so entries the client forged further left are ignored). With 0 nothing is trusted and
 * X-Forwarded-For is ignored, which is the right behavior when no proxy is in front (local development).
 */
export function applyTrustProxy(app: INestApplication, hops: number): void {
  if (hops > 0) {
    (app as NestExpressApplication).set('trust proxy', hops);
  }
}

/**
 * TEMPORARY: mounts GET /__diag/proxy, which reports the proxy chain (counts, kinds and non-reversible labels,
 * never addresses) to a caller that sends the secret header. Mounted as plain Express middleware BEFORE the Nest
 * router, so it bypasses the guards and never touches a rate-limit counter. Not mounted at all unless enabled.
 */
export function applyProxyDiagnostics(
  app: INestApplication,
  settings: { enabled: boolean; token: string | undefined },
): void {
  if (!settings.enabled) {
    return;
  }
  if (!settings.token) {
    throw new Error('PROXY_DIAGNOSTICS is on but PROXY_DIAGNOSTICS_TOKEN is missing');
  }
  app.use(
    DIAGNOSTICS_PATH,
    createProxyDiagnosticsHandler({ token: settings.token, commit: process.env.RENDER_GIT_COMMIT }),
  );
}

/**
 * Cross-cutting HTTP configuration shared by main.ts and the e2e tests, so the tests
 * exercise exactly the same pipeline as production.
 */
export function configureApp(app: INestApplication): void {
  const config = app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);
  applyTrustProxy(app, config.get('TRUST_PROXY', { infer: true }));
  applyProxyDiagnostics(app, {
    enabled: config.get('PROXY_DIAGNOSTICS', { infer: true }),
    token: config.get('PROXY_DIAGNOSTICS_TOKEN', { infer: true }),
  });
  app.useLogger(app.get(Logger)); // Nest's own logs (and ours) become structured JSON too
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // strip properties without a validation decorator
      forbidNonWhitelisted: true, // ...and reject the request instead of silently ignoring them
      transform: true,
    }),
  );
  app.enableShutdownHooks();
}
