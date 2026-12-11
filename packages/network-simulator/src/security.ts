import { cidrContainsIp } from './cidr';
import type { AclRule, L4Protocol, NetworkAcl, RuleProtocol, SecurityGroup, SgRule } from './model';

export interface Flow {
  protocol: L4Protocol;
  /** peer address as seen by the evaluating resource */
  peerIp: string;
  /** port being matched (destination port for the direction under evaluation). ICMP: undefined */
  port?: number;
}

export function protocolMatches(rule: RuleProtocol, proto: L4Protocol): boolean {
  return rule === 'all' || rule === proto;
}

export function portMatches(
  rule: { protocol: RuleProtocol; fromPort?: number; toPort?: number },
  proto: L4Protocol,
  port?: number,
): boolean {
  if (proto === 'icmp' || rule.protocol === 'all' || rule.protocol === 'icmp') return true;
  if (rule.fromPort === undefined && rule.toPort === undefined) return true;
  if (port === undefined) return false;
  const from = rule.fromPort ?? 0;
  const to = rule.toPort ?? from;
  return port >= from && port <= to;
}

export interface SgDecision {
  allowed: boolean;
  matched?: { sg: SecurityGroup; rule: SgRule };
  evaluated: string[];
}

/**
 * Security Groups are STATEFUL and ALLOW-ONLY: traffic is allowed if any rule of any
 * attached group matches; otherwise it is implicitly denied. Return traffic of an
 * allowed flow is automatically permitted (connection tracking), which is why the
 * packet engine does not evaluate SGs on the reply path.
 */
export function evaluateSecurityGroups(
  groups: SecurityGroup[],
  direction: 'ingress' | 'egress',
  flow: Flow,
  peerGroupIds: (ip: string) => string[],
): SgDecision {
  const evaluated: string[] = [];
  for (const sg of groups) {
    evaluated.push(sg.name);
    for (const rule of sg[direction]) {
      if (!protocolMatches(rule.protocol, flow.protocol)) continue;
      if (!portMatches(rule, flow.protocol, flow.port)) continue;
      let peerOk = false;
      if (rule.cidr) {
        try {
          peerOk = cidrContainsIp(rule.cidr, flow.peerIp);
        } catch {
          peerOk = false;
        }
      } else if (rule.securityGroupId) {
        peerOk = peerGroupIds(flow.peerIp).includes(rule.securityGroupId);
      }
      if (peerOk) return { allowed: true, matched: { sg, rule }, evaluated };
    }
  }
  return { allowed: false, evaluated };
}

export interface AclDecision {
  allowed: boolean;
  /** matched rule; undefined means the implicit final deny (rule "*") or no ACL attached. */
  rule?: AclRule;
  implicit: boolean;
}

/**
 * Network ACLs are STATELESS: rules are evaluated in ascending rule number, the first
 * match wins, and an implicit deny-all ends the list. Return traffic must be allowed
 * explicitly (typically ephemeral ports 1024-65535). When no ACL is associated the
 * subnet behaves like the AWS *default* NACL: allow all.
 */
export function evaluateAcl(acl: NetworkAcl | undefined, direction: 'ingress' | 'egress', flow: Flow): AclDecision {
  if (!acl) return { allowed: true, implicit: true };
  const rules = [...acl[direction]].sort((a, b) => a.ruleNo - b.ruleNo);
  for (const rule of rules) {
    if (!protocolMatches(rule.protocol, flow.protocol)) continue;
    if (!portMatches(rule, flow.protocol, flow.port)) continue;
    let peerOk = false;
    try {
      peerOk = cidrContainsIp(rule.cidr, flow.peerIp);
    } catch {
      peerOk = false;
    }
    if (peerOk) return { allowed: rule.action === 'allow', rule, implicit: false };
  }
  return { allowed: false, implicit: true };
}

export function describeSgRule(r: SgRule, groupName?: (id: string) => string): string {
  const ports =
    r.protocol === 'all' || r.protocol === 'icmp' || r.fromPort === undefined
      ? ''
      : `:${r.fromPort}${r.toPort !== undefined && r.toPort !== r.fromPort ? `-${r.toPort}` : ''}`;
  const peer = r.cidr ?? (r.securityGroupId ? `sg:${groupName ? groupName(r.securityGroupId) : r.securityGroupId}` : '?');
  return `${r.protocol}${ports} ${peer}`;
}

export function describeAclRule(r: AclRule): string {
  const ports =
    r.protocol === 'all' || r.protocol === 'icmp' || r.fromPort === undefined
      ? ''
      : `:${r.fromPort}${r.toPort !== undefined && r.toPort !== r.fromPort ? `-${r.toPort}` : ''}`;
  return `#${r.ruleNo} ${r.action.toUpperCase()} ${r.protocol}${ports} ${r.cidr}`;
}
