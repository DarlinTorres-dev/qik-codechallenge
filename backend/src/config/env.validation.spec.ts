import { envValidationSchema } from './env.validation';

const validEnv = {
  NODE_ENV: 'development',
  DB_HOST: 'localhost',
  DB_USERNAME: 'qik',
  DB_PASSWORD: 'secret',
  DB_NAME: 'qik_ledger',
  REDIS_HOST: 'localhost',
  JWT_SECRET: 'a'.repeat(32),
};

const validate = (env: Record<string, unknown>) =>
  envValidationSchema.validate(env, { abortEarly: false });
const invalidKeys = (env: Record<string, unknown>): unknown[] | undefined =>
  validate(env).error?.details.map((detail) => detail.path[0]);

describe('envValidationSchema', () => {
  it('accepts a minimal valid environment and applies defaults', () => {
    const result = validate(validEnv);

    expect(result.error).toBeUndefined();
    expect(result.value).toMatchObject({
      PORT: 3000,
      DB_PORT: 5432,
      REDIS_PORT: 6379,
      REDIS_DB: 0,
      JWT_EXPIRES_IN_SECONDS: 3600,
      BCRYPT_COST: 12,
      AUTH_RATE_LIMIT: 10,
      AUTH_RATE_TTL_SECONDS: 60,
    });
  });

  it('coerces numeric strings coming from process.env', () => {
    const result = validate({ ...validEnv, PORT: '4000', REDIS_DB: '1', BCRYPT_COST: '10' });

    expect(result.error).toBeUndefined();
    expect(result.value).toMatchObject({ PORT: 4000, REDIS_DB: 1, BCRYPT_COST: 10 });
  });

  it('reports every missing required variable at once', () => {
    expect(invalidKeys({})).toEqual(
      expect.arrayContaining([
        'DB_HOST',
        'DB_USERNAME',
        'DB_PASSWORD',
        'DB_NAME',
        'REDIS_HOST',
        'JWT_SECRET',
        'NODE_ENV',
      ]),
    );
  });

  it('requires NODE_ENV explicitly: there is no development default', () => {
    const withoutNodeEnv = Object.fromEntries(
      Object.entries(validEnv).filter(([key]) => key !== 'NODE_ENV'),
    );

    expect(invalidKeys(withoutNodeEnv)).toEqual(['NODE_ENV']);
  });

  it.each([
    ['NODE_ENV', 'staging'],
    ['PORT', '70000'],
    ['DB_PORT', 'abc'],
    ['REDIS_DB', '99'],
    ['JWT_EXPIRES_IN_SECONDS', '5'],
    ['BCRYPT_COST', '3'],
    ['BCRYPT_COST', '16'],
    ['AUTH_RATE_LIMIT', '0'],
    ['AUTH_RATE_LIMIT', '101'],
    ['AUTH_RATE_LIMIT', '1000000'],
    ['AUTH_RATE_TTL_SECONDS', '0'],
    ['AUTH_RATE_TTL_SECONDS', '3601'],
  ])('rejects an invalid %s (%s)', (key, badValue) => {
    expect(invalidKeys({ ...validEnv, [key]: badValue })).toContain(key);
  });

  describe('JWT_SECRET', () => {
    it('rejects a secret shorter than 32 characters', () => {
      expect(invalidKeys({ ...validEnv, JWT_SECRET: 'a'.repeat(31) })).toContain('JWT_SECRET');
    });

    it('accepts exactly 32 characters', () => {
      expect(validate({ ...validEnv, JWT_SECRET: 'a'.repeat(32) }).error).toBeUndefined();
    });

    it('rejects the .env.example placeholder in production but allows it in development', () => {
      const placeholder = 'dev-only-secret-change-me-before-any-real-use';

      expect(validate({ ...validEnv, JWT_SECRET: placeholder }).error).toBeUndefined();
      expect(
        invalidKeys({ ...validEnv, NODE_ENV: 'production', JWT_SECRET: placeholder }),
      ).toContain('JWT_SECRET');
    });
  });

  describe('BCRYPT_COST in production', () => {
    it('requires at least 12', () => {
      expect(invalidKeys({ ...validEnv, NODE_ENV: 'production', BCRYPT_COST: '10' })).toContain(
        'BCRYPT_COST',
      );
      expect(
        validate({ ...validEnv, NODE_ENV: 'production', BCRYPT_COST: '12' }).error,
      ).toBeUndefined();
    });
  });

  describe('cache, Redis, pool, lock timeout, per-user rate limit and logging (Block 5)', () => {
    it('applies safe defaults', () => {
      const result = validate(validEnv);

      expect(result.error).toBeUndefined();
      expect(result.value).toMatchObject({
        LOG_LEVEL: 'info',
        CACHE_ENABLED: true,
        CACHE_TTL_SECONDS: 30,
        REDIS_COMMAND_TIMEOUT_MS: 250,
        REDIS_COOLDOWN_MS: 5000,
        DB_POOL_MAX: 20,
        DB_POOL_CONNECTION_TIMEOUT_MS: 5000,
        DB_POOL_IDLE_TIMEOUT_MS: 30_000,
        LEDGER_LOCK_TIMEOUT_MS: 5000,
        USER_RATE_LIMIT: 60,
        USER_RATE_TTL_SECONDS: 60,
      });
    });

    it('coerces the CACHE_ENABLED string coming from process.env', () => {
      expect(validate({ ...validEnv, CACHE_ENABLED: 'false' }).value).toMatchObject({
        CACHE_ENABLED: false,
      });
      expect(validate({ ...validEnv, CACHE_ENABLED: 'true' }).value).toMatchObject({
        CACHE_ENABLED: true,
      });
    });

    it.each([
      ['LOG_LEVEL', 'verbose'],
      ['CACHE_ENABLED', 'maybe'],
      ['CACHE_TTL_SECONDS', '0'],
      ['CACHE_TTL_SECONDS', '301'],
      ['REDIS_COMMAND_TIMEOUT_MS', '49'],
      ['REDIS_COMMAND_TIMEOUT_MS', '5001'],
      ['REDIS_COOLDOWN_MS', '-1'],
      ['REDIS_COOLDOWN_MS', '60001'],
      ['DB_POOL_MAX', '1'],
      ['DB_POOL_MAX', '101'],
      ['DB_POOL_CONNECTION_TIMEOUT_MS', '499'],
      ['DB_POOL_IDLE_TIMEOUT_MS', '999'],
      ['LEDGER_LOCK_TIMEOUT_MS', '99'],
      ['LEDGER_LOCK_TIMEOUT_MS', '60001'],
      ['USER_RATE_LIMIT', '0'],
      ['USER_RATE_LIMIT', '1001'],
      ['USER_RATE_TTL_SECONDS', '0'],
      ['USER_RATE_TTL_SECONDS', '3601'],
    ])('rejects an invalid %s (%s)', (key, badValue) => {
      expect(invalidKeys({ ...validEnv, [key]: badValue })).toContain(key);
    });

    it.each(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])(
      'accepts LOG_LEVEL=%s',
      (level) => {
        expect(validate({ ...validEnv, LOG_LEVEL: level }).error).toBeUndefined();
      },
    );

    it('caps the per-user limit at 300 per window and requires 30 s windows in production', () => {
      const production = { ...validEnv, NODE_ENV: 'production', BCRYPT_COST: '12' };

      expect(validate({ ...production, USER_RATE_LIMIT: '300' }).error).toBeUndefined();
      expect(invalidKeys({ ...production, USER_RATE_LIMIT: '301' })).toContain('USER_RATE_LIMIT');
      expect(validate({ ...production, USER_RATE_TTL_SECONDS: '30' }).error).toBeUndefined();
      expect(invalidKeys({ ...production, USER_RATE_TTL_SECONDS: '29' })).toContain(
        'USER_RATE_TTL_SECONDS',
      );
    });

    it('allows up to 1000 per window outside production (what the concurrency suites use)', () => {
      expect(validate({ ...validEnv, USER_RATE_LIMIT: '1000' }).error).toBeUndefined();
    });

    it('keeps the production defaults valid', () => {
      expect(
        validate({ ...validEnv, NODE_ENV: 'production', BCRYPT_COST: '12' }).error,
      ).toBeUndefined();
    });
  });
  describe('auth rate limiting', () => {
    const production = { ...validEnv, NODE_ENV: 'production', BCRYPT_COST: '12' };

    it('allows up to 100 requests per window outside production', () => {
      expect(validate({ ...validEnv, AUTH_RATE_LIMIT: '100' }).error).toBeUndefined();
    });

    it('caps the limit at 20 per window in production', () => {
      expect(validate({ ...production, AUTH_RATE_LIMIT: '20' }).error).toBeUndefined();
      expect(invalidKeys({ ...production, AUTH_RATE_LIMIT: '21' })).toContain('AUTH_RATE_LIMIT');
    });

    it('requires a window of at least 30 seconds in production', () => {
      expect(validate({ ...production, AUTH_RATE_TTL_SECONDS: '30' }).error).toBeUndefined();
      expect(invalidKeys({ ...production, AUTH_RATE_TTL_SECONDS: '29' })).toContain(
        'AUTH_RATE_TTL_SECONDS',
      );
    });

    it('keeps the defaults (10 per 60 s) valid in production', () => {
      expect(validate(production).error).toBeUndefined();
    });
  });

  describe('managed Redis (REDIS_PASSWORD, REDIS_TLS)', () => {
    it('keeps the local setup working: no password, no TLS by default', () => {
      const result = validate(validEnv);

      expect(result.error).toBeUndefined();
      expect(result.value).toMatchObject({ REDIS_TLS: false });
      expect(result.value).not.toHaveProperty('REDIS_PASSWORD');
    });

    it('accepts a password and coerces the REDIS_TLS string coming from process.env', () => {
      const result = validate({ ...validEnv, REDIS_PASSWORD: 's3cret-token', REDIS_TLS: 'true' });

      expect(result.error).toBeUndefined();
      expect(result.value).toMatchObject({ REDIS_PASSWORD: 's3cret-token', REDIS_TLS: true });
      expect(validate({ ...validEnv, REDIS_TLS: 'false' }).value).toMatchObject({
        REDIS_TLS: false,
      });
    });

    it('treats an empty REDIS_PASSWORD as unset (a blank value in a dashboard or .env)', () => {
      const result = validate({ ...validEnv, REDIS_PASSWORD: '' });

      expect(result.error).toBeUndefined();
      expect(result.value).not.toHaveProperty('REDIS_PASSWORD');
    });

    it('rejects a REDIS_TLS value that is not a boolean', () => {
      expect(invalidKeys({ ...validEnv, REDIS_TLS: 'sí' })).toContain('REDIS_TLS');
    });

    it('is allowed in production too', () => {
      const production = { ...validEnv, NODE_ENV: 'production', BCRYPT_COST: '12' };

      expect(
        validate({ ...production, REDIS_PASSWORD: 's3cret-token', REDIS_TLS: 'true' }).error,
      ).toBeUndefined();
    });
  });

  describe('TRUST_PROXY', () => {
    it('defaults to 0: trust no proxy, as in local development', () => {
      expect(validate(validEnv).value).toMatchObject({ TRUST_PROXY: 0 });
    });

    it('coerces a hop count coming from process.env', () => {
      expect(validate({ ...validEnv, TRUST_PROXY: '1' }).value).toMatchObject({ TRUST_PROXY: 1 });
    });

    it('accepts a hop count only: `true` (trust the client-controlled leftmost entry) is rejected', () => {
      expect(invalidKeys({ ...validEnv, TRUST_PROXY: 'true' })).toContain('TRUST_PROXY');
      expect(invalidKeys({ ...validEnv, TRUST_PROXY: '1.5' })).toContain('TRUST_PROXY');
      expect(invalidKeys({ ...validEnv, TRUST_PROXY: '-1' })).toContain('TRUST_PROXY');
      expect(invalidKeys({ ...validEnv, TRUST_PROXY: '11' })).toContain('TRUST_PROXY');
    });

    it('is allowed in production', () => {
      const production = { ...validEnv, NODE_ENV: 'production', BCRYPT_COST: '12' };

      expect(validate({ ...production, TRUST_PROXY: '1' }).error).toBeUndefined();
    });
  });

  describe('PROXY_DIAGNOSTICS (temporary proxy-chain diagnostics)', () => {
    const token = 'a'.repeat(32);

    it('is off by default and needs no secret', () => {
      const result = validate(validEnv);

      expect(result.error).toBeUndefined();
      expect(result.value).toMatchObject({ PROXY_DIAGNOSTICS: false });
      expect(result.value).not.toHaveProperty('PROXY_DIAGNOSTICS_TOKEN');
    });

    it('requires the secret when switched on', () => {
      expect(invalidKeys({ ...validEnv, PROXY_DIAGNOSTICS: 'true' })).toContain(
        'PROXY_DIAGNOSTICS_TOKEN',
      );
      expect(
        invalidKeys({ ...validEnv, PROXY_DIAGNOSTICS: 'true', PROXY_DIAGNOSTICS_TOKEN: '' }),
      ).toContain('PROXY_DIAGNOSTICS_TOKEN');
      expect(
        validate({ ...validEnv, PROXY_DIAGNOSTICS: 'true', PROXY_DIAGNOSTICS_TOKEN: token }).error,
      ).toBeUndefined();
    });

    it('rejects a secret shorter than 32 characters', () => {
      expect(
        invalidKeys({
          ...validEnv,
          PROXY_DIAGNOSTICS: 'true',
          PROXY_DIAGNOSTICS_TOKEN: 'a'.repeat(31),
        }),
      ).toContain('PROXY_DIAGNOSTICS_TOKEN');
    });

    it('coerces the string coming from process.env and is allowed in production', () => {
      const production = { ...validEnv, NODE_ENV: 'production', BCRYPT_COST: '12' };

      expect(
        validate({ ...production, PROXY_DIAGNOSTICS: 'true', PROXY_DIAGNOSTICS_TOKEN: token })
          .value,
      ).toMatchObject({ PROXY_DIAGNOSTICS: true });
      expect(
        invalidKeys({ ...validEnv, PROXY_DIAGNOSTICS: 'si', PROXY_DIAGNOSTICS_TOKEN: token }),
      ).toContain('PROXY_DIAGNOSTICS');
    });

    it('ignores a leftover secret while the flag is off', () => {
      expect(validate({ ...validEnv, PROXY_DIAGNOSTICS_TOKEN: token }).error).toBeUndefined();
    });
  });
});
