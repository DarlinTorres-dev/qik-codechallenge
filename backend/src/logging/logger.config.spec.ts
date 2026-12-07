import pino from 'pino';
import { Writable } from 'node:stream';
import type { Options } from 'pino-http';
import { buildPinoHttpOptions, REDACT_PATHS, REDACTED, resolveRequestId } from './logger.config';

function capture(): {
  stream: Writable;
  text: () => string;
  lines: () => Record<string, unknown>[];
} {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      chunks.push(chunk.toString());
      done();
    },
  });
  const text = (): string => chunks.join('');
  return {
    stream,
    text,
    lines: () =>
      text()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

const SECRET = 'SuperSecretValue-9f3a1c';

describe('redaction (a real pino logger with the production paths)', () => {
  const log = (payload: object): string => {
    const sink = capture();
    pino({ redact: { paths: [...REDACT_PATHS], censor: REDACTED } }, sink.stream).info(
      payload,
      'event',
    );
    return sink.text();
  };

  it.each([
    ['the Authorization header', { req: { headers: { authorization: `Bearer ${SECRET}` } } }],
    ['the Cookie header', { req: { headers: { cookie: `session=${SECRET}` } } }],
    ['an API key header', { req: { headers: { 'x-api-key': SECRET } } }],
    ['a Set-Cookie response header', { res: { headers: { 'set-cookie': `a=${SECRET}` } } }],
    ['a password in the request body', { req: { body: { password: SECRET } } }],
    ['a new password in the request body', { req: { body: { newPassword: SECRET } } }],
    ['a password on any object', { user: { password: SECRET } }],
    ['a password hash', { user: { passwordHash: SECRET } }],
    ['a snake_case password hash', { row: { password_hash: SECRET } }],
    ['an access token', { session: { accessToken: SECRET } }],
    ['a refresh token', { session: { refreshToken: SECRET } }],
    ['a generic token', { auth: { token: SECRET } }],
    ['an authorization value', { headers: { authorization: SECRET } }],
    ['a cookie value', { headers: { cookie: SECRET } }],
    ['a secret', { config: { secret: SECRET } }],
    ['the JWT secret of a configuration dump', { env: { JWT_SECRET: SECRET } }],
    ['the database password of a configuration dump', { env: { DB_PASSWORD: SECRET } }],
  ])('hides %s', (_label, payload) => {
    const output = log(payload);

    expect(output).not.toContain(SECRET);
    expect(output).toContain(REDACTED);
  });

  it('leaves harmless fields readable', () => {
    const output = log({ user: { id: 'u-1', password: SECRET }, operation: 'recordTransaction' });

    expect(output).toContain('"operation":"recordTransaction"');
    expect(output).toContain('"id":"u-1"');
  });
});

describe('buildPinoHttpOptions', () => {
  const options = buildPinoHttpOptions({ level: 'info' }) as Options;

  it('uses the configured level and a JSON stdout destination by default', () => {
    expect(options.level).toBe('info');
    expect(Array.isArray(buildPinoHttpOptions({ level: 'info' }))).toBe(false);
  });

  it('returns [options, stream] when a destination is given (how tests capture the output)', () => {
    const sink = capture();

    const result = buildPinoHttpOptions({ level: 'debug', stream: sink.stream });

    expect(Array.isArray(result)).toBe(true);
    expect((result as [Options, unknown])[1]).toBe(sink.stream);
  });

  it('always redacts the sensitive paths', () => {
    expect(options.redact).toEqual({ paths: [...REDACT_PATHS], censor: REDACTED });
  });

  describe('request serializer: no headers, no body, no query string', () => {
    const serialize = options.serializers?.req as (req: object) => Record<string, unknown>;

    it('keeps only id, method, path and remote address', () => {
      const out = serialize({
        id: 'req-1',
        method: 'POST',
        url: '/graphql',
        remoteAddress: '::1',
        headers: { authorization: `Bearer ${SECRET}`, cookie: SECRET },
        body: { password: SECRET },
        query: { token: SECRET },
      });

      expect(out).toEqual({ id: 'req-1', method: 'POST', url: '/graphql', remoteAddress: '::1' });
      expect(JSON.stringify(out)).not.toContain(SECRET);
    });

    it('drops the query string, which may carry a token', () => {
      const out = serialize({ id: 'r', method: 'GET', url: `/graphql?access_token=${SECRET}&x=1` });

      expect(out.url).toBe('/graphql');
      expect(JSON.stringify(out)).not.toContain(SECRET);
    });
  });

  it('serializes the response as its status code only', () => {
    const serialize = options.serializers?.res as (res: object) => unknown;

    expect(serialize({ statusCode: 201, headers: { 'set-cookie': SECRET } })).toEqual({
      statusCode: 201,
    });
  });

  describe('log levels', () => {
    const level = options.customLogLevel as (req: object, res: object, error?: Error) => string;

    it.each([
      [200, 'info'],
      [201, 'info'],
      [302, 'info'],
      [400, 'warn'],
      [401, 'warn'],
      [429, 'warn'],
      [500, 'error'],
      [503, 'error'],
    ])('status %i is logged at %s', (statusCode, expected) => {
      expect(level({}, { statusCode })).toBe(expected);
    });

    it('an error is always logged at error level, whatever the status', () => {
      expect(level({}, { statusCode: 200 }, new Error('boom'))).toBe('error');
    });
  });

  it('does not log the health probe', () => {
    const ignore = (options.autoLogging as { ignore: (req: object) => boolean }).ignore;

    expect(ignore({ url: '/health' })).toBe(true);
    expect(ignore({ url: '/graphql' })).toBe(false);
  });

  it('adds the authenticated user id to the line (undefined for anonymous requests)', () => {
    const props = options.customProps as (req: object) => Record<string, unknown>;

    expect(props({ user: { id: 'user-1' } })).toEqual({ userId: 'user-1' });
    expect(props({})).toEqual({ userId: undefined });
  });

  describe('request id', () => {
    const gen = options.genReqId as (req: object, res: object) => string;

    it('echoes it back in the X-Request-Id response header', () => {
      const setHeader = jest.fn();

      const id = gen({ headers: { 'x-request-id': 'client-req-12345' } }, { setHeader });

      expect(id).toBe('client-req-12345');
      expect(setHeader).toHaveBeenCalledWith('x-request-id', 'client-req-12345');
    });

    it('generates one when the caller sends none', () => {
      const setHeader = jest.fn();

      const id = gen({ headers: {} }, { setHeader });

      expect(id).toMatch(/^[0-9a-f-]{36}$/);
      expect(setHeader).toHaveBeenCalledWith('x-request-id', id);
    });
  });
});

describe('resolveRequestId', () => {
  it.each([
    'abcdefgh',
    'a'.repeat(64),
    '3f0d1b2c-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
    'req.123:abc_DEF-9'.replace(':', '-'),
  ])('keeps a harmless caller-supplied id: %s', (candidate) => {
    expect(resolveRequestId(candidate)).toBe(candidate);
  });

  it.each([
    ['too short', 'abc'],
    ['too long', 'a'.repeat(65)],
    ['with a newline (log injection)', 'abcdefgh\n{"level":"fatal"}'],
    ['with spaces', 'abcd efgh'],
    ['with a quote', 'abcd"efgh'],
    ['empty', ''],
    ['non-ASCII', 'ñandú-request'],
  ])('replaces an id that is %s', (_label, candidate) => {
    const id = resolveRequestId(candidate);

    expect(id).not.toBe(candidate);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('uses the first value of a repeated header and handles a missing one', () => {
    expect(resolveRequestId(['abcdefgh', 'ijklmnop'])).toBe('abcdefgh');
    expect(resolveRequestId(undefined)).toMatch(/^[0-9a-f-]{36}$/);
  });
});
