import { Global, Inject, Logger, Module, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import type { EnvironmentVariables } from '../config/env.validation';
import { CacheService } from './cache.service';
import { REDIS_CLIENT } from './redis.constants';

@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>): Redis => {
        const logger = new Logger('Redis');
        const client = new Redis({
          host: config.get('REDIS_HOST', { infer: true }),
          port: config.get('REDIS_PORT', { infer: true }),
          db: config.get('REDIS_DB', { infer: true }),
          // Fail fast instead of queueing commands forever while Redis is down: Redis is a
          // cache here, so callers must be able to degrade to PostgreSQL quickly.
          maxRetriesPerRequest: 1,
          enableOfflineQueue: false,
          connectTimeout: 2000,
          // A connected but HUNG Redis must not hang requests either: every command has a deadline.
          commandTimeout: config.get('REDIS_COMMAND_TIMEOUT_MS', { infer: true }),
          retryStrategy: (attempt) => Math.min(attempt * 200, 2000),
        });
        // Without a listener, ioredis would throw an unhandled 'error' event and crash the process.
        client.on('error', (error: Error) => logger.warn(`Connection problem: ${error.message}`));
        return client;
      },
    },
    {
      provide: CacheService,
      inject: [REDIS_CLIENT, ConfigService],
      useFactory: (redis: Redis, config: ConfigService<EnvironmentVariables, true>) =>
        new CacheService(redis, {
          enabled: config.get('CACHE_ENABLED', { infer: true }),
          ttlSeconds: config.get('CACHE_TTL_SECONDS', { infer: true }),
          cooldownMs: config.get('REDIS_COOLDOWN_MS', { infer: true }),
        }),
    },
  ],
  exports: [REDIS_CLIENT, CacheService],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async onApplicationShutdown(): Promise<void> {
    await this.redis.quit().catch(() => this.redis.disconnect());
  }
}
