/**
 * Packet Journey engine — deterministic, rule-based SIMULATION of how a packet would
 * traverse the teaching topology. It never sends real packets. Real diagnostics
 * (ping / traceroute / tcpdump / curl) belong to LIVE LAB mode and are kept separate.
 */
import { cidrContainsIp, isPrivateIp, isValidIp } from './cidr';
import { APP_PROTOCOLS, ROUTER_GATEWAYS } from './model';
import type { AppProtocol, Gateway, Instance, L4Protocol, Route, Subnet, Topology, Vpc } from './model';
import { describeRoute, lookupRoute } from './routing';
import { describeAclRule, describeSgRule, evaluateAcl, evaluateSecurityGroups } from './security';

export interface PacketRequest {
  /** Source instance id. Omit and use srcIp for an Internet source. */
  srcInstanceId?: string;
  srcIp?: string;
  dstIp: string;
  protocol: AppProtocol;
  srcPort?: number;
  dstPort?: number;
  ttl?: number;
  /** IP packet size in bytes (default 1400). */
  size?: number;
  /** Don't Fragment flag (default true, as with PMTUD). */
  dontFragment?: boolean;
}

export type HopStage =
  | 'source'
  | 'sg-egress'
  | 'acl-egress'
  | 'route-lookup'
  | 'gateway'
  | 'nat'
  | 'wan'
  | 'internet'
  | 'acl-ingress'
  | 'sg-ingress'
  | 'service'
  | 'destination'
  | 'return-path';

export type DropCode =
  | 'INVALID_REQUEST'
  | 'SOURCE_NOT_FOUND'
  | 'SG_EGRESS_DENY'
  | 'ACL_EGRESS_DENY'
  | 'NO_ROUTE'
  | 'BLACKHOLE'
  | 'GATEWAY_DOWN'
  | 'GATEWAY_NOT_ATTACHED'
  | 'NO_PUBLIC_IP'
  | 'PRIVATE_DST_VIA_IGW'
  | 'INBOUND_NOT_ALLOWED'
  | 'NO_IGW'
  | 'NAT_MISCONFIGURED'
  | 'PEERING_NOT_TRANSITIVE'
  | 'HOST_UNREACHABLE'
  | 'ACL_INGRESS_DENY'
  | 'SG_INGRESS_DENY'
  | 'PORT_CLOSED'
  | 'TTL_EXCEEDED'
  | 'MTU_EXCEEDED'
  | 'RETURN_PATH';

export interface Hop {
  index: number;
  stage: HopStage;
  device: string;
  deviceId?: string;
  srcIp: string;
  dstIp: string;
  ttl: number;
  decision: 'pass' | 'drop' | 'info';
  detail: string;
  matched?: string;
  nat?: { kind: 'SNAT' | 'DNAT'; before: string; after: string };
  osiLayer: number;
}

export interface PacketResult {
  simulation: true;
  request: Required<Pick<PacketRequest, 'dstIp' | 'protocol'>> & { srcIp: string; srcPort?: number; dstPort?: number; l4: L4Protocol };
  /** forward packet reached the destination service */
  delivered: boolean;
  /** forward delivered AND (one-way protocol OR reply path works) */
  success: boolean;
  dropCode?: DropCode;
  dropReason?: string;
  hops: Hop[];
  returnHops: Hop[];
  returnCode?: DropCode;
  returnReason?: string;
  /** resource ids along the forward path (for topology highlighting) */
  path: string[];
  destination?: { kind: 'instance'; id: string } | { kind: 'internet' };
  latencyMs: number;
  oneWay: boolean;
}

const INTERNET_LATENCY_MS = 20;
const DEFAULT_LATENCY: Partial<Record<Gateway['type'], number>> = {
  igw: 1,
  nat: 0.5,
  peering: 0.5,
  tgw: 1,
  drg: 1,
  vgw: 1,
  dxgw: 5,
  vpn: 10,
};

