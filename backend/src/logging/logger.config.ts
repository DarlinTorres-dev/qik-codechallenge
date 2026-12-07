import { randomUUID } from 'node:crypto';
import type { DestinationStream } from 'pino';
import type { Options } from 'pino-http';
import type { AuthenticatedRequest } from '../common/auth/authenticated-request';

export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';

/**
 * Anything logged under these paths is replaced by the censor. The request logger below never
 * emits headers or bodies at all, so this is defense in depth: it protects every other log line
 * that might ever carry a request, a user object or a configuration dump.
 * (pino redaction: `*` matches one level.)
 */
export const REDACT_PATHS: readonly string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  'req.body.password',
  'req.body.currentPassword',
  'req.body.newPassword',
  '*.password',
  '*.passwordHash',
  '*.password_hash',
  '*.accessToken',
  '*.refreshToken',
  '*.token',
  '*.authorization',
  '*.cookie',
  '*.secret',
  '*.JWT_SECRET',
  '*.DB_PASSWORD',
];

export const REDACTED = '[REDACTED]';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,64}$/;

/**
 * Keeps a caller-supplied X-Request-Id only if it is harmless (short, plain characters), so it
 * cannot be used to inject newlines or huge values into the logs; otherwise generates one.
 */
export function resolveRequestId(header: string | string[] | undefined): string {
  const candidate = Array.isArray(header) ? header[0] : header;
  return candidate !== undefined && REQUEST_ID_PATTERN.test(candidate) ? candidate : randomUUID();
}

interface SerializableRequest {
  id?: unknown;
  method?: string;
  url?: string;
  remoteAddress?: string;
}

export function buildPinoHttpOptions(settings: {
  level: LogLevel;
  stream?: DestinationStream;
}): Options | [Options, DestinationStream] {
  const options: Options = {
    level: settings.level,
    redact: { paths: [...REDACT_PATHS], censor: REDACTED },
    genReqId: (req, res) => {
      const id = resolveRequestId(req.headers['x-request-id']);
      res.setHeader('x-request-id', id); // lets the caller quote it when reporting a problem
      return id;
    },
    // The authenticated user, once the JWT guard has set it (read when the response finishes).
    customProps: (req) => ({ userId: (req as AuthenticatedRequest).user?.id }),
    customLogLevel: (_req, res, error) =>
      error || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
    autoLogging: { ignore: (req) => req.url === '/health' }, // probes would drown real traffic
    serializers: {
      // Only what is needed to follow a request: no headers, no body, no query string
      // (a token in a URL must not reach the logs).
      req: (req: SerializableRequest) => ({
        id: req.id,
        method: req.method,
        url: req.url?.split('?')[0],
        remoteAddress: req.remoteAddress,
      }),
      res: (res: { statusCode?: number }) => ({ statusCode: res.statusCode }),
    },
  };
  return settings.stream ? [options, settings.stream] : options;
}
