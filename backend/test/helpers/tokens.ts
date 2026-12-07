import { createHmac } from 'node:crypto';

const b64 = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');

interface ForgeOptions {
  alg?: 'HS256' | 'HS512' | 'none';
  secret?: string;
  payload?: Record<string, unknown>;
}

/**
 * Builds a JWT by hand so tests can produce tokens the real issuer never would:
 * wrong algorithm, `alg: none`, foreign signature, expired, missing `sub`...
 */
export function forgeToken({
  alg = 'HS256',
  secret = process.env.JWT_SECRET ?? '',
  payload = {},
}: ForgeOptions): string {
  const unsigned = `${b64({ alg, typ: 'JWT' })}.${b64(payload)}`;
  if (alg === 'none') {
    return `${unsigned}.`;
  }
  const hmac = alg === 'HS256' ? 'sha256' : 'sha512';
  return `${unsigned}.${createHmac(hmac, secret).update(unsigned).digest('base64url')}`;
}

export const nowInSeconds = (): number => Math.floor(Date.now() / 1000);

export function decodeJwt(token: string): {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
} {
  const [header, payload] = token.split('.');
  const parse = (part: string | undefined): Record<string, unknown> =>
    JSON.parse(Buffer.from(part ?? '', 'base64url').toString()) as Record<string, unknown>;
  return { header: parse(header), payload: parse(payload) };
}