class Index {
  constructor(public t: Topology) {}
  vpc(id: string): Vpc | undefined {
    return this.t.vpcs.find((v) => v.id === id);
  }
  subnet(id: string): Subnet | undefined {
    return this.t.subnets.find((s) => s.id === id);
  }
  gateway(id?: string): Gateway | undefined {
    return id ? this.t.gateways.find((g) => g.id === id) : undefined;
  }
  instance(id: string): Instance | undefined {
    return this.t.instances.find((i) => i.id === id);
  }
  instanceByPublicIp(ip: string): Instance | undefined {
    return this.t.instances.find((i) => i.publicIp === ip);
  }
  subnetsOf(vpcId: string): Subnet[] {
    return this.t.subnets.filter((s) => s.vpcId === vpcId);
  }
  routesOf(subnet: Subnet): Route[] {
    const rt = this.t.routeTables.find((r) => r.id === subnet.routeTableId);
    const vpc = this.vpc(subnet.vpcId);
    const local: Route[] = vpc
      ? [{ id: `${vpc.id}-local`, destination: vpc.cidr, target: { type: 'local' }, origin: 'local' }]
      : [];
    return [...local, ...(rt?.routes ?? [])];
  }
  routeTableName(subnet: Subnet): string {
    return this.t.routeTables.find((r) => r.id === subnet.routeTableId)?.name ?? '(main / implicit local only)';
  }
  acl(subnet: Subnet) {
    return this.t.networkAcls.find((a) => a.id === subnet.networkAclId);
  }
  sgsOf(inst: Instance) {
    return this.t.securityGroups.filter((g) => inst.securityGroupIds.includes(g.id));
  }
  sgIdsForIp(ip: string): string[] {
    return this.t.instances.filter((i) => i.ip === ip).flatMap((i) => i.securityGroupIds);
  }
  sgName(id: string): string {
    return this.t.securityGroups.find((g) => g.id === id)?.name ?? id;
  }
  nextHopUp = (r: Route): boolean => {
    if (r.target.type !== 'gateway') return true;
    return this.gateway(r.target.id)?.state === 'up';
  };
}

type Mode = 'forward' | 'reply';

interface Walk {
  mode: Mode;
  l4: L4Protocol;
  srcIp: string;
  dstIp: string;
  srcPort?: number;
  dstPort?: number;
  ttl: number;
  size: number;
  df: boolean;
  hops: Hop[];
  path: string[];
  latency: number;
  natGatewayUsed: boolean;
  /** original source instance (reply mode: where the reply must land) */
  expect?: Instance;
}

type Outcome =
  | { ok: true; dest: { kind: 'instance'; inst: Instance } | { kind: 'internet' } }
  | { ok: false; code: DropCode; reason: string };

type Fail = Extract<Outcome, { ok: false }>;

function fail(code: DropCode, reason: string): Fail {
  return { ok: false, code, reason };
}

