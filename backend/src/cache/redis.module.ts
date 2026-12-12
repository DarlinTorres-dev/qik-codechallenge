import { Global, Inject, Logger, Module, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import type { EnvironmentVariables } from '../config/env.validation';
import { CacheService } from './cache.service';
import { REDIS_CLIENT } from './redis.constants';
import { buildRedisOptions } from './redis.options';

@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>): Redis => {
        const logger = new Logger('Redis');
        const client = new Redis(
          buildRedisOptions({
            host: config.get('REDIS_HOST', { infer: true }),
            port: config.get('REDIS_PORT', { infer: true }),
            db: config.get('REDIS_DB', { infer: true }),
            password: config.get('REDIS_PASSWORD', { infer: true }),
            tls: config.get('REDIS_TLS', { infer: true }),
            commandTimeoutMs: config.get('REDIS_COMMAND_TIMEOUT_MS', { infer: true }),
          }),
        );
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
