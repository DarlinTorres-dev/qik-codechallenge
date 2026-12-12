import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { BlockList, isIP } from 'node:net';
import type { NextFunction, Request, Response } from 'express';
import { CLOUDFLARE_IPV4, CLOUDFLARE_IPV6 } from './cloudflare-ranges';

/**
 * TEMPORARY proxy-chain diagnostics (remove once TRUST_PROXY is settled).
 *
 * Purpose: find out how many proxies sit in front of the app on a PaaS, i.e. which TRUST_PROXY value
 * makes `req.ip` the real client. The app cannot read the platform's logs, so the measurement comes back
 * in the HTTP response of one protected endpoint.
 *
 * Privacy: no address is ever returned, logged or stored in full. Every address is replaced by a short label
 * (HMAC-SHA256 with a random key that lives only in this process's memory): labels from the same run can be
 * compared for equality (is this hop the same on every request?), but cannot be reversed or compared across
 * restarts. No full header, token or body is returned either, only counts, kinds and labels.
 *
 * Safety: off by default; needs a secret header; answers exactly like a missing route otherwise; and switches
 * itself off DIAGNOSTICS_WINDOW_SECONDS after the process started. It does not touch the rate limiters.
 */

export const DIAGNOSTICS_PATH = '/__diag/proxy';
export const DIAGNOSTICS_WINDOW_SECONDS = 60 * 60;
export const TOKEN_HEADER = 'x-diag-token';
export const EXPECT_IP_HEADER = 'x-diag-expect-ip';
const MAX_CHAIN_ENTRIES = 20;

type Family = 'ipv4' | 'ipv6';
export type Scope = 'loopback' | 'private' | 'cgnat' | 'link-local' | 'public' | 'unknown';
export type Labeler = (value: string) => string;

// --- address helpers ---------------------------------------------------------------------------------------------

function listOf(ranges: readonly string[], family: Family): BlockList {
  const list = new BlockList();
  for (const range of ranges) {
    const [base, prefix] = range.split('/');
    list.addSubnet(base, Number(prefix), family);
  }
  return list;
}

const CLOUDFLARE: Record<Family, BlockList> = {
  ipv4: listOf(CLOUDFLARE_IPV4, 'ipv4'),
  ipv6: listOf(CLOUDFLARE_IPV6, 'ipv6'),
};

const SCOPE_LISTS: ReadonlyArray<readonly [Scope, Record<Family, BlockList>]> = [
  ['loopback', { ipv4: listOf(['127.0.0.0/8'], 'ipv4'), ipv6: listOf(['::1/128'], 'ipv6') }],
  [
    'private',
    {
      ipv4: listOf(['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'], 'ipv4'),
      ipv6: listOf(['fc00::/7'], 'ipv6'),
    },
  ],
  ['cgnat', { ipv4: listOf(['100.64.0.0/10'], 'ipv4'), ipv6: listOf([], 'ipv6') }],
  ['link-local', { ipv4: listOf(['169.254.0.0/16'], 'ipv4'), ipv6: listOf(['fe80::/10'], 'ipv6') }],
];

/** Strips brackets, an IPv4 port and the IPv4-mapped IPv6 prefix, so the same host gets the same label. */
export function normalizeAddress(raw: string): { value: string; family: Family | null } {
  let text = raw.trim();
  if (text.startsWith('[')) {
    const end = text.indexOf(']');
    if (end > 0) {
      text = text.slice(1, end);
    }
  } else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(text)) {
    text = text.slice(0, text.lastIndexOf(':'));
  }
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(text);
  if (mapped) {
    text = mapped[1];
  }
  const version = isIP(text);
  if (version === 4) {
    return { value: text, family: 'ipv4' };
  }
  if (version === 6) {
    return { value: text.toLowerCase(), family: 'ipv6' };
  }
  return { value: text.slice(0, 64), family: null };
}

