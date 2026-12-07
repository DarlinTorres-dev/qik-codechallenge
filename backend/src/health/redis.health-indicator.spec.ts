import { HealthIndicatorService } from '@nestjs/terminus';
import type Redis from 'ioredis';
import { RedisHealthIndicator } from './redis.health-indicator';

function buildIndicator(ping: jest.Mock): RedisHealthIndicator {
  return new RedisHealthIndicator({ ping } as unknown as Redis, new HealthIndicatorService());
}

describe('RedisHealthIndicator', () => {
  it('reports up when Redis answers PONG', async () => {
    const indicator = buildIndicator(jest.fn().mockResolvedValue('PONG'));

    await expect(indicator.pingCheck('redis')).resolves.toEqual({ redis: { status: 'up' } });
  });

  it('reports down with the reason when the command fails', async () => {
    const indicator = buildIndicator(jest.fn().mockRejectedValue(new Error('ECONNREFUSED')));

    await expect(indicator.pingCheck('redis')).resolves.toEqual({
      redis: { status: 'down', message: 'ECONNREFUSED' },
    });
  });

  it('reports down when Redis does not answer within the timeout', async () => {
    const indicator = buildIndicator(jest.fn().mockReturnValue(new Promise(() => undefined)));

    await expect(indicator.pingCheck('redis', 20)).resolves.toEqual({
      redis: { status: 'down', message: 'timeout after 20ms' },
    });
  });

  it('reports down on an unexpected reply', async () => {
    const indicator = buildIndicator(jest.fn().mockResolvedValue('NOPE'));

    await expect(indicator.pingCheck('redis')).resolves.toEqual({
      redis: { status: 'down', message: 'unexpected reply: NOPE' },
    });
  });
});
