import { cidrContainsCidr, cidrContainsIp, cidrOverlaps, isReservedIp, isValidCidr, isValidIp, parseCidr } from './cidr';
import { ROUTER_GATEWAYS } from './model';
import type { Topology } from './model';

export interface ValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  resourceId: string;
  message: string;
}

/**
 * Static configuration checks — the kind of errors a cloud API or `terraform plan`
 * would reject (errors) or that commonly bite later (warnings).
 */
export function validateTopology(t: Topology): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const err = (code: string, resourceId: string, message: string) => issues.push({ severity: 'error', code, resourceId, message });
  const warn = (code: string, resourceId: string, message: string) => issues.push({ severity: 'warning', code, resourceId, message });

  const ids = new Set<string>();
  const all = [...t.vpcs, ...t.subnets, ...t.routeTables, ...t.securityGroups, ...t.networkAcls, ...t.gateways, ...t.instances];
  for (const r of all) {
    if (ids.has(r.id)) err('DUPLICATE_ID', r.id, `Duplicate resource id ${r.id}.`);
    ids.add(r.id);
  }

  for (const v of t.vpcs) {
    if (!isValidCidr(v.cidr)) {
      err('INVALID_CIDR', v.id, `${v.name}: invalid CIDR "${v.cidr}" (host bits must be zero).`);
      continue;
    }
    const p = parseCidr(v.cidr).prefix;
    if (v.provider === 'aws' && (p < 16 || p > 28)) err('VPC_PREFIX', v.id, `${v.name}: AWS VPC prefix must be between /16 and /28 (got /${p}).`);
    if (p < 8) warn('VPC_PREFIX', v.id, `${v.name}: /${p} is unusually large.`);
  }

  // VPC CIDR overlap between VPCs that are connected (peering / shared router gateway).
  const connected = (a: string, b: string) =>
    t.gateways.some((g) => (g.type === 'peering' || ROUTER_GATEWAYS.includes(g.type)) && g.vpcIds.includes(a) && g.vpcIds.includes(b));
  for (let i = 0; i < t.vpcs.length; i++) {
    for (let j = i + 1; j < t.vpcs.length; j++) {
      const a = t.vpcs[i];
      const b = t.vpcs[j];
      if (!isValidCidr(a.cidr) || !isValidCidr(b.cidr)) continue;
      if (cidrOverlaps(a.cidr, b.cidr)) {
        if (connected(a.id, b.id)) err('CIDR_CONFLICT', b.id, `${a.name} (${a.cidr}) and ${b.name} (${b.cidr}) overlap but are connected — routing between them is ambiguous.`);
        else warn('CIDR_OVERLAP', b.id, `${a.name} and ${b.name} overlap (${a.cidr} / ${b.cidr}); they can never be connected later without renumbering.`);
      }
    }
  }

  for (const s of t.subnets) {
    const vpc = t.vpcs.find((v) => v.id === s.vpcId);
    if (!vpc) {
      err('MISSING_VPC', s.id, `${s.name}: VPC ${s.vpcId} does not exist.`);
      continue;
    }
    if (!isValidCidr(s.cidr)) {
      err('INVALID_CIDR', s.id, `${s.name}: invalid CIDR "${s.cidr}".`);
      continue;
    }
    if (isValidCidr(vpc.cidr) && !cidrContainsCidr(vpc.cidr, s.cidr)) err('SUBNET_OUTSIDE_VPC', s.id, `${s.name} (${s.cidr}) is not inside ${vpc.name} (${vpc.cidr}).`);
    const p = parseCidr(s.cidr).prefix;
    if (vpc.provider === 'aws' && p > 28) err('SUBNET_PREFIX', s.id, `${s.name}: AWS subnets must be /28 or larger.`);
    if (p > 29) warn('SUBNET_PREFIX', s.id, `${s.name}: /${p} leaves almost no usable addresses.`);
    if (s.routeTableId && !t.routeTables.some((r) => r.id === s.routeTableId)) err('MISSING_ROUTE_TABLE', s.id, `${s.name}: route table ${s.routeTableId} does not exist.`);
    if (s.networkAclId && !t.networkAcls.some((a) => a.id === s.networkAclId)) err('MISSING_ACL', s.id, `${s.name}: ACL ${s.networkAclId} does not exist.`);
    const rt = t.routeTables.find((r) => r.id === s.routeTableId);
    if (rt && rt.vpcId !== s.vpcId) err('CROSS_VPC_ASSOCIATION', s.id, `${s.name}: route table ${rt.name} belongs to another VPC.`);
  }
  const subnetsByVpc = new Map<string, typeof t.subnets>();
  for (const s of t.subnets) subnetsByVpc.set(s.vpcId, [...(subnetsByVpc.get(s.vpcId) ?? []), s]);
  for (const list of subnetsByVpc.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (isValidCidr(list[i].cidr) && isValidCidr(list[j].cidr) && cidrOverlaps(list[i].cidr, list[j].cidr)) {
          err('SUBNET_OVERLAP', list[j].id, `${list[i].name} (${list[i].cidr}) overlaps ${list[j].name} (${list[j].cidr}) in the same VPC.`);
        }
      }
    }
  }

  for (const rt of t.routeTables) {
    for (const r of rt.routes) {
      if (!isValidCidr(r.destination)) err('INVALID_ROUTE', rt.id, `${rt.name}: invalid destination "${r.destination}".`);
      if (r.target.type === 'gateway') {
        const g = t.gateways.find((x) => x.id === r.target.id);
        if (!g) err('ROUTE_TARGET_MISSING', rt.id, `${rt.name}: route ${r.destination} targets missing gateway ${r.target.id}.`);
        else if (!g.vpcIds.includes(rt.vpcId)) err('ROUTE_TARGET_NOT_ATTACHED', rt.id, `${rt.name}: ${g.name} is not attached to this VPC.`);
      }
    }
    const dests = rt.routes.map((r) => r.destination);
    const dup = dests.filter((d, i) => dests.indexOf(d) !== i);
    for (const d of new Set(dup)) {
      const same = rt.routes.filter((r) => r.destination === d);
      if (same.every((r) => r.origin === 'static')) warn('DUPLICATE_ROUTE', rt.id, `${rt.name}: several static routes for ${d}; only the preferred one is used.`);
    }
  }

  for (const g of t.gateways) {
    for (const v of g.vpcIds) if (!t.vpcs.some((x) => x.id === v)) err('MISSING_VPC', g.id, `${g.name}: attached VPC ${v} does not exist.`);
    if (g.type === 'peering' && g.vpcIds.length !== 2) err('PEERING_ATTACHMENTS', g.id, `${g.name}: a peering connection joins exactly two VPCs.`);
    if (g.type === 'nat') {
      const s = t.subnets.find((x) => x.id === g.subnetId);
      if (!s) err('NAT_SUBNET', g.id, `${g.name}: NAT Gateway must be placed in a subnet.`);
      else if (s.tier !== 'public') warn('NAT_SUBNET', g.id, `${g.name}: NAT Gateway is usually placed in a public subnet (current: ${s.name}).`);
      if (!g.publicIp) err('NAT_EIP', g.id, `${g.name}: NAT Gateway needs a public IP (EIP).`);
    }
    if (g.type === 'igw' && t.gateways.filter((x) => x.type === 'igw' && x.vpcIds.some((v) => g.vpcIds.includes(v))).length > 1) {
      err('MULTIPLE_IGW', g.id, `Only one Internet Gateway can be attached to a VPC.`);
    }
  }

  const ipSeen = new Map<string, string>();
  for (const i of t.instances) {
    const s = t.subnets.find((x) => x.id === i.subnetId);
    if (!s) {
      err('MISSING_SUBNET', i.id, `${i.name}: subnet ${i.subnetId} does not exist.`);
      continue;
    }
    if (!isValidIp(i.ip)) {
      err('INVALID_IP', i.id, `${i.name}: invalid IP "${i.ip}".`);
      continue;
    }
    if (isValidCidr(s.cidr) && !cidrContainsIp(s.cidr, i.ip)) err('IP_OUTSIDE_SUBNET', i.id, `${i.name}: ${i.ip} is outside ${s.name} (${s.cidr}).`);
    else {
      const vpc = t.vpcs.find((v) => v.id === s.vpcId);
      if (vpc && isValidCidr(s.cidr) && isReservedIp(s.cidr, i.ip, vpc.provider)) err('RESERVED_IP', i.id, `${i.name}: ${i.ip} is reserved by the platform in ${s.cidr}.`);
    }
    const key = `${s.vpcId}/${i.ip}`;
    if (ipSeen.has(key)) err('DUPLICATE_IP', i.id, `${i.name}: ${i.ip} already used by ${ipSeen.get(key)}.`);
    ipSeen.set(key, i.name);
    for (const sg of i.securityGroupIds) {
      const g = t.securityGroups.find((x) => x.id === sg);
      if (!g) err('MISSING_SG', i.id, `${i.name}: security group ${sg} does not exist.`);
      else if (g.vpcId !== s.vpcId) err('SG_OTHER_VPC', i.id, `${i.name}: security group ${g.name} belongs to another VPC.`);
    }
  }
  return issues;
}
