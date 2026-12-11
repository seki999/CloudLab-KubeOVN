import { describe, expect, it } from 'vitest';
import { acl, evaluateAcl, evaluateSecurityGroups, lookupRoute, r, rule } from '../src';
import type { Route, SecurityGroup } from '../src';

describe('longest prefix match', () => {
  const routes: Route[] = [
    r.gw('0.0.0.0/0', 'igw'),
    r.gw('10.0.0.0/8', 'tgw'),
    r.blackhole('10.20.0.0/16'),
    r.gw('10.20.2.0/24', 'tgw'),
  ];
  it('prefers the longest prefix', () => {
    expect(lookupRoute(routes, '10.20.2.10').route?.destination).toBe('10.20.2.0/24');
    expect(lookupRoute(routes, '10.20.3.10').route?.target.type).toBe('blackhole');
    expect(lookupRoute(routes, '10.30.0.1').route?.destination).toBe('10.0.0.0/8');
    expect(lookupRoute(routes, '8.8.8.8').route?.destination).toBe('0.0.0.0/0');
  });
  it('returns null when nothing matches', () => {
    expect(lookupRoute([r.gw('10.0.0.0/8', 'tgw')], '192.168.1.1').route).toBeNull();
  });
  it('lists candidates best-first', () => {
    const c = lookupRoute(routes, '10.20.2.10').candidates.map((x) => x.destination);
    expect(c).toEqual(['10.20.2.0/24', '10.20.0.0/16', '10.0.0.0/8', '0.0.0.0/0']);
  });
  it('uses metric to break ties and withdraws BGP routes whose next hop is down', () => {
    const rs = [r.gw('10.20.0.0/16', 'dx-osaka', 'bgp', 20), r.gw('10.20.0.0/16', 'dx-tokyo', 'bgp', 10)];
    expect(lookupRoute(rs, '10.20.1.1').route?.target.id).toBe('dx-tokyo');
    const down = lookupRoute(rs, '10.20.1.1', (x) => x.target.id !== 'dx-tokyo');
    expect(down.route?.target.id).toBe('dx-osaka');
    expect(down.withdrawn).toHaveLength(1);
  });
  it('keeps static routes even when the next hop is down', () => {
    const rs = [r.gw('10.20.0.0/16', 'dx-tokyo', 'static'), r.gw('10.20.0.0/16', 'dx-osaka', 'bgp', 20)];
    expect(lookupRoute(rs, '10.20.1.1', (x) => x.target.id !== 'dx-tokyo').route?.target.id).toBe('dx-tokyo');
  });
  it('prefers static over bgp for the same prefix', () => {
    const rs = [r.gw('10.20.0.0/16', 'a', 'bgp', 1), r.gw('10.20.0.0/16', 'b', 'static', 50)];
    expect(lookupRoute(rs, '10.20.1.1').route?.target.id).toBe('b');
  });
});

describe('security groups (stateful, allow-only)', () => {
  const web: SecurityGroup = { id: 'sg-web', name: 'web', vpcId: 'v', ingress: [rule.tcp(80, '0.0.0.0/0')], egress: [rule.all()] };
  const db: SecurityGroup = { id: 'sg-db', name: 'db', vpcId: 'v', ingress: [rule.tcpFromSg(5432, 'sg-app')], egress: [] };
  it('allows matching cidr rules', () => {
    expect(evaluateSecurityGroups([web], 'ingress', { protocol: 'tcp', peerIp: '1.2.3.4', port: 80 }, () => []).allowed).toBe(true);
    expect(evaluateSecurityGroups([web], 'ingress', { protocol: 'tcp', peerIp: '1.2.3.4', port: 22 }, () => []).allowed).toBe(false);
    expect(evaluateSecurityGroups([web], 'ingress', { protocol: 'icmp', peerIp: '1.2.3.4' }, () => []).allowed).toBe(false);
  });
  it('resolves security-group references', () => {
    const peer = (ip: string) => (ip === '10.0.2.10' ? ['sg-app'] : []);
    expect(evaluateSecurityGroups([db], 'ingress', { protocol: 'tcp', peerIp: '10.0.2.10', port: 5432 }, peer).allowed).toBe(true);
    expect(evaluateSecurityGroups([db], 'ingress', { protocol: 'tcp', peerIp: '10.0.1.10', port: 5432 }, peer).allowed).toBe(false);
  });
  it('denies everything when there is no rule / no group', () => {
    expect(evaluateSecurityGroups([], 'egress', { protocol: 'tcp', peerIp: '1.1.1.1', port: 1 }, () => []).allowed).toBe(false);
  });
});

describe('network ACL (stateless, ordered, first match)', () => {
  const nacl = {
    id: 'a',
    name: 'a',
    vpcId: 'v',
    ingress: [acl(200, 'allow', 'all', '0.0.0.0/0'), acl(100, 'deny', 'tcp', '10.10.1.0/24', [5432, 5432])],
    egress: [],
  };
  it('evaluates in rule number order', () => {
    const d = evaluateAcl(nacl, 'ingress', { protocol: 'tcp', peerIp: '10.10.1.5', port: 5432 });
    expect(d.allowed).toBe(false);
    expect(d.rule?.ruleNo).toBe(100);
    expect(evaluateAcl(nacl, 'ingress', { protocol: 'tcp', peerIp: '10.10.2.5', port: 5432 }).allowed).toBe(true);
  });
  it('has an implicit deny at the end', () => {
    const d = evaluateAcl(nacl, 'egress', { protocol: 'tcp', peerIp: '10.10.2.5', port: 50000 });
    expect(d).toMatchObject({ allowed: false, implicit: true });
  });
  it('allows all when no ACL is associated (default NACL)', () => {
    expect(evaluateAcl(undefined, 'ingress', { protocol: 'udp', peerIp: '1.1.1.1', port: 53 }).allowed).toBe(true);
  });
});