export function createLabeler(key: Buffer): Labeler {
  return (value) => createHmac('sha256', key).update(value).digest('hex').slice(0, 8);
}

export interface AddressDescription {
  kind: Family | 'other';
  scope: Scope;
  /** Informational: the text of the address falls inside a published Cloudflare range. NOT proof of anything. */
  inCloudflareRange: boolean;
  label: string;
}

export function describeAddress(raw: string, label: Labeler): AddressDescription {
  const { value, family } = normalizeAddress(raw);
  if (family === null) {
    return { kind: 'other', scope: 'unknown', inCloudflareRange: false, label: label(value) };
  }
  const scope =
    SCOPE_LISTS.find(([, lists]) => lists[family].check(value, family))?.[0] ?? 'public';
  return {
    kind: family,
    scope,
    inCloudflareRange: CLOUDFLARE[family].check(value, family),
    label: label(value),
  };
}

// --- the report --------------------------------------------------------------------------------------------------

/** Everything the report needs from a request, as plain values (so it can be unit-tested without Express). */
export interface RequestSnapshot {
  socketAddress: string | undefined;
  socketEncrypted: boolean;
  forwardedFor: string | string[] | undefined;
  forwardedProto: string | string[] | undefined;
  expressIp: string | undefined;
  expressIps: string[];
  protocol: string;
  secure: boolean;
  trustProxySetting: unknown;
  cfConnectingIp: string | undefined;
  trueClientIp: string | undefined;
  xRealIp: string | undefined;
  expectIp: string | undefined;
  commit: string | undefined;
}

export interface ChainEntry extends AddressDescription {
  /** 0 = the TCP peer of this app; 1 = the X-Forwarded-For entry closest to it; and so on to the left. */
  position: number;
}

export function buildProxyReport(snapshot: RequestSnapshot, label: Labeler, uptimeSeconds: number) {
  const joined = Array.isArray(snapshot.forwardedFor)
    ? snapshot.forwardedFor.join(',')
    : (snapshot.forwardedFor ?? '');
  const entries = joined
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const fromTheRight = [...entries].reverse().slice(0, MAX_CHAIN_ENTRIES);

  const chain: ChainEntry[] = [snapshot.socketAddress ?? '', ...fromTheRight].map(
    (raw, position) => ({
      position,
      ...describeAddress(raw, label),
    }),
  );
  const positionsOf = (raw: string): number[] => {
    const wanted = label(normalizeAddress(raw).value);
    return chain.filter((entry) => entry.label === wanted).map((entry) => entry.position);
  };

  // A header whose value an HTTP client can forge unless something upstream overwrites it. It CANNOT be
  // verified here that the request really went through Cloudflare (the TCP peer is the platform's proxy and
  // XFF text is forgeable), so these are always reported as untrusted and never drive any conclusion.
  const untrusted = (value: string | undefined) =>
    value === undefined
      ? { present: false, trusted: false as const }
      : {
          present: true,
          trusted: false as const,
          label: label(normalizeAddress(value).value),
          informationalMatchesPositions: positionsOf(value),
        };

  const forwardedProto = String(
    Array.isArray(snapshot.forwardedProto)
      ? snapshot.forwardedProto[0]
      : (snapshot.forwardedProto ?? ''),
  ).toLowerCase();
  const setting = snapshot.trustProxySetting;

  const expected =
    snapshot.expectIp === undefined
      ? { provided: false as const }
      : normalizeAddress(snapshot.expectIp).family === null
        ? { provided: true as const, valid: false, matchesPositions: [] as number[] }
        : {
            provided: true as const,
            valid: true,
            matchesPositions: positionsOf(snapshot.expectIp),
          };

  return {
    commit: snapshot.commit ? snapshot.commit.slice(0, 7) : null,
    uptimeSeconds: Math.round(uptimeSeconds),
    expiresInSeconds: Math.max(0, Math.round(DIAGNOSTICS_WINDOW_SECONDS - uptimeSeconds)),
    express: {
      trustProxySetting:
        typeof setting === 'number' || typeof setting === 'boolean' ? setting : typeof setting,
      ip: snapshot.expressIp ? label(normalizeAddress(snapshot.expressIp).value) : null,
      ipsCount: snapshot.expressIps.length,
      ips: snapshot.expressIps.map((ip) => label(normalizeAddress(ip).value)),
      protocol: snapshot.protocol,
      secure: snapshot.secure,
      forwardedProto: ['http', 'https'].includes(forwardedProto)
        ? forwardedProto
        : forwardedProto === ''
          ? null
          : 'other',
    },
    socket: { encrypted: snapshot.socketEncrypted },
    forwardedFor: { entryCount: entries.length, truncated: entries.length > MAX_CHAIN_ENTRIES },
    chain,
    expected,
    untrustedClientHeaders: {
      'cf-connecting-ip': untrusted(snapshot.cfConnectingIp),
      'true-client-ip': untrusted(snapshot.trueClientIp),
      'x-real-ip': untrusted(snapshot.xRealIp),
    },
  };
}

