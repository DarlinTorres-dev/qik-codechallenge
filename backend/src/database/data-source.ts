import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from './database.config';

/**
 * Entry point for the TypeORM CLI only (see the `migration:*` npm scripts). The Nest
 * application builds its own connection in DatabaseModule from the validated config.
 */
try {
  process.loadEnvFile('.env'); // built into Node >= 20.12; real env vars take precedence
} catch {
  // No .env file: rely on variables already present in the environment.
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable ${name} (see .env.example)`);
  }
  return value;
}

export default new DataSource(
  buildDataSourceOptions({
    host: requireEnv('DB_HOST'),
    port: Number(process.env.DB_PORT ?? 5432),
    username: requireEnv('DB_USERNAME'),
    password: requireEnv('DB_PASSWORD'),
    database: requireEnv('DB_NAME'),
  }),
);
