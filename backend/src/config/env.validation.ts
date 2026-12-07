import * as Joi from 'joi';

export interface EnvironmentVariables {
  NODE_ENV: 'development' | 'test' | 'production';
  PORT: number;
  DB_HOST: string;
  DB_PORT: number;
  DB_USERNAME: string;
  DB_PASSWORD: string;
  DB_NAME: string;
  REDIS_HOST: string;
  REDIS_PORT: number;
  REDIS_DB: number;
  JWT_SECRET: string;
  JWT_EXPIRES_IN_SECONDS: number;
  BCRYPT_COST: number;
  AUTH_RATE_LIMIT: number;
  AUTH_RATE_TTL_SECONDS: number;
}

/** Placeholder shipped in .env.example; must never reach production. */
const PLACEHOLDER_SECRET_MARKER = 'change-me';

/**
 * Single source of truth for the environment contract. Variables without a default are
 * required: the process fails at startup, listing every problem at once, instead of
 * failing later with an obscure connection error.
 */
export const envValidationSchema = Joi.object<EnvironmentVariables, true>({
  // Required, with no default: a forgotten NODE_ENV must stop the app instead of silently
  // running with development behavior (introspection, stack traces, Swagger...) in production.
  NODE_ENV: Joi.string().valid('development', 'test', 'production').required(),
  PORT: Joi.number().port().default(3000),

  DB_HOST: Joi.string().hostname().required(),
  DB_PORT: Joi.number().port().default(5432),
  DB_USERNAME: Joi.string().required(),
  DB_PASSWORD: Joi.string().required(),
  DB_NAME: Joi.string().required(),

  REDIS_HOST: Joi.string().hostname().required(),
  REDIS_PORT: Joi.number().port().default(6379),
  REDIS_DB: Joi.number().integer().min(0).max(15).default(0),

  // HS256 signing key. The 32-character floor only catches obviously short values: it does NOT
  // measure randomness. In production the secret must come from a cryptographically secure
  // generator with at least 32 bytes of entropy, e.g. `openssl rand -hex 32` (64 hex chars).
  JWT_SECRET: Joi.string()
    .min(32)
    .required()
    .when('NODE_ENV', {
      is: 'production',
      then: Joi.string().custom((value: string, helpers) =>
        value.toLowerCase().includes(PLACEHOLDER_SECRET_MARKER)
          ? helpers.error('any.invalid')
          : value,
      ),
    }),
  JWT_EXPIRES_IN_SECONDS: Joi.number().integer().min(60).default(3600),

  // bcrypt work factor. 12 is the production floor; tests lower it (min 4) for speed.
  BCRYPT_COST: Joi.number()
    .integer()
    .min(4)
    .max(15)
    .default(12)
    .when('NODE_ENV', { is: 'production', then: Joi.number().min(12) }),

  // Brute-force protection on the auth endpoints: max requests per IP per window. Both values
  // are bounded so the protection cannot be switched off by a typo (e.g. a limit of 1000000):
  // up to 100 per window in general, and at most 20 per window of at least 30 s in production.
  AUTH_RATE_LIMIT: Joi.number()
    .integer()
    .min(1)
    .max(100)
    .default(10)
    .when('NODE_ENV', { is: 'production', then: Joi.number().max(20) }),
  AUTH_RATE_TTL_SECONDS: Joi.number()
    .integer()
    .min(1)
    .max(3600)
    .default(60)
    .when('NODE_ENV', { is: 'production', then: Joi.number().min(30) }),
});
