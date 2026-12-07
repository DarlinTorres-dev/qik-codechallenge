import { join } from 'node:path';
import type { DataSourceOptions } from 'typeorm';

export interface PoolSettings {
  /** Maximum simultaneous connections of this process. */
  max: number;
  /** How long a request waits for a free connection before failing (instead of hanging). */
  connectionTimeoutMillis: number;
  /** Idle connections beyond this age are closed. */
  idleTimeoutMillis: number;
}

export interface DatabaseSettings {
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
  /** Only the running application tunes the pool; the migration CLI keeps the driver defaults. */
  pool?: PoolSettings;
}

/**
 * Shared by the Nest runtime (DatabaseModule) and the TypeORM CLI (data-source.ts), so the
 * app and the migrations always talk to the same database with the same rules.
 *
 * `synchronize` is hard-wired to false: the schema changes ONLY through versioned migrations.
 */
export function buildDataSourceOptions(settings: DatabaseSettings): DataSourceOptions {
  const { pool, ...connection } = settings;
  return {
    type: 'postgres',
    ...connection,
    // Shows up in pg_stat_activity, which makes lock waits and leaked connections attributable.
    applicationName: 'qik-ledger-api',
    ...(pool ? { extra: { ...pool } } : {}),
    synchronize: false,
    migrationsRun: false,
    // Generate UUIDs with PostgreSQL's built-in gen_random_uuid() (no extension to install).
    uuidExtension: 'pgcrypto',
    entities: [join(__dirname, '..', 'modules', '**', '*.entity.{ts,js}')],
    migrations: [join(__dirname, 'migrations', '*.{ts,js}')],
  };
}
