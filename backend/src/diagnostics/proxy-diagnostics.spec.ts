import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import {
  buildProxyReport,
  createLabeler,
  createProxyDiagnosticsHandler,
  describeAddress,
  DIAGNOSTICS_WINDOW_SECONDS,
  isAuthorized,
  normalizeAddress,
  type RequestSnapshot,
} from './proxy-diagnostics';

const KEY = Buffer.alloc(32, 7);
const label = createLabeler(KEY);
const TOKEN = 'unit-test-diagnostics-secret-0123456789abcdef';

const snapshot = (overrides: Partial<RequestSnapshot> = {}): RequestSnapshot => ({
  socketAddress: '10.20.30.40',
  socketEncrypted: false,
  forwardedFor: '203.0.113.5, 104.16.0.9, 10.1.2.3',
  forwardedProto: 'https',
  expressIp: '104.16.0.9',
  expressIps: ['10.1.2.3'],
  protocol: 'https',
  secure: true,
  trustProxySetting: 2,
  cfConnectingIp: undefined,
  trueClientIp: undefined,
  xRealIp: undefined,
  expectIp: undefined,
  commit: '705539251fe33b572146c18095da62df6fe49cf6',
  ...overrides,
});

describe('normalizeAddress', () => {
  it('gives the same host the same value however it is written', () => {
    expect(normalizeAddress('::ffff:203.0.113.5').value).toBe('203.0.113.5');
    expect(normalizeAddress('203.0.113.5:4433').value).toBe('203.0.113.5');
    expect(normalizeAddress('[2001:DB8::1]').value).toBe('2001:db8::1');
    expect(normalizeAddress(' 203.0.113.5 ').value).toBe('203.0.113.5');
  });

  it('does not treat junk as an address', () => {
    expect(normalizeAddress('unknown').family).toBeNull();
    expect(normalizeAddress('x'.repeat(200)).value).toHaveLength(64);
  });
});

describe('createLabeler', () => {
  it('is deterministic for one key, 8 hex characters, and does not contain the address', () => {
    const value = label('203.0.113.5');

    expect(value).toBe(label('203.0.113.5'));
    expect(value).toMatch(/^[0-9a-f]{8}$/);
    expect(value).not.toContain('203');
  });

  it('differs between addresses and between keys (labels cannot be compared across restarts)', () => {
    expect(label('203.0.113.5')).not.toBe(label('203.0.113.6'));
    expect(createLabeler(Buffer.alloc(32, 9))('203.0.113.5')).not.toBe(label('203.0.113.5'));
  });
});

describe('describeAddress', () => {
  it.each([
    ['10.1.2.3', 'private'],
    ['172.16.5.5', 'private'],
    ['192.168.0.9', 'private'],
    ['127.0.0.1', 'loopback'],
    ['100.64.1.1', 'cgnat'],
    ['169.254.1.1', 'link-local'],
    ['8.8.8.8', 'public'],
    ['::1', 'loopback'],
    ['fd00::1', 'private'],
    ['fe80::1', 'link-local'],
    ['2001:db8::1', 'public'],
  ])('classifies %s as %s', (address, scope) => {
    expect(describeAddress(address, label).scope).toBe(scope);
  });

  it('flags published Cloudflare ranges, informationally, and nothing else', () => {
    expect(describeAddress('104.16.0.1', label).inCloudflareRange).toBe(true);
    expect(describeAddress('172.64.1.1', label).inCloudflareRange).toBe(true);
    expect(describeAddress('2606:4700::1', label).inCloudflareRange).toBe(true);
    expect(describeAddress('8.8.8.8', label).inCloudflareRange).toBe(false);
    expect(describeAddress('2001:db8::1', label).inCloudflareRange).toBe(false);
    expect(describeAddress('not-an-ip', label)).toMatchObject({
      kind: 'other',
      inCloudflareRange: false,
    });
  });
});

