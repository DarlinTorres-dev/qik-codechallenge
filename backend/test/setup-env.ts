/**
 * Runs before every e2e test file. Tests must never touch development data, so they are
 * pinned to the isolated `qik_ledger_test` database and Redis logical DB 1 (created by
 * docker/postgres/init.sql). Connection settings fall back to the docker-compose defaults
 * so the suite also runs on a fresh clone without a .env file.
 */
try {
  process.loadEnvFile('.env'); // does not override variables that are already set
} catch {
  // No .env file: use the defaults below.
}

const composeDefaults: Record<string, string> = {
  DB_HOST: 'localhost',
  DB_PORT: '5432',
  DB_USERNAME: 'qik',
  DB_PASSWORD: 'qik_local_password',
  REDIS_HOST: 'localhost',
  REDIS_PORT: '6379',
};
for (const [key, value] of Object.entries(composeDefaults)) {
  process.env[key] ??= value;
}

// Forced values: tests must be deterministic and isolated regardless of the developer's .env.
// NODE_ENV has no default in the app, so it is set explicitly here (Jest also sets it to 'test').
process.env.NODE_ENV = 'test';
process.env.DB_NAME = 'qik_ledger_test';
process.env.REDIS_DB = '1';
// The suite talks to the local docker-compose Redis (no password, no TLS) and sits behind no proxy,
// whatever a developer's .env says; the proxy specs opt in through helpers/trust-proxy-env.ts.
delete process.env.REDIS_PASSWORD;
process.env.REDIS_TLS = 'false';
process.env.TRUST_PROXY = '0';
// The temporary proxy diagnostics are off unless a spec opts in (helpers/proxy-diagnostics-env.ts).
process.env.PROXY_DIAGNOSTICS = 'false';
delete process.env.PROXY_DIAGNOSTICS_TOKEN;
process.env.JWT_SECRET = 'e2e-test-only-secret-0123456789abcdef0123456789';
process.env.JWT_EXPIRES_IN_SECONDS = '3600';
process.env.BCRYPT_COST = '4'; // bcrypt minimum: keeps the suite fast (production uses 12)
process.env.AUTH_RATE_LIMIT = '100'; // the allowed maximum; the throttling test builds its own low-limit app
process.env.AUTH_RATE_TTL_SECONDS = '60';
process.env.LOG_LEVEL = 'silent'; // the logging spec raises it for its own app
// Per-user limit on createAccount / recordTransaction: the allowed maximum, so the concurrency
// suites (dozens of mutations from one user) are never throttled. The rate-limit spec sets its own.
process.env.USER_RATE_LIMIT = '1000';
process.env.USER_RATE_TTL_SECONDS = '60';
