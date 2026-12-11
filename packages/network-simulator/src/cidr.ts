/** IPv4 / CIDR utilities. All addresses are handled as unsigned 32-bit integers. */

import type { CloudProvider } from './model';

export interface Cidr {
  network: number;
  prefix: number;
}

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export function isValidIp(ip: string): boolean {
  const m = IPV4_RE.exec(ip.trim());
  if (!m) return false;
  return m.slice(1).every((o) => Number(o) <= 255 && String(Number(o)) === o);
}

export function ipToInt(ip: string): number {
  if (!isValidIp(ip)) throw new Error(`Invalid IPv4 address: ${ip}`);
  return ip
    .trim()
    .split('.')
    .reduce((acc, o) => ((acc << 8) | Number(o)) >>> 0, 0);
}

export function intToIp(n: number): string {
  return [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');
}

export function maskOf(prefix: number): number {
  return prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
}

/**
 * Parse "a.b.c.d/n". When strict, host bits must be zero (as every cloud API requires).
 */
export function parseCidr(s: string, strict = true): Cidr {
  const [ip, p, extra] = s.trim().split('/');
  if (extra !== undefined || p === undefined || !/^\d{1,2}$/.test(p)) throw new Error(`Invalid CIDR: ${s}`);
  const prefix = Number(p);
  if (prefix < 0 || prefix > 32) throw new Error(`Invalid prefix length in ${s}`);
  const addr = ipToInt(ip);
  const network = (addr & maskOf(prefix)) >>> 0;
  if (strict && network !== addr) {
    throw new Error(`CIDR ${s} has host bits set; did you mean ${intToIp(network)}/${prefix}?`);
  }
  return { network, prefix };
}

export function isValidCidr(s: string, strict = true): boolean {
  try {
    parseCidr(s, strict);
    return true;
  } catch {
    return false;
  }
}

export function formatCidr(c: Cidr): string {
  return `${intToIp(c.network)}/${c.prefix}`;
}

export function cidrContainsIp(cidr: string | Cidr, ip: string | number): boolean {
  const c = typeof cidr === 'string' ? parseCidr(cidr, false) : cidr;
  const n = typeof ip === 'number' ? ip : ipToInt(ip);
  return ((n & maskOf(c.prefix)) >>> 0) === c.network;
}

export function cidrContainsCidr(outer: string, inner: string): boolean {
  const o = parseCidr(outer, false);
  const i = parseCidr(inner, false);
  return i.prefix >= o.prefix && cidrContainsIp(o, i.network);
}

export function cidrOverlaps(a: string, b: string): boolean {
  const x = parseCidr(a, false);
  const y = parseCidr(b, false);
  const p = Math.min(x.prefix, y.prefix);
  return ((x.network & maskOf(p)) >>> 0) === ((y.network & maskOf(p)) >>> 0);
}

export function cidrSize(prefix: number): number {
  return 2 ** (32 - prefix);
}

export function firstIp(cidr: string): string {
  return intToIp(parseCidr(cidr, false).network);
}

export function lastIp(cidr: string): string {
  const c = parseCidr(cidr, false);
  return intToIp((c.network + cidrSize(c.prefix) - 1) >>> 0);
}

export function nthIp(cidr: string, n: number): string {
  const c = parseCidr(cidr, false);
  if (n < 0 || n >= cidrSize(c.prefix)) throw new Error(`Offset ${n} outside ${cidr}`);
  return intToIp((c.network + n) >>> 0);
}

/**
 * Addresses each platform reserves inside a subnet (documented behaviour, simplified):
 * - AWS: network, +1 VPC router, +2 DNS, +3 reserved, broadcast  => 5
 * - Azure: network, +1 gateway, +2/+3 DNS, broadcast              => 5
 * - GCP: network, +1 gateway, second-to-last, broadcast           => 4
 * - OCI: network, +1 gateway, broadcast                           => 3
 * - Kube-OVN (onprem): network, gateway (.1 by default), broadcast => 3
 */
export function reservedOffsets(provider: CloudProvider, prefix: number): number[] {
  const last = cidrSize(prefix) - 1;
  switch (provider) {
    case 'aws':
      return [0, 1, 2, 3, last];
    case 'azure':
      return [0, 1, 2, 3, last];
    case 'gcp':
      return [0, 1, last - 1, last];
    case 'oci':
    case 'onprem':
    default:
      return [0, 1, last];
  }
}

export function usableHostCount(cidr: string, provider: CloudProvider): number {
  const c = parseCidr(cidr, false);
  return Math.max(0, cidrSize(c.prefix) - reservedOffsets(provider, c.prefix).length);
}

export function isReservedIp(cidr: string, ip: string, provider: CloudProvider): boolean {
  const c = parseCidr(cidr, false);
  const off = ipToInt(ip) - c.network;
  return reservedOffsets(provider, c.prefix).includes(off);
}

/** RFC 1918 + CGNAT + link-local: not routable on the public Internet. */
export function isPrivateIp(ip: string): boolean {
  return ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10', '169.254.0.0/16'].some((c) =>
    cidrContainsIp(c, ip),
  );
}

/** Split a CIDR into equally sized child subnets of `newPrefix`. */
export function splitCidr(cidr: string, newPrefix: number): string[] {
  const c = parseCidr(cidr);
  if (newPrefix < c.prefix || newPrefix > 32) throw new Error(`Cannot split /${c.prefix} into /${newPrefix}`);
  const count = 2 ** (newPrefix - c.prefix);
  if (count > 4096) throw new Error('Too many subnets requested');
  const step = cidrSize(newPrefix);
  return Array.from({ length: count }, (_, i) => `${intToIp((c.network + i * step) >>> 0)}/${newPrefix}`);
}