describe('buildProxyReport', () => {
  it('lists the chain from the socket to the left-most X-Forwarded-For entry', () => {
    const report = buildProxyReport(snapshot(), label, 120);

    expect(report.forwardedFor).toEqual({ entryCount: 3, truncated: false });
    expect(report.chain.map((entry) => entry.position)).toEqual([0, 1, 2, 3]);
    expect(report.chain[0].label).toBe(label('10.20.30.40')); // the socket
    expect(report.chain[1].label).toBe(label('10.1.2.3')); // right-most entry: closest to the app
    expect(report.chain[3].label).toBe(label('203.0.113.5')); // left-most entry
    expect(report.chain[2].inCloudflareRange).toBe(true);
  });

  it('never contains an address, a token or a full header: only counts, kinds and labels', () => {
    const json = JSON.stringify(
      buildProxyReport(
        snapshot({
          cfConnectingIp: '203.0.113.5',
          trueClientIp: '198.51.100.9',
          xRealIp: '192.0.2.77',
          expectIp: '203.0.113.5',
        }),
        label,
        10,
      ),
    );

    for (const raw of [
      '10.20.30.40',
      '203.0.113.5',
      '104.16.0.9',
      '10.1.2.3',
      '198.51.100.9',
      '192.0.2.77',
    ]) {
      expect(json).not.toContain(raw);
    }
    expect(json).not.toContain(TOKEN);
  });

  it('returns only the first 7 characters of the commit and the uptime window', () => {
    const report = buildProxyReport(snapshot(), label, 600);

    expect(report.commit).toBe('7055392');
    expect(report.uptimeSeconds).toBe(600);
    expect(report.expiresInSeconds).toBe(DIAGNOSTICS_WINDOW_SECONDS - 600);
    expect(buildProxyReport(snapshot({ commit: undefined }), label, 1).commit).toBeNull();
  });

  it('reports the Express view: trust proxy setting, ip, ips, protocol', () => {
    const report = buildProxyReport(snapshot(), label, 1);

    expect(report.express).toMatchObject({
      trustProxySetting: 2,
      ip: label('104.16.0.9'),
      ipsCount: 1,
      ips: [label('10.1.2.3')],
      protocol: 'https',
      secure: true,
      forwardedProto: 'https',
    });
    expect(report.socket).toEqual({ encrypted: false });
  });

  it('never trusts CF-Connecting-IP, True-Client-IP or X-Real-IP, even when they match a hop', () => {
    const report = buildProxyReport(
      snapshot({ cfConnectingIp: '203.0.113.5', trueClientIp: '203.0.113.5', xRealIp: '10.1.2.3' }),
      label,
      1,
    );

    for (const name of ['cf-connecting-ip', 'true-client-ip', 'x-real-ip'] as const) {
      expect(report.untrustedClientHeaders[name]).toMatchObject({ present: true, trusted: false });
    }
    // The match is only informational: it does not turn into a verdict anywhere in the report.
    expect(report.untrustedClientHeaders['cf-connecting-ip']).toMatchObject({
      informationalMatchesPositions: [3],
    });
    expect(JSON.stringify(report)).not.toMatch(/"trusted":true/);
    expect(report.untrustedClientHeaders['x-real-ip']).toMatchObject({
      informationalMatchesPositions: [1],
    });
  });

  it('reports absent client headers as present:false and still untrusted', () => {
    expect(
      buildProxyReport(snapshot(), label, 1).untrustedClientHeaders['cf-connecting-ip'],
    ).toEqual({
      present: false,
      trusted: false,
    });
  });

  it('matches the address the caller expects against the chain, without echoing it', () => {
    const report = buildProxyReport(snapshot({ expectIp: '203.0.113.5' }), label, 1);

    expect(report.expected).toEqual({ provided: true, valid: true, matchesPositions: [3] });
    expect(buildProxyReport(snapshot({ expectIp: '198.51.100.1' }), label, 1).expected).toEqual({
      provided: true,
      valid: true,
      matchesPositions: [],
    });
    expect(buildProxyReport(snapshot({ expectIp: 'garbage' }), label, 1).expected).toEqual({
      provided: true,
      valid: false,
      matchesPositions: [],
    });
    expect(buildProxyReport(snapshot(), label, 1).expected).toEqual({ provided: false });
  });

  it('accepts several X-Forwarded-For header lines and caps very long chains', () => {
    const report = buildProxyReport(
      snapshot({ forwardedFor: ['203.0.113.1', '203.0.113.2, 203.0.113.3'] }),
      label,
      1,
    );
    expect(report.forwardedFor.entryCount).toBe(3);

    const long = Array.from({ length: 30 }, (_, i) => `203.0.113.${i}`).join(',');
    const capped = buildProxyReport(snapshot({ forwardedFor: long }), label, 1);
    expect(capped.forwardedFor).toEqual({ entryCount: 30, truncated: true });
    expect(capped.chain).toHaveLength(21); // the socket + 20 entries
  });

  it('copes with no X-Forwarded-For at all', () => {
    const report = buildProxyReport(
      snapshot({ forwardedFor: undefined, forwardedProto: undefined }),
      label,
      1,
    );

    expect(report.forwardedFor.entryCount).toBe(0);
    expect(report.chain).toHaveLength(1);
    expect(report.express.forwardedProto).toBeNull();
  });
});

