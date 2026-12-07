import { buildDataSourceOptions } from './database.config';

const connection = {
  host: 'localhost',
  port: 5432,
  username: 'qik',
  password: 'pw',
  database: 'qik_ledger',
};

describe('buildDataSourceOptions', () => {
  it('never lets the schema change by itself (synchronize is always false)', () => {
    expect(buildDataSourceOptions(connection)).toMatchObject({
      synchronize: false,
      migrationsRun: false,
    });
  });

  it('passes the pool settings to the driver for the running application', () => {
    const options = buildDataSourceOptions({
      ...connection,
      pool: { max: 20, connectionTimeoutMillis: 5000, idleTimeoutMillis: 30_000 },
    });

    expect(options).toMatchObject({
      extra: { max: 20, connectionTimeoutMillis: 5000, idleTimeoutMillis: 30_000 },
    });
  });

  it('leaves the driver defaults alone when no pool is given (the migration CLI)', () => {
    expect(buildDataSourceOptions(connection)).not.toHaveProperty('extra');
  });

  it('does not leak the pool object into the connection options', () => {
    const options = buildDataSourceOptions({
      ...connection,
      pool: { max: 5, connectionTimeoutMillis: 1000, idleTimeoutMillis: 1000 },
    });

    expect(options).not.toHaveProperty('pool');
  });

  it('names the connection so lock waits are attributable in pg_stat_activity', () => {
    expect(buildDataSourceOptions(connection)).toMatchObject({ applicationName: 'qik-ledger-api' });
  });
});
