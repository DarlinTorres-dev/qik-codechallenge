import { INestApplication, ValidationPipe } from '@nestjs/common';

/**
 * Cross-cutting HTTP configuration shared by main.ts and the e2e tests, so the tests
 * exercise exactly the same pipeline as production.
 */
export function configureApp(app: INestApplication): void {
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // strip properties without a validation decorator
      forbidNonWhitelisted: true, // ...and reject the request instead of silently ignoring them
      transform: true,
    }),
  );
  app.enableShutdownHooks();
}