describe('isAuthorized', () => {
  const digest = createHash('sha256').update(TOKEN).digest();

  it('accepts exactly the secret', () => {
    expect(isAuthorized(TOKEN, digest)).toBe(true);
  });

  it.each([
    ['a wrong value', 'not-the-secret'],
    ['an empty value', ''],
    ['the secret plus a character', `${TOKEN}x`],
    ['a prefix of the secret', TOKEN.slice(0, -1)],
    ['a missing header', undefined],
    ['a repeated header', [TOKEN, TOKEN]],
  ])('rejects %s without throwing', (_name, provided) => {
    expect(isAuthorized(provided, digest)).toBe(false);
  });
});

describe('createProxyDiagnosticsHandler', () => {
  const run = (
    headers: Record<string, string>,
    options: { method?: string; uptime?: number } = {},
  ) => {
    const handler = createProxyDiagnosticsHandler({
      token: TOKEN,
      commit: '705539251fe33b572146c18095da62df6fe49cf6',
      uptimeSeconds: () => options.uptime ?? 5,
      labelKey: KEY,
    });
    const json = jest.fn<void, [unknown]>();
    const setHeader = jest.fn();
    const next = jest.fn();
    const req = {
      method: options.method ?? 'GET',
      headers,
      socket: { remoteAddress: '10.20.30.40' },
      ip: '104.16.0.9',
      ips: ['10.1.2.3'],
      protocol: 'https',
      secure: true,
      app: { get: () => 2 },
    } as unknown as Request;

    handler(req, { json, setHeader } as unknown as Response, next as NextFunction);
    return { json, setHeader, next };
  };

  it('answers with the report (never cached) when the secret is right', () => {
    const { json, setHeader, next } = run({
      'x-diag-token': TOKEN,
      'x-forwarded-for': '203.0.113.5, 10.1.2.3',
    });

    expect(next).not.toHaveBeenCalled();
    expect(setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(json).toHaveBeenCalledTimes(1);
    const [firstCall] = json.mock.calls;
    const body = firstCall[0] as {
      express: { trustProxySetting: number };
      commit: string;
    };
    expect(body.express.trustProxySetting).toBe(2);
    expect(body.commit).toBe('7055392');
    expect(JSON.stringify(body)).not.toContain(TOKEN);
  });

  it.each([
    ['no secret header', {}, {}],
    ['a wrong secret', { 'x-diag-token': 'wrong' }, {}],
    ['a non-GET method', { 'x-diag-token': TOKEN }, { method: 'POST' }],
    [
      'an expired window (60 minutes after start)',
      { 'x-diag-token': TOKEN },
      { uptime: DIAGNOSTICS_WINDOW_SECONDS },
    ],
  ])('falls through to the normal 404 on %s', (_name, headers, options) => {
    const { json, next } = run(headers, options);

    expect(json).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('is still open just before the window closes', () => {
    const { json } = run({ 'x-diag-token': TOKEN }, { uptime: DIAGNOSTICS_WINDOW_SECONDS - 1 });

    expect(json).toHaveBeenCalledTimes(1);
  });
});
