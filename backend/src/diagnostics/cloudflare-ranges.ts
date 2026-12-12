/**
 * Cloudflare's published IP ranges, copied from https://www.cloudflare.com/ips-v4 and
 * https://www.cloudflare.com/ips-v6 on 2026-12-12.
 *
 * INFORMATIONAL ONLY (temporary proxy diagnostics). Membership in these ranges is NEVER used to decide
 * whom to trust: the text of an X-Forwarded-For entry can be forged, and behind a PaaS the TCP peer of this
 * app is the platform's own proxy, not Cloudflare, so "this request really came from Cloudflare" cannot
 * be verified from here. The lists can go stale; refresh them if the diagnostics are kept for long.
 */
export const CLOUDFLARE_IPV4: readonly string[] = [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
];

export const CLOUDFLARE_IPV6: readonly string[] = [
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
];
