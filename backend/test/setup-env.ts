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

process.env.DB_NAME = 'qik_ledger_test';
process.env.REDIS_DB = '1';
