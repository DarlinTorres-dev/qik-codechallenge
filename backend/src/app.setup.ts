import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import type { EnvironmentVariables } from './config/env.validation';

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
 * Cross-cutting HTTP configuration shared by main.ts and the e2e tests, so the tests
 * exercise exactly the same pipeline as production.
 */
export function configureApp(app: INestApplication): void {
  const config = app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);
  applyTrustProxy(app, config.get('TRUST_PROXY', { infer: true }));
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
