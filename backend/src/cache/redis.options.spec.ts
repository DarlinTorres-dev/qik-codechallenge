import { buildRedisOptions, type RedisConnectionSettings } from './redis.options';

const local: RedisConnectionSettings = {
  host: 'localhost',
  port: 6379,
  db: 0,
  tls: false,
  commandTimeoutMs: 250,
};

describe('buildRedisOptions', () => {
  describe('local Redis (no password, no TLS): the default setup keeps working', () => {
    it('sends neither a password nor TLS options', () => {
      const options = buildRedisOptions(local);

      expect(options).toMatchObject({ host: 'localhost', port: 6379, db: 0 });
      expect(options).not.toHaveProperty('password'); // AUTH against a Redis without password is an error
      expect(options).not.toHaveProperty('tls');
    });

    it('treats an empty password as no password', () => {
      expect(buildRedisOptions({ ...local, password: '' })).not.toHaveProperty('password');
    });
  });

  describe('managed Redis (Upstash and similar)', () => {
    it('sends the password when configured', () => {
      expect(buildRedisOptions({ ...local, password: 's3cret-token' })).toMatchObject({
        password: 's3cret-token',
      });
    });

    it('enables TLS with certificate verification left ON', () => {
      const options = buildRedisOptions({ ...local, host: 'example.upstash.io', tls: true });

      expect(options.tls).toEqual({}); // nothing disables verification (no rejectUnauthorized: false)
      expect(options.host).toBe('example.upstash.io'); // the host is also the SNI/hostname checked
    });

    it('supports password and TLS together', () => {
      expect(buildRedisOptions({ ...local, password: 's3cret-token', tls: true })).toMatchObject({
        password: 's3cret-token',
        tls: {},
      });
    });

    it('never puts the password anywhere but the `password` option', () => {
      const options = buildRedisOptions({ ...local, password: 's3cret-token', tls: true });
      const { password, ...rest } = options;

      expect(password).toBe('s3cret-token');
      expect(JSON.stringify(rest)).not.toContain('s3cret-token');
    });
  });

  describe('fail-fast behavior is the same with or without authentication', () => {
    it.each([
      ['local', local],
      ['managed', { ...local, password: 's3cret-token', tls: true }],
    ])('keeps the cache-degradation settings (%s)', (_name, settings) => {
      const options = buildRedisOptions({ ...settings, commandTimeoutMs: 750 });

      expect(options).toMatchObject({
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        connectTimeout: 2000,
        commandTimeout: 750,
      });
    });

    it('retries with a growing delay capped at 2 s', () => {
      const { retryStrategy } = buildRedisOptions(local);

      expect(retryStrategy?.(1)).toBe(200);
      expect(retryStrategy?.(5)).toBe(1000);
      expect(retryStrategy?.(50)).toBe(2000);
    });
  });
});
