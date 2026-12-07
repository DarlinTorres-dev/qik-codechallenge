import { AuthApiError, createAuthApi } from './auth-api';

const user = { id: 'u1', email: 'ana@example.com', fullName: 'Ana Pérez', createdAt: '2026-01-01' };
const goodBody = { accessToken: 'jwt', tokenType: 'Bearer', expiresIn: 3600, user };

function respond(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => (body === undefined ? Promise.reject(new Error('no body')) : Promise.resolve(body)),
  } as Response;
}

function apiWith(fetchImpl: jest.Mock, timeoutMs = 10_000) {
  return createAuthApi({
    baseUrl: 'http://api.test',
    fetchImpl: fetchImpl as unknown as typeof fetch,
    timeoutMs,
    now: () => 1_000_000,
  });
}

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
  } catch (error) {
    return error instanceof AuthApiError ? error.code : `unexpected: ${String(error)}`;
  }
  return undefined;
}

describe('createAuthApi', () => {
  it('login posts the credentials as JSON and returns a session with its expiry', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(respond(200, goodBody));

    const session = await apiWith(fetchImpl).login('ana@example.com', 'secret-pass');

    expect(session).toEqual({
      accessToken: 'jwt',
      expiresAt: 1_000_000 + 3_600_000,
      user: { id: 'u1', email: 'ana@example.com', fullName: 'Ana Pérez' },
    });
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/auth/login');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({
      email: 'ana@example.com',
      password: 'secret-pass',
    });
  });

  it('register posts the name too', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(respond(201, goodBody));

    await apiWith(fetchImpl).register('ana@example.com', 'secret-pass', 'Ana Pérez');

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/auth/register');
    expect(JSON.parse(init.body as string)).toEqual({
      email: 'ana@example.com',
      password: 'secret-pass',
      fullName: 'Ana Pérez',
    });
  });

  it.each([
    [401, 'INVALID_CREDENTIALS'],
    [409, 'EMAIL_ALREADY_REGISTERED'],
    [429, 'RATE_LIMITED'],
    [400, 'VALIDATION'],
    [500, 'SERVER'],
    [503, 'SERVER'],
    [418, 'SERVER'],
  ])('maps HTTP %i to %s', async (status, code) => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValue(respond(status, { message: 'whatever the server says' }));

    expect(await codeOf(apiWith(fetchImpl).login('a@b.co', 'x'))).toBe(code);
  });

  it('reports NETWORK when the server cannot be reached', async () => {
    const fetchImpl = jest.fn().mockRejectedValue(new TypeError('Network request failed'));

    expect(await codeOf(apiWith(fetchImpl).login('a@b.co', 'x'))).toBe('NETWORK');
  });

  it('gives up after the timeout instead of waiting forever', async () => {
    const fetchImpl = jest.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );

    expect(await codeOf(apiWith(fetchImpl as unknown as jest.Mock, 50).login('a@b.co', 'x'))).toBe(
      'NETWORK',
    );
  });

  it.each([
    ['a body that is not JSON', undefined],
    ['an empty object', {}],
    ['no token', { ...goodBody, accessToken: undefined }],
    ['a zero lifetime', { ...goodBody, expiresIn: 0 }],
    ['a string lifetime', { ...goodBody, expiresIn: '3600' }],
    ['no user', { ...goodBody, user: undefined }],
  ])('treats a 200 with %s as a server problem, never as a session', async (_label, body) => {
    const fetchImpl = jest.fn().mockResolvedValue(respond(200, body));

    expect(await codeOf(apiWith(fetchImpl).login('a@b.co', 'x'))).toBe('SERVER');
  });

  it('does not copy unexpected fields of the response into the session', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValue(respond(200, { ...goodBody, user: { ...user, passwordHash: 'leak' } }));

    const session = await apiWith(fetchImpl).login('ana@example.com', 'x');

    expect(JSON.stringify(session)).not.toContain('leak');
  });
});
