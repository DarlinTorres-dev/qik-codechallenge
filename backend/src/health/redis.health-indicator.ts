import { Inject, Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../cache/redis.constants';

@Injectable()
export class RedisHealthIndicator {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly healthIndicatorService: HealthIndicatorService,
  ) {}

  async pingCheck<const Key extends string>(key: Key, timeoutMs = 1000) {
    const indicator = this.healthIndicatorService.check(key);
    let timer: NodeJS.Timeout | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timeout after ${timeoutMs}ms`)), timeoutMs);
      });
      const reply: string = await Promise.race([this.redis.ping(), timeout]);
      return reply === 'PONG'
        ? indicator.up()
        : indicator.down({ message: `unexpected reply: ${reply}` });
    } catch (error) {
      return indicator.down({ message: error instanceof Error ? error.message : 'unknown error' });
    } finally {
      clearTimeout(timer);
    }
  }
}
