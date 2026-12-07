import { isUserProfile, type Session } from './session';

export type AuthErrorCode =
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_ALREADY_REGISTERED'
  | 'RATE_LIMITED'
  | 'VALIDATION'
  | 'NETWORK'
  | 'SERVER';

export class AuthApiError extends Error {
  constructor(readonly code: AuthErrorCode) {
    super(code);
    this.name = 'AuthApiError';
  }
}

export interface AuthApi {
  login(email: string, password: string): Promise<Session>;
  register(email: string, password: string, fullName: string): Promise<Session>;
}

export interface AuthApiOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
}

const STATUS_TO_CODE: Record<number, AuthErrorCode> = {
  400: 'VALIDATION',
  401: 'INVALID_CREDENTIALS',
  409: 'EMAIL_ALREADY_REGISTERED',
  429: 'RATE_LIMITED',
};

/** REST client for /auth/register and /auth/login. */
export function createAuthApi(options: AuthApiOptions): AuthApi {
  const { baseUrl, fetchImpl = fetch, timeoutMs = 10_000, now = Date.now } = options;

  async function post(path: string, body: Record<string, string>): Promise<Session> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch {
      throw new AuthApiError('NETWORK'); // offline, unreachable host, or timed out
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      throw new AuthApiError(STATUS_TO_CODE[response.status] ?? 'SERVER');
    }
    return toSession(await readJson(response), now());
  }

  return {
    login: (email, password) => post('/auth/login', { email, password }),
    register: (email, password, fullName) => post('/auth/register', { email, password, fullName }),
  };
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new AuthApiError('SERVER');
  }
}

function toSession(body: unknown, now: number): Session {
  if (typeof body === 'object' && body !== null) {
    const { accessToken, expiresIn, user } = body as Record<string, unknown>;
    if (
      typeof accessToken === 'string' &&
      accessToken.length > 0 &&
      typeof expiresIn === 'number' &&
      expiresIn > 0 &&
      isUserProfile(user)
    ) {
      return {
        accessToken,
        expiresAt: now + expiresIn * 1000,
        user: { id: user.id, email: user.email, fullName: user.fullName },
      };
    }
  }
  throw new AuthApiError('SERVER'); // a 2xx that is not a valid session is a server problem
}
