import Redis from 'ioredis';

/** A Redis client that can be made to fail on demand, wrapping a real connection. */
export interface FlakyRedis {
  client: Redis;
  /** While down, every command rejects, as if the server were unreachable. */
  setDown(down: boolean): void;
  /** The real connection underneath, for inspecting what is actually stored. */
  real: Redis;
}

const COMMANDS = new Set(['get', 'set', 'eval', 'incr', 'del', 'expire', 'ping', 'flushdb']);

export function createFlakyRedis(options: { host: string; port: number; db: number }): FlakyRedis {
  const real = new Redis({
    ...options,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    commandTimeout: 250,
  });
  real.on('error', () => undefined);
  let down = false;
  const fail = (): Promise<never> => Promise.reject(new Error('flaky redis: simulated outage'));

  const client = new Proxy(real, {
    get(target, property, receiver) {
      const value: unknown = Reflect.get(target, property, receiver);
      if (property === 'multi') {
        return () => {
          const pipeline = target.multi();
          const exec = pipeline.exec.bind(pipeline);
          pipeline.exec = () => (down ? fail() : exec());
          return pipeline;
        };
      }
      if (typeof value === 'function') {
        const method = value as (...args: unknown[]) => unknown;
        return (...args: unknown[]) =>
          down && typeof property === 'string' && COMMANDS.has(property)
            ? fail()
            : method.apply(target, args);
      }
      return value;
    },
  });

  return { client, setDown: (next) => void (down = next), real };
}
