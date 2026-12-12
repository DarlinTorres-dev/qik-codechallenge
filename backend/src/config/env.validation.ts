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
  REDIS_PASSWORD?: string;
  REDIS_TLS: boolean;
  TRUST_PROXY: number;
  PROXY_DIAGNOSTICS: boolean;
  PROXY_DIAGNOSTICS_TOKEN?: string;
  JWT_SECRET: string;
  JWT_EXPIRES_IN_SECONDS: number;
  BCRYPT_COST: number;
  AUTH_RATE_LIMIT: number;
  AUTH_RATE_TTL_SECONDS: number;
  LOG_LEVEL: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  CACHE_ENABLED: boolean;
  CACHE_TTL_SECONDS: number;
  REDIS_COMMAND_TIMEOUT_MS: number;
  REDIS_COOLDOWN_MS: number;
  DB_POOL_MAX: number;
  DB_POOL_CONNECTION_TIMEOUT_MS: number;
  DB_POOL_IDLE_TIMEOUT_MS: number;
  LEDGER_LOCK_TIMEOUT_MS: number;
  USER_RATE_LIMIT: number;
  USER_RATE_TTL_SECONDS: number;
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

  // Number of reverse proxies (e.g. a PaaS load balancer) between the client and this app whose
  // X-Forwarded-For entry is trusted when working out the client IP (Express `trust proxy` = N).
  // 0 (default) trusts none: X-Forwarded-For is ignored and the IP is the socket's, as in local
  // development. A hop COUNT is used instead of `true` on purpose: `true` trusts the leftmost
  // X-Forwarded-For entry, which the client controls, so the per-IP limit could be dodged by forging
  // it. With N > 0 only the entry added by the N-th proxy from this app is used; too high a value
  // re-opens that hole, so confirm the real number with the hosting provider.
  TRUST_PROXY: Joi.number().integer().min(0).max(10).default(0),

  // TEMPORARY proxy-chain diagnostics (GET /__diag/proxy). Off by default. When on, a secret is mandatory: it
  // must be sent in the X-Diag-Token header, and the endpoint switches itself off 60 minutes after startup.
  // The secret is never returned or logged; generate it with a secure source (e.g. `openssl rand -hex 32`).
  PROXY_DIAGNOSTICS: Joi.boolean().default(false),
  PROXY_DIAGNOSTICS_TOKEN: Joi.string()
    .empty('')
    .min(32)
    .when('PROXY_DIAGNOSTICS', { is: true, then: Joi.required() }),

  DB_HOST: Joi.string().hostname().required(),
  DB_PORT: Joi.number().port().default(5432),
  DB_USERNAME: Joi.string().required(),
  DB_PASSWORD: Joi.string().required(),
  DB_NAME: Joi.string().required(),

  REDIS_HOST: Joi.string().hostname().required(),
  REDIS_PORT: Joi.number().port().default(6379),
  REDIS_DB: Joi.number().integer().min(0).max(15).default(0),
  // Managed Redis (e.g. Upstash) requires AUTH and accepts TLS only. Both are optional so the local
  // docker-compose Redis (no password, no TLS) keeps working unchanged. An empty value counts as unset.
  REDIS_PASSWORD: Joi.string().empty(''),
  REDIS_TLS: Joi.boolean().default(false),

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

  LOG_LEVEL: Joi.string()
    .valid('fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent')
    .default('info'),

  // --- Read cache (Redis). It only ever holds derived, disposable data: see CacheService. ---
  CACHE_ENABLED: Joi.boolean().default(true), // kill switch: false = every read goes to PostgreSQL
  // Upper bound of staleness if an invalidation is ever lost (Redis down at the wrong moment).
  CACHE_TTL_SECONDS: Joi.number().integer().min(1).max(300).default(30),
  // A hung Redis must cost a request at most this long before it degrades to PostgreSQL.
  REDIS_COMMAND_TIMEOUT_MS: Joi.number().integer().min(50).max(5000).default(250),
  // After a Redis failure, reads skip the cache for this long instead of paying a timeout each.
  REDIS_COOLDOWN_MS: Joi.number().integer().min(0).max(60_000).default(5000),

  // --- PostgreSQL connection pool. Requests waiting for an account lock keep their connection,
  // so the pool must be larger than the expected concurrency on one hot account. ---
  DB_POOL_MAX: Joi.number().integer().min(2).max(100).default(20),
  // Waiting for a free connection fails after this long instead of hanging the request.
  DB_POOL_CONNECTION_TIMEOUT_MS: Joi.number().integer().min(500).max(60_000).default(5000),
  DB_POOL_IDLE_TIMEOUT_MS: Joi.number().integer().min(1000).max(600_000).default(30_000),
  // Max time an operation waits for another one holding the same account (SET LOCAL lock_timeout).
  LEDGER_LOCK_TIMEOUT_MS: Joi.number().integer().min(100).max(60_000).default(5000),

  // Per-USER limit on the money-moving mutations (createAccount, recordTransaction), counted
  // separately for each one: requests per window. Bounded so it cannot be disabled by a typo.
  USER_RATE_LIMIT: Joi.number()
    .integer()
    .min(1)
    .max(1000)
    .default(60)
    .when('NODE_ENV', { is: 'production', then: Joi.number().max(300) }),
  USER_RATE_TTL_SECONDS: Joi.number()
    .integer()
    .min(1)
    .max(3600)
    .default(60)
    .when('NODE_ENV', { is: 'production', then: Joi.number().min(30) }),
});