export function simulatePacket(topology: Topology, req: PacketRequest): PacketResult {
  const idx = new Index(topology);
  const app = APP_PROTOCOLS[req.protocol];
  const l4 = app?.l4 ?? 'tcp';
  const dstPort = l4 === 'icmp' ? undefined : (req.dstPort ?? app?.port ?? 80);
  const srcPort = l4 === 'icmp' ? undefined : (req.srcPort ?? 49152);
  const srcInst = req.srcInstanceId ? idx.instance(req.srcInstanceId) : undefined;
  const srcIp = srcInst?.ip ?? req.srcIp ?? '';
  const oneWay = Boolean(app?.oneWay);

  const base: PacketResult = {
    simulation: true,
    request: { srcIp, dstIp: req.dstIp, protocol: req.protocol, srcPort, dstPort, l4 },
    delivered: false,
    success: false,
    hops: [],
    returnHops: [],
    path: [],
    latencyMs: 0,
    oneWay,
  };

  if (!app || !isValidIp(req.dstIp) || !isValidIp(srcIp)) {
    return { ...base, dropCode: 'INVALID_REQUEST', dropReason: 'Source/destination must be valid IPv4 addresses and protocol must be supported.' };
  }
  for (const p of [srcPort, dstPort]) {
    if (p !== undefined && (!Number.isInteger(p) || p < 1 || p > 65535)) {
      return { ...base, dropCode: 'INVALID_REQUEST', dropReason: `Port ${p} out of range 1-65535.` };
    }
  }

  const walk: Walk = {
    mode: 'forward',
    l4,
    srcIp,
    dstIp: req.dstIp,
    srcPort,
    dstPort,
    ttl: req.ttl ?? 64,
    size: req.size ?? 1400,
    df: req.dontFragment ?? true,
    hops: [],
    path: [],
    latency: 0,
    natGatewayUsed: false,
  };

  let outcome: Outcome;
  if (srcInst) {
    outcome = fromInstance(idx, walk, srcInst);
  } else if (!isPrivateIp(srcIp) && !topology.instances.some((i) => i.ip === srcIp)) {
    outcome = fromInternet(idx, walk);
  } else {
    outcome = fail('SOURCE_NOT_FOUND', `No instance with source IP ${srcIp}; select a source instance or use a public Internet address.`);
    hop(walk, 'source', 'unknown', undefined, 'drop', outcome.reason, 3);
  }

  const result: PacketResult = { ...base, hops: walk.hops, path: walk.path, latencyMs: round(walk.latency) };
  if (!outcome.ok) {
    return { ...result, dropCode: outcome.code, dropReason: outcome.reason };
  }
  result.delivered = true;
  result.destination = outcome.dest.kind === 'instance' ? { kind: 'instance', id: outcome.dest.inst.id } : { kind: 'internet' };

  if (oneWay) {
    result.success = true;
    return result;
  }

  // ---------------------------------------------------------------- return path
  const rwalk: Walk = {
    mode: 'reply',
    l4,
    srcIp: walk.dstIp,
    dstIp: walk.srcIp,
    srcPort: dstPort,
    dstPort: srcPort,
    ttl: 64,
    size: walk.size,
    df: walk.df,
    hops: [],
    path: [],
    latency: 0,
    natGatewayUsed: false,
    expect: srcInst,
  };
  let rout: Outcome;
  if (walk.natGatewayUsed || outcome.dest.kind === 'internet') {
    // Reply is reverse-translated by connection tracking (NAT GW / IGW). Only the
    // stateless ACL on the original source subnet can still block it in this model.
    hop(rwalk, 'return-path', 'conntrack', undefined, 'info',
      outcome.dest.kind === 'internet'
        ? 'Reply comes back from the external host; NAT/IGW connection tracking reverses the translation.'
        : 'Reply returns to the NAT Gateway public IP; conntrack reverse-translates it to the original private source.',
      4);
    if (srcInst) {
      const sub = idx.subnet(srcInst.subnetId)!;
      const peer = outcome.dest.kind === 'internet' ? req.dstIp : walk.dstIp;
      const d = evaluateAcl(idx.acl(sub), 'ingress', { protocol: l4, peerIp: peer, port: srcPort });
      if (!d.allowed) {
        rout = fail('RETURN_PATH', `Reply blocked by stateless ACL ingress on ${sub.name} (${d.rule ? describeAclRule(d.rule) : 'implicit deny *'}). ACLs need explicit rules for ephemeral return ports.`);
        hop(rwalk, 'acl-ingress', `ACL ${idx.acl(sub)?.name}`, sub.networkAclId, 'drop', rout.reason, 4);
      } else {
        hop(rwalk, 'acl-ingress', idx.acl(sub)?.name ?? 'default ACL (allow all)', sub.networkAclId, 'pass',
          `Reply allowed into ${sub.name}${d.rule ? ` by ${describeAclRule(d.rule)}` : ''}.`, 4);
        hop(rwalk, 'destination', srcInst.name, srcInst.id, 'pass', 'Reply delivered to original source.', 3);
        rout = { ok: true, dest: { kind: 'instance', inst: srcInst } };
      }
    } else {
      rout = { ok: true, dest: { kind: 'internet' } };
    }
  } else {
    const destInst = outcome.dest.inst;
    rout = fromInstance(idx, rwalk, destInst);
    if (rout.ok && srcInst && (rout.dest.kind !== 'instance' || rout.dest.inst.id !== srcInst.id)) {
      rout = fail('RETURN_PATH', `Reply reached ${rout.dest.kind === 'instance' ? rout.dest.inst.name : 'the Internet'} instead of the original source (asymmetric routing).`);
    }
  }
  result.returnHops = rwalk.hops;
  result.latencyMs = round(walk.latency + rwalk.latency);
  if (!rout.ok) {
    result.returnCode = rout.code === 'RETURN_PATH' ? 'RETURN_PATH' : rout.code;
    result.returnReason = rout.reason;
    result.dropCode = 'RETURN_PATH';
    result.dropReason = `Forward packet delivered, but the reply was dropped: ${rout.reason}`;
    return result;
  }
  result.success = true;
  return result;
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

function hop(
  walk: Walk,
  stage: HopStage,
  device: string,
  deviceId: string | undefined,
  decision: Hop['decision'],
  detail: string,
  osiLayer: number,
  extra: Partial<Hop> = {},
): void {
  walk.hops.push({
    index: walk.hops.length + 1,
    stage,
    device,
    deviceId,
    srcIp: walk.srcIp,
    dstIp: walk.dstIp,
    ttl: walk.ttl,
    decision,
    detail,
    osiLayer,
    ...extra,
  });
  if (deviceId && !walk.path.includes(deviceId)) walk.path.push(deviceId);
}

function portLabel(walk: Walk): string {
  return walk.l4 === 'icmp' ? 'icmp' : `${walk.l4}/${walk.dstPort}`;
}

function fromInstance(idx: Index, walk: Walk, inst: Instance): Outcome {
  const subnet = idx.subnet(inst.subnetId);
  if (!subnet) {
    const o = fail('SOURCE_NOT_FOUND', `Instance ${inst.name} references a missing subnet.`);
    hop(walk, 'source', inst.name, inst.id, 'drop', o.reason, 3);
    return o;
  }
  hop(walk, 'source', inst.name, inst.id, 'info',
    walk.mode === 'forward'
      ? `${inst.kind} in ${subnet.name} (${subnet.cidr}) sends ${portLabel(walk)} to ${walk.dstIp}.`
      : `${inst.name} sends the reply (${portLabel(walk)}) back to ${walk.dstIp}.`,
    3);

  if (walk.mode === 'forward') {
    const sgs = idx.sgsOf(inst);
    const d = evaluateSecurityGroups(sgs, 'egress', { protocol: walk.l4, peerIp: walk.dstIp, port: walk.dstPort }, (ip) => idx.sgIdsForIp(ip));
    if (!d.allowed) {
      const o = fail('SG_EGRESS_DENY', `No egress rule in [${d.evaluated.join(', ') || 'no security group'}] allows ${portLabel(walk)} to ${walk.dstIp}.`);
      hop(walk, 'sg-egress', 'Security Group (egress)', sgs[0]?.id, 'drop', o.reason, 4);
      return o;
    }
    hop(walk, 'sg-egress', `SG ${d.matched!.sg.name}`, d.matched!.sg.id, 'pass',
      `Egress allowed (stateful: replies will be allowed automatically).`, 4,
      { matched: describeSgRule(d.matched!.rule, (id) => idx.sgName(id)) });
  } else {
    hop(walk, 'sg-egress', 'Security Group', undefined, 'info', 'Reply of a tracked connection: Security Groups are stateful, not re-evaluated.', 4);
  }
  return routeFromSubnet(idx, walk, subnet, inst);
}

function routeFromSubnet(idx: Index, walk: Walk, subnet: Subnet, self?: Instance): Outcome {
  walk.path.push(subnet.id);
  // Same subnet: L2 delivery, no router, no subnet ACL.
  if (cidrContainsIp(subnet.cidr, walk.dstIp)) {
    hop(walk, 'route-lookup', `Subnet ${subnet.name}`, subnet.id, 'pass',
      `Destination is inside the same subnet ${subnet.cidr}: delivered on the same L2 segment (no routing, NACL not evaluated).`, 2);
    return deliverToHost(idx, walk, subnet, self);
  }

  const acl = idx.acl(subnet);
  const ad = evaluateAcl(acl, 'egress', { protocol: walk.l4, peerIp: walk.dstIp, port: walk.dstPort });
  if (!ad.allowed) {
    const o = fail('ACL_EGRESS_DENY', `Network ACL ${acl?.name} egress denies ${portLabel(walk)} to ${walk.dstIp} (${ad.rule ? describeAclRule(ad.rule) : 'implicit deny *'}).`);
    hop(walk, 'acl-egress', `ACL ${acl?.name}`, acl?.id, 'drop', o.reason, 4);
    return o;
  }
  hop(walk, 'acl-egress', acl ? `ACL ${acl.name}` : 'Default ACL', acl?.id, 'pass',
    acl ? 'Stateless egress rule matched.' : 'No custom ACL associated: default ACL allows all.', 4,
    { matched: ad.rule ? describeAclRule(ad.rule) : undefined });

  walk.ttl -= 1;
  if (walk.ttl <= 0) {
    const o = fail('TTL_EXCEEDED', 'TTL reached 0 (routing loop?). ICMP Time Exceeded would be returned.');
    hop(walk, 'route-lookup', 'VPC router', subnet.vpcId, 'drop', o.reason, 3);
    return o;
  }
  const routes = idx.routesOf(subnet);
  const lr = lookupRoute(routes, walk.dstIp, idx.nextHopUp);
  const rtName = idx.routeTableName(subnet);
  if (subnet.routeTableId) walk.path.push(subnet.routeTableId);
  if (!lr.route) {
    const o = fail('NO_ROUTE', `Route table ${rtName} has no route matching ${walk.dstIp}${lr.withdrawn.length ? ` (BGP route(s) withdrawn because next hop is down: ${lr.withdrawn.map(describeRoute).join('; ')})` : ''}.`);
    hop(walk, 'route-lookup', `Route table ${rtName}`, subnet.routeTableId, 'drop', o.reason, 3);
    return o;
  }
  const others = lr.candidates.length > 1 ? ` Other matching routes (less preferred): ${lr.candidates.slice(1).map(describeRoute).join('; ')}.` : '';
  hop(walk, 'route-lookup', `Route table ${rtName}`, subnet.routeTableId, 'pass',
    `Longest prefix match for ${walk.dstIp}: ${describeRoute(lr.route)}.${others}`, 3, { matched: describeRoute(lr.route) });

  const r = lr.route;
  const vpc = idx.vpc(subnet.vpcId)!;
  switch (r.target.type) {
    case 'local':
      return deliverInVpc(idx, walk, vpc);
    case 'blackhole': {
      const o = fail('BLACKHOLE', `Route ${r.destination} is a blackhole route: packet discarded.`);
      hop(walk, 'route-lookup', 'blackhole', undefined, 'drop', o.reason, 3);
      return o;
    }
    case 'vpc': {
      const o = fail('NO_ROUTE', 'Subnet route tables cannot target a VPC attachment directly.');
      hop(walk, 'route-lookup', rtName, subnet.routeTableId, 'drop', o.reason, 3);
      return o;
    }
    case 'gateway':
      return viaGateway(idx, walk, vpc, idx.gateway(r.target.id), r, self);
  }
}

function checkGateway(walk: Walk, g: Gateway | undefined, vpc: Vpc | null): Outcome | null {
  if (!g) {
    const o = fail('BLACKHOLE', 'Route points to a gateway that no longer exists (blackhole).');
    hop(walk, 'gateway', 'missing gateway', undefined, 'drop', o.reason, 3);
    return o;
  }
  if (g.state !== 'up') {
    const o = fail('GATEWAY_DOWN', `${g.type.toUpperCase()} ${g.name} is DOWN. A static route still points at it, so traffic is black-holed until routing converges or you fail over.`);
    hop(walk, 'gateway', g.name, g.id, 'drop', o.reason, 1);
    return o;
  }
  if (vpc && !g.vpcIds.includes(vpc.id)) {
    const o = fail('GATEWAY_NOT_ATTACHED', `${g.name} is not attached to ${vpc.name}.`);
    hop(walk, 'gateway', g.name, g.id, 'drop', o.reason, 3);
    return o;
  }
  if (walk.df && g.mtu && walk.size > g.mtu) {
    const o = fail('MTU_EXCEEDED', `Packet of ${walk.size} bytes exceeds MTU ${g.mtu} on ${g.name} with DF set: dropped, ICMP "Fragmentation Needed" returned (PMTUD).`);
    hop(walk, 'gateway', g.name, g.id, 'drop', o.reason, 2);
    return o;
  }
  walk.latency += g.latencyMs ?? DEFAULT_LATENCY[g.type] ?? 1;
  return null;
}

function viaGateway(idx: Index, walk: Walk, vpc: Vpc, g: Gateway | undefined, _r: Route, self?: Instance): Outcome {
  const bad = checkGateway(walk, g, vpc);
  if (bad) return bad;
  const gw = g!;
  switch (gw.type) {
    case 'igw':
      return viaIgw(idx, walk, gw, self);
    case 'nat':
      return viaNat(idx, walk, gw);
    case 'peering': {
      const otherId = gw.vpcIds.find((v) => v !== vpc.id);
      const other = otherId ? idx.vpc(otherId) : undefined;
      if (!other || !cidrContainsIp(other.cidr, walk.dstIp)) {
        const o = fail('PEERING_NOT_TRANSITIVE', `${gw.name} only reaches ${other?.name ?? '?'} (${other?.cidr ?? '?'}); ${walk.dstIp} is outside it. VPC Peering is not transitive and does not support edge-to-edge routing.`);
        hop(walk, 'gateway', `Peering ${gw.name}`, gw.id, 'drop', o.reason, 3);
        return o;
      }
      hop(walk, 'gateway', `Peering ${gw.name}`, gw.id, 'pass', `Cross VPC peering ${vpc.name} → ${other.name}.`, 3);
      return deliverInVpc(idx, walk, other);
    }
    default:
      if (ROUTER_GATEWAYS.includes(gw.type)) {
        hop(walk, 'gateway', `${gw.type.toUpperCase()} ${gw.name}`, gw.id, 'pass', `Attachment from ${vpc.name}; looking up the ${gw.type.toUpperCase()} route table.`, 3);
        return routeInGateway(idx, walk, gw);
      }
      return fail('NO_ROUTE', `Unsupported gateway type ${gw.type}`);
  }
}

function routeInGateway(idx: Index, walk: Walk, gw: Gateway): Outcome {
  walk.ttl -= 1;
  if (walk.ttl <= 0) {
    const o = fail('TTL_EXCEEDED', `TTL reached 0 at ${gw.name} — routing loop between gateways.`);
    hop(walk, 'route-lookup', gw.name, gw.id, 'drop', o.reason, 3);
    return o;
  }
  const lr = lookupRoute(gw.routes ?? [], walk.dstIp, idx.nextHopUp);
  if (!lr.route) {
    const o = fail('NO_ROUTE', `${gw.type.toUpperCase()} ${gw.name} route table has no route for ${walk.dstIp}${lr.withdrawn.length ? ` (withdrawn BGP: ${lr.withdrawn.map(describeRoute).join('; ')})` : ''}.`);
    hop(walk, 'route-lookup', `${gw.name} route table`, gw.id, 'drop', o.reason, 3);
    return o;
  }
  const r = lr.route;
  hop(walk, 'route-lookup', `${gw.name} route table`, gw.id, 'pass', `Longest prefix match: ${describeRoute(r)}.`, 3, { matched: describeRoute(r) });
  if (r.target.type === 'blackhole') {
    const o = fail('BLACKHOLE', `Blackhole route ${r.destination} on ${gw.name}.`);
    hop(walk, 'route-lookup', gw.name, gw.id, 'drop', o.reason, 3);
    return o;
  }
  if (r.target.type === 'vpc') {
    const vpc = r.target.id ? idx.vpc(r.target.id) : undefined;
    if (!vpc || !gw.vpcIds.includes(vpc.id)) {
      const o = fail('GATEWAY_NOT_ATTACHED', `${gw.name} has a route to ${r.target.id} but that VPC is not attached.`);
      hop(walk, 'gateway', gw.name, gw.id, 'drop', o.reason, 3);
      return o;
    }
    return deliverInVpc(idx, walk, vpc);
  }
  if (r.target.type === 'gateway') {
    const next = idx.gateway(r.target.id);
    const bad = checkGateway(walk, next, null);
    if (bad) return bad;
    hop(walk, 'wan', `${gw.name} ⇄ ${next!.name}`, next!.id, 'pass',
      `Virtual WAN link (teaching model of a private line / VPN / BGP session; not a real provider service).`, 1);
    return routeInGateway(idx, walk, next!);
  }
  const o = fail('NO_ROUTE', `Route on ${gw.name} has unsupported target ${r.target.type}.`);
  hop(walk, 'route-lookup', gw.name, gw.id, 'drop', o.reason, 3);
  return o;
}

function viaIgw(idx: Index, walk: Walk, igw: Gateway, self?: Instance): Outcome {
  if (isPrivateIp(walk.dstIp)) {
    const o = fail('PRIVATE_DST_VIA_IGW', `${walk.dstIp} is a private (RFC 1918) address; the Internet Gateway cannot route it on the Internet.`);
    hop(walk, 'gateway', `IGW ${igw.name}`, igw.id, 'drop', o.reason, 3);
    return o;
  }
  if (isPrivateIp(walk.srcIp)) {
    if (!self?.publicIp) {
      const o = fail('NO_PUBLIC_IP', `${self?.name ?? walk.srcIp} has no public IP / EIP. The IGW only performs 1:1 NAT for instances with a public address; private instances need a NAT Gateway.`);
      hop(walk, 'gateway', `IGW ${igw.name}`, igw.id, 'drop', o.reason, 3);
      return o;
    }
    const before = walk.srcIp;
    walk.srcIp = self.publicIp;
    hop(walk, 'nat', `IGW ${igw.name}`, igw.id, 'pass', `1:1 static NAT of the instance public IP.`, 3, { nat: { kind: 'SNAT', before, after: self.publicIp } });
  } else {
    hop(walk, 'gateway', `IGW ${igw.name}`, igw.id, 'pass', 'Source already public (translated by NAT Gateway); forwarded to the Internet.', 3);
  }
  walk.latency += INTERNET_LATENCY_MS;
  hop(walk, 'internet', 'Internet (simulated)', 'internet', 'pass', `Public routing toward ${walk.dstIp} (+${INTERNET_LATENCY_MS} ms teaching estimate).`, 3);

  const target = idx.instanceByPublicIp(walk.dstIp);
  if (target) return enterFromInternet(idx, walk, target);
  const natTarget = idx.t.gateways.find((g) => g.type === 'nat' && g.publicIp === walk.dstIp);
  if (natTarget) {
    const o = fail('INBOUND_NOT_ALLOWED', `${walk.dstIp} is a NAT Gateway address. NAT Gateways only allow replies to outbound connections; unsolicited inbound traffic is dropped.`);
    hop(walk, 'gateway', natTarget.name, natTarget.id, 'drop', o.reason, 3);
    return o;
  }
  hop(walk, 'destination', `External host ${walk.dstIp}`, undefined, 'pass', 'Destination is outside the lab model; delivery is assumed (no SG/port evaluation possible).', 7);
  return { ok: true, dest: { kind: 'internet' } };
}

function viaNat(idx: Index, walk: Walk, nat: Gateway): Outcome {
  if (walk.mode === 'reply') {
    // Replies of connections that were NATed on the way out are handled by conntrack and
    // never walk the route tables. Reaching a NAT here means the reply took a different
    // path than the request: it would be source-NATed and the client would see an
    // unknown source address, so the connection breaks (asymmetric routing through NAT).
    const o = fail('RETURN_PATH', `The reply to ${walk.dstIp} matched a route to ${nat.name}. It would be source-NATed, so the client receives it from an unexpected address and drops it. A more specific route back toward the client is missing.`);
    hop(walk, 'gateway', `NAT ${nat.name}`, nat.id, 'drop', o.reason, 3);
    return o;
  }
  const natSubnet = nat.subnetId ? idx.subnet(nat.subnetId) : undefined;
  if (!natSubnet || !nat.publicIp) {
    const o = fail('NAT_MISCONFIGURED', `${nat.name} must be placed in a public subnet and have an Elastic/public IP.`);
    hop(walk, 'gateway', `NAT ${nat.name}`, nat.id, 'drop', o.reason, 3);
    return o;
  }
  const before = walk.srcIp;
  walk.srcIp = nat.publicIp;
  walk.natGatewayUsed = true;
  hop(walk, 'nat', `NAT ${nat.name}`, nat.id, 'pass', `Source NAT (PAT): many private sources share ${nat.publicIp}. NAT lives in ${natSubnet.name}; its route table decides the next hop.`, 3,
    { nat: { kind: 'SNAT', before, after: nat.publicIp } });
  return routeFromSubnet(idx, walk, natSubnet);
}

function fromInternet(idx: Index, walk: Walk): Outcome {
  hop(walk, 'source', `Internet client ${walk.srcIp}`, 'internet', 'info', `External client sends ${portLabel(walk)} to ${walk.dstIp}.`, 3);
  if (isPrivateIp(walk.dstIp)) {
    const o = fail('PRIVATE_DST_VIA_IGW', `${walk.dstIp} is private and not reachable from the Internet. Use a public IP / EIP / load balancer.`);
    hop(walk, 'internet', 'Internet (simulated)', 'internet', 'drop', o.reason, 3);
    return o;
  }
  walk.latency += INTERNET_LATENCY_MS;
  hop(walk, 'internet', 'Internet (simulated)', 'internet', 'pass', 'Public routing toward the cloud edge.', 3);
  const target = idx.instanceByPublicIp(walk.dstIp);
  if (!target) {
    const natTarget = idx.t.gateways.find((g) => g.type === 'nat' && g.publicIp === walk.dstIp);
    const o = natTarget
      ? fail('INBOUND_NOT_ALLOWED', `${walk.dstIp} belongs to NAT Gateway ${natTarget.name}; NAT Gateways drop unsolicited inbound connections.`)
      : fail('HOST_UNREACHABLE', `No resource in the lab owns public IP ${walk.dstIp}.`);
    hop(walk, 'gateway', natTarget?.name ?? 'edge', natTarget?.id, 'drop', o.reason, 3);
    return o;
  }
  return enterFromInternet(idx, walk, target);
}

function enterFromInternet(idx: Index, walk: Walk, target: Instance): Outcome {
  const subnet = idx.subnet(target.subnetId);
  const vpc = subnet ? idx.vpc(subnet.vpcId) : undefined;
  if (!subnet || !vpc) return fail('HOST_UNREACHABLE', 'Target instance has no valid subnet.');
  const igw = idx.t.gateways.find((g) => g.type === 'igw' && g.vpcIds.includes(vpc.id));
  if (!igw) {
    const o = fail('NO_IGW', `${vpc.name} has no Internet Gateway attached; its public IPs are unreachable.`);
    hop(walk, 'gateway', 'IGW', undefined, 'drop', o.reason, 3);
    return o;
  }
  const bad = checkGateway(walk, igw, vpc);
  if (bad) return bad;
  const before = walk.dstIp;
  walk.dstIp = target.ip;
  hop(walk, 'nat', `IGW ${igw.name}`, igw.id, 'pass', `Inbound 1:1 NAT: public ${before} → private ${target.ip}.`, 3, { nat: { kind: 'DNAT', before, after: target.ip } });
  return deliverInVpc(idx, walk, vpc);
}

function deliverInVpc(idx: Index, walk: Walk, vpc: Vpc): Outcome {
  walk.path.push(vpc.id);
  const subnet = idx.subnetsOf(vpc.id).find((s) => {
    try {
      return cidrContainsIp(s.cidr, walk.dstIp);
    } catch {
      return false;
    }
  });
  if (!subnet) {
    const o = fail('HOST_UNREACHABLE', `${walk.dstIp} is not inside any subnet of ${vpc.name} (${vpc.cidr}).`);
    hop(walk, 'route-lookup', `VPC router ${vpc.name}`, vpc.id, 'drop', o.reason, 3);
    return o;
  }
  walk.path.push(subnet.id);
  const acl = idx.acl(subnet);
  const d = evaluateAcl(acl, 'ingress', { protocol: walk.l4, peerIp: walk.srcIp, port: walk.dstPort });
  if (!d.allowed) {
    const o = fail(walk.mode === 'reply' ? 'RETURN_PATH' : 'ACL_INGRESS_DENY',
      `Network ACL ${acl?.name} ingress on ${subnet.name} denies ${portLabel(walk)} from ${walk.srcIp} (${d.rule ? describeAclRule(d.rule) : 'implicit deny *'}).`);
    hop(walk, 'acl-ingress', `ACL ${acl?.name}`, acl?.id, 'drop', o.reason, 4);
    return o;
  }
  hop(walk, 'acl-ingress', acl ? `ACL ${acl.name}` : 'Default ACL', acl?.id, 'pass',
    `Entering ${subnet.name} (${subnet.cidr}).`, 4, { matched: d.rule ? describeAclRule(d.rule) : undefined });
  return deliverToHost(idx, walk, subnet);
}

function deliverToHost(idx: Index, walk: Walk, subnet: Subnet, self?: Instance): Outcome {
  const inst = idx.t.instances.find((i) => i.subnetId === subnet.id && i.ip === walk.dstIp && i !== self);
  if (!inst) {
    const o = fail('HOST_UNREACHABLE', `No instance answers ARP for ${walk.dstIp} in ${subnet.name}: host unreachable.`);
    hop(walk, 'destination', `Subnet ${subnet.name}`, subnet.id, 'drop', o.reason, 2);
    return o;
  }
  if (walk.mode === 'reply') {
    hop(walk, 'destination', inst.name, inst.id, 'pass', 'Reply delivered to the original source.', 3);
    return { ok: true, dest: { kind: 'instance', inst } };
  }
  const sgs = idx.sgsOf(inst);
  const d = evaluateSecurityGroups(sgs, 'ingress', { protocol: walk.l4, peerIp: walk.srcIp, port: walk.dstPort }, (ip) => idx.sgIdsForIp(ip));
  if (!d.allowed) {
    const o = fail('SG_INGRESS_DENY', `No ingress rule in [${d.evaluated.join(', ') || 'no security group'}] of ${inst.name} allows ${portLabel(walk)} from ${walk.srcIp} (implicit deny).`);
    hop(walk, 'sg-ingress', 'Security Group (ingress)', sgs[0]?.id, 'drop', o.reason, 4);
    return o;
  }
  hop(walk, 'sg-ingress', `SG ${d.matched!.sg.name}`, d.matched!.sg.id, 'pass', 'Ingress allowed.', 4,
    { matched: describeSgRule(d.matched!.rule, (id) => idx.sgName(id)) });

  if (walk.l4 !== 'icmp') {
    const listening = inst.listeners.some((l) => l.protocol === walk.l4 && l.port === walk.dstPort);
    if (!listening) {
      const o = fail('PORT_CLOSED', walk.l4 === 'tcp'
        ? `${inst.name} is not listening on tcp/${walk.dstPort}: the host answers with TCP RST (connection refused).`
        : `${inst.name} is not listening on udp/${walk.dstPort}: ICMP port unreachable.`);
      hop(walk, 'service', inst.name, inst.id, 'drop', o.reason, 4);
      return o;
    }
    hop(walk, 'service', inst.name, inst.id, 'pass', `Process listening on ${walk.l4}/${walk.dstPort}.`, 7);
  }
  hop(walk, 'destination', inst.name, inst.id, 'pass', `Delivered to ${inst.name} (${inst.ip}).`, 3);
  return { ok: true, dest: { kind: 'instance', inst } };
}
