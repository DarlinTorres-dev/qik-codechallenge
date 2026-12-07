import { envValidationSchema } from './env.validation';

const validEnv = {
  DB_HOST: 'localhost',
  DB_USERNAME: 'qik',
  DB_PASSWORD: 'secret',
  DB_NAME: 'qik_ledger',
  REDIS_HOST: 'localhost',
};

describe('envValidationSchema', () => {
  it('accepts a minimal valid environment and applies defaults', () => {
    const result = envValidationSchema.validate(validEnv, { abortEarly: false });

    expect(result.error).toBeUndefined();
    expect(result.value).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
      DB_PORT: 5432,
      REDIS_PORT: 6379,
      REDIS_DB: 0,
    });
  });

  it('coerces numeric strings coming from process.env', () => {
    const result = envValidationSchema.validate(
      { ...validEnv, PORT: '4000', REDIS_DB: '1' },
      { abortEarly: false },
    );

    expect(result.error).toBeUndefined();
    expect(result.value).toMatchObject({ PORT: 4000, REDIS_DB: 1 });
  });

  it('reports every missing required variable at once', () => {
    const { error } = envValidationSchema.validate({}, { abortEarly: false });

    const missing = error?.details.map((detail) => detail.path[0]);
    expect(missing).toEqual(
      expect.arrayContaining(['DB_HOST', 'DB_USERNAME', 'DB_PASSWORD', 'DB_NAME', 'REDIS_HOST']),
    );
  });

  it.each([
    ['NODE_ENV', 'staging'],
    ['PORT', '70000'],
    ['DB_PORT', 'abc'],
    ['REDIS_DB', '99'],
  ])('rejects an invalid %s (%s)', (key, badValue) => {
    const { error } = envValidationSchema.validate(
      { ...validEnv, [key]: badValue },
      { abortEarly: false },
    );

    expect(error?.details.map((detail) => detail.path[0])).toContain(key);
  });
});
