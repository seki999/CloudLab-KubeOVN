import { cidrContainsIp, cidrOverlaps, intToIp, ipToInt, isReservedIp, isValidCidr, parseCidr, splitCidr } from '@cloudlab/network-simulator';
import type { Gateway, Route, Topology } from '@cloudlab/network-simulator';

export function vpcName(t: Topology, id: string): string {
  return t.vpcs.find((v) => v.id === id)?.name ?? id;
}
export function subnetName(t: Topology, id: string): string {
  return t.subnets.find((s) => s.id === id)?.name ?? id;
}
export function gatewayName(t: Topology, id?: string): string {
  return id ? (t.gateways.find((g) => g.id === id)?.name ?? `${id} (missing)`) : '';
}
export function providerOfSubnet(t: Topology, subnetId: string) {
  const s = t.subnets.find((x) => x.id === subnetId);
  return t.vpcs.find((v) => v.id === s?.vpcId)?.provider ?? 'onprem';
}

export function describeTarget(t: Topology, r: Route): string {
  switch (r.target.type) {
    case 'local':
      return 'local';
    case 'blackhole':
      return 'blackhole';
    case 'vpc':
      return `attachment → ${vpcName(t, r.target.id ?? '')}`;
    case 'gateway': {
      const g = t.gateways.find((x) => x.id === r.target.id);
      return g ? `${g.type.toUpperCase()} ${g.name}` : `${r.target.id} (missing → blackhole)`;
    }
  }
}

/** First /24 inside the VPC that does not overlap any existing subnet. */
export function nextFreeSubnet(t: Topology, vpcId: string, prefix = 24): string | null {
  const vpc = t.vpcs.find((v) => v.id === vpcId);
  if (!vpc || !isValidCidr(vpc.cidr)) return null;
  const vp = parseCidr(vpc.cidr).prefix;
  if (prefix < vp) return null;
  const used = t.subnets.filter((s) => s.vpcId === vpcId && isValidCidr(s.cidr, false)).map((s) => s.cidr);
  const candidates = prefix - vp > 10 ? splitCidr(vpc.cidr, vp + 10).map((c) => `${c.split('/')[0]}/${prefix}`) : splitCidr(vpc.cidr, prefix);
  return candidates.slice(1).concat(candidates.slice(0, 1)).find((c) => !used.some((u) => cidrOverlaps(u, c))) ?? null;
}

/** Next unused, non-reserved host address in a subnet (starting at .10 for readability). */
export function nextFreeIp(t: Topology, subnetId: string): string | null {
  const s = t.subnets.find((x) => x.id === subnetId);
  const vpc = t.vpcs.find((v) => v.id === s?.vpcId);
  if (!s || !vpc || !isValidCidr(s.cidr, false)) return null;
  const c = parseCidr(s.cidr, false);
  const size = 2 ** (32 - c.prefix);
  const used = new Set(t.instances.filter((i) => i.subnetId === subnetId).map((i) => i.ip));
  for (let off = Math.min(10, size - 2); off < size; off++) {
    const ip = intToIp((c.network + off) >>> 0);
    if (!used.has(ip) && !isReservedIp(s.cidr, ip, vpc.provider)) return ip;
  }
  return null;
}

export function ipInSubnet(cidr: string, ip: string): boolean {
  try {
    return cidrContainsIp(cidr, ip);
  } catch {
    return false;
  }
}

export function sortIp(a: string, b: string): number {
  try {
    return ipToInt(a) - ipToInt(b);
  } catch {
    return a.localeCompare(b);
  }
}

export const GATEWAY_LABEL: Record<Gateway['type'], string> = {
  igw: 'Internet Gateway',
  nat: 'NAT Gateway',
  peering: 'VPC Peering',
  tgw: 'Transit Gateway (teaching model)',
  drg: 'Dynamic Routing Gateway (teaching model)',
  vgw: 'Virtual Private Gateway (teaching model)',
  dxgw: 'Direct Connect / private line (teaching model)',
  vpn: 'VPN gateway (teaching model)',
};