// --- the endpoint ------------------------------------------------------------------------------------------------

const sha256 = (value: string): Buffer => createHash('sha256').update(value).digest();

/**
 * Constant-time check of the secret header. Both sides are hashed first, so the comparison works on equal-length
 * buffers (no length leak) and `timingSafeEqual` never throws. Anything that is not a single string fails.
 */
export function isAuthorized(
  provided: string | string[] | undefined,
  expectedDigest: Buffer,
): boolean {
  if (typeof provided !== 'string') {
    return false;
  }
  return timingSafeEqual(sha256(provided), expectedDigest);
}

export interface ProxyDiagnosticsOptions {
  /** The secret the caller must send in the X-Diag-Token header. Never returned, never logged. */
  token: string;
  /** Platform commit (RENDER_GIT_COMMIT); only its first 7 characters are ever returned. */
  commit?: string;
  /** Injectable for tests; defaults to the process uptime. */
  uptimeSeconds?: () => number;
  /** Injectable for tests; defaults to a random key generated now. */
  labelKey?: Buffer;
}

const first = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

/**
 * Express middleware for GET DIAGNOSTICS_PATH. Wrong method, missing or wrong token, or an expired window all
 * fall through to the normal router, so the response is the same 404 as for a route that does not exist.
 */
export function createProxyDiagnosticsHandler(options: ProxyDiagnosticsOptions) {
  const tokenDigest = sha256(options.token);
  const label = createLabeler(options.labelKey ?? randomBytes(32));
  const uptime = options.uptimeSeconds ?? (() => process.uptime());

  return (req: Request, res: Response, next: NextFunction): void => {
    const seconds = uptime();
    if (
      req.method !== 'GET' ||
      seconds >= DIAGNOSTICS_WINDOW_SECONDS ||
      !isAuthorized(req.headers[TOKEN_HEADER], tokenDigest)
    ) {
      next();
      return;
    }

    const snapshot: RequestSnapshot = {
      socketAddress: req.socket.remoteAddress,
      socketEncrypted: Boolean((req.socket as { encrypted?: boolean }).encrypted),
      forwardedFor: req.headers['x-forwarded-for'],
      forwardedProto: req.headers['x-forwarded-proto'],
      expressIp: req.ip,
      expressIps: req.ips ?? [],
      protocol: req.protocol,
      secure: req.secure,
      trustProxySetting: req.app.get('trust proxy'),
      cfConnectingIp: first(req.headers['cf-connecting-ip']),
      trueClientIp: first(req.headers['true-client-ip']),
      xRealIp: first(req.headers['x-real-ip']),
      expectIp: first(req.headers[EXPECT_IP_HEADER]),
      commit: options.commit,
    };
    res.setHeader('Cache-Control', 'no-store');
    res.json(buildProxyReport(snapshot, label, seconds));
  };
}
