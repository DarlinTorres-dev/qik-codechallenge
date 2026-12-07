import { join } from 'node:path';
import type { DataSourceOptions } from 'typeorm';

export interface DatabaseSettings {
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
}

/**
 * Shared by the Nest runtime (DatabaseModule) and the TypeORM CLI (data-source.ts), so the
 * app and the migrations always talk to the same database with the same rules.
 *
 * `synchronize` is hard-wired to false: the schema changes ONLY through versioned migrations.
 */
export function buildDataSourceOptions(settings: DatabaseSettings): DataSourceOptions {
  return {
    type: 'postgres',
    ...settings,
    synchronize: false,
    migrationsRun: false,
    // Generate UUIDs with PostgreSQL's built-in gen_random_uuid() (no extension to install).
    uuidExtension: 'pgcrypto',
    entities: [join(__dirname, '..', 'modules', '**', '*.entity.{ts,js}')],
    migrations: [join(__dirname, 'migrations', '*.{ts,js}')],
  };
}
