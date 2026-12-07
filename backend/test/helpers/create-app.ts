import { INestApplication } from '@nestjs/common';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import type Redis from 'ioredis';
import type { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { REDIS_CLIENT } from '../../src/cache/redis.constants';

/** Boots the real AppModule (real PostgreSQL + Redis) with the production HTTP pipeline. */
export async function createApp(
  customize?: (builder: TestingModuleBuilder) => void,
): Promise<INestApplication> {
  const builder = Test.createTestingModule({ imports: [AppModule] });
  customize?.(builder);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return app;
}

export const httpServer = (app: INestApplication): App => app.getHttpServer() as App;

/**
 * Empties the Redis database used by the tests. Needed whenever a test changes data with raw SQL
 * (TRUNCATE, UPDATE...): the cache is only invalidated by the application's own writes, so cached
 * entries from before the raw change would otherwise be served. Refuses to touch anything but the
 * isolated test database (Redis DB 1).
 */
export async function flushCache(app: INestApplication): Promise<void> {
  if (process.env.REDIS_DB !== '1') {
    throw new Error('flushCache only runs against the test Redis database (REDIS_DB=1)');
  }
  await app.get<Redis>(REDIS_CLIENT).flushdb();
}

/** Test isolation: wipes all users (and, later, everything that depends on them) and the cache. */
export async function resetDatabase(app: INestApplication): Promise<void> {
  await app.get(DataSource).query('TRUNCATE TABLE "users" CASCADE');
  await flushCache(app);
}
