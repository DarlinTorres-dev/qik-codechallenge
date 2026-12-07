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
});
