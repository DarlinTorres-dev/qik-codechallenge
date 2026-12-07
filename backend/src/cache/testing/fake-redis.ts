import type Redis from 'ioredis';
import { STORE_IF_UNCHANGED_SCRIPT } from '../cache.service';
import { COUNT_HIT_SCRIPT } from '../../rate-limit/rate-limiter';

type ExecResult = [Error | null, unknown][];

/**
 * A minimal in-memory stand-in for the ioredis commands the cache and the rate limiter use, with
 * failure injection. It models the SEMANTICS of the two Lua scripts in JavaScript; the real Lua
 * is exercised against a real Redis in the e2e suite (cache-race.e2e-spec.ts).
 */
export class FakeRedis {
  status = 'ready';
  readonly store = new Map<string, string>();
  /** TTL (seconds) passed to the last SET of each key. */
  readonly ttls = new Map<string, number>();
  readonly commands: string[] = [];
  /** When true, every command rejects, like a Redis that is down. */
  down = false;
  /** command name -> how many of its next calls must fail. */
  private readonly failures = new Map<string, number>();
  /** A hook that runs right before `eval` applies (lets a test interleave a write). */
  beforeEval?: () => void;
  /** Error to place at one position of the next MULTI result (partial failure). */
  execFailsAt?: number;
  private readonly counters = new Map<string, { hits: number; expiresAt: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  asRedis(): Redis {
    return this as unknown as Redis;
  }

  failNext(command: string, times = 1): void {
    this.failures.set(command, times);
  }

  get(key: string): Promise<string | null> {
    return this.run('get', () => this.store.get(key) ?? null);
  }

  eval(script: string, numKeys: number, ...args: string[]): Promise<unknown> {
    return this.run('eval', () => {
      this.beforeEval?.();
      const keys = args.slice(0, numKeys);
      const argv = args.slice(numKeys);
      if (script === STORE_IF_UNCHANGED_SCRIPT) {
        const [key = '', versionKey = ''] = keys;
        const [seen = '', value = '', ttl = '0'] = argv;
        if ((this.store.get(versionKey) ?? '') === seen) {
          this.store.set(key, value);
          this.ttls.set(key, Number(ttl));
          return 1;
        }
        return 0;
      }
      if (script === COUNT_HIT_SCRIPT) {
        const [key = ''] = keys;
        const windowMs = Number(argv[0]);
        let counter = this.counters.get(key);
        if (!counter || counter.expiresAt <= this.now()) {
          counter = { hits: 0, expiresAt: this.now() + windowMs };
          this.counters.set(key, counter);
        }
        counter.hits++;
        return [counter.hits, counter.expiresAt - this.now()];
      }
      throw new Error('FakeRedis: unknown script');
    });
  }

  multi(): FakeMulti {
    return new FakeMulti(this);
  }

  /** Runs one command, applying the failure injection. */
  run<T>(name: string, action: () => T): Promise<T> {
    this.commands.push(name);
    const remaining = this.failures.get(name) ?? 0;
    if (this.down || remaining > 0) {
      if (remaining > 0) {
        this.failures.set(name, remaining - 1);
      }
      return Promise.reject(new Error(`FakeRedis: ${name} failed`));
    }
    try {
      return Promise.resolve(action());
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error('fake failure'));
    }
  }
}

class FakeMulti {
  private readonly operations: (() => unknown)[] = [];

  constructor(private readonly redis: FakeRedis) {}

  incr(key: string): this {
    this.operations.push(() => {
      const next = Number(this.redis.store.get(key) ?? '0') + 1;
      this.redis.store.set(key, String(next));
      return next;
    });
    return this;
  }

  /** The TTL itself is irrelevant to the semantics being modelled. */
  expire(...ignored: [key: string, seconds: number]): this {
    this.operations.push(() => ignored.length);
    return this;
  }

  del(key: string): this {
    this.operations.push(() => (this.redis.store.delete(key) ? 1 : 0));
    return this;
  }

  /** ioredis semantics: [[error, result], ...]; all commands apply together (or none, if down). */
  exec(): Promise<ExecResult | null> {
    return this.redis.run('exec', () => {
      const failAt = this.redis.execFailsAt;
      this.redis.execFailsAt = undefined;
      return this.operations.map((operation, index): [Error | null, unknown] =>
        failAt === index
          ? [new Error('FakeRedis: command in MULTI failed'), null]
          : [null, operation()],
      );
    });
  }
}
