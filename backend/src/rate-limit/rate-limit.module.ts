import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../cache/redis.constants';
import type { EnvironmentVariables } from '../config/env.validation';
import { RateLimiter } from './rate-limiter';
import { UserRateLimitGuard } from './user-rate-limit.guard';

/**
 * Per-user limiter for the money-moving mutations. Deliberately NOT built on ThrottlerModule:
 * that module is global, so a second instance would override the login/register limiter that
 * AuthModule configures. Not global itself: modules that use @UserRateLimit() import it.
 */
@Module({
  providers: [
    {
      provide: RateLimiter,
      inject: [REDIS_CLIENT, ConfigService],
      useFactory: (redis: Redis, config: ConfigService<EnvironmentVariables, true>) =>
        new RateLimiter(redis, {
          limit: config.get('USER_RATE_LIMIT', { infer: true }),
          windowMs: config.get('USER_RATE_TTL_SECONDS', { infer: true }) * 1000,
          cooldownMs: config.get('REDIS_COOLDOWN_MS', { infer: true }),
        }),
    },
    UserRateLimitGuard,
  ],
  exports: [RateLimiter, UserRateLimitGuard],
})
export class RateLimitModule {}
