import { describe, expect, it } from 'vitest';
import { BROWSER_LABS, EXTERNAL_WEB_IP, INTERNET_CLIENT_IP, multiCloudPreset, simulatePacket, singleAwsPreset, validateTopology, verifyLab } from '../src';

describe('multi-cloud preset', () => {
  const t = multiCloudPreset();
  it('is statically valid', () => {
    expect(validateTopology(t).filter((i) => i.severity === 'error')).toEqual([]);
  });
  it('uses the CIDRs required by the course', () => {
    expect(t.vpcs.map((v) => v.cidr)).toEqual(['10.10.0.0/16', '10.20.0.0/16', '10.30.0.0/16', '10.40.0.0/16']);
    expect(t.subnets.filter((s) => s.vpcId === 'vpc-aws').map((s) => s.cidr)).toEqual(['10.10.1.0/24', '10.10.2.0/24', '10.10.3.0/24', '10.10.4.0/24']);
    expect(t.subnets.filter((s) => s.vpcId === 'vpc-oci').map((s) => s.cidr)).toEqual(['10.20.1.0/24', '10.20.2.0/24', '10.20.3.0/24', '10.20.4.0/24']);
  });
});

describe('packet journey', () => {
  const t = multiCloudPreset();

  it('delivers Internet → public web over HTTP with DNAT and return path', () => {
    const res = simulatePacket(t, { srcIp: INTERNET_CLIENT_IP, dstIp: '203.0.113.10', protocol: 'http' });
    expect(res.success).toBe(true);
    expect(res.simulation).toBe(true);
    const dnat = res.hops.find((h) => h.nat?.kind === 'DNAT');
    expect(dnat?.nat).toEqual({ kind: 'DNAT', before: '203.0.113.10', after: '10.10.1.10' });
    expect(res.returnHops.length).toBeGreaterThan(0);
  });

  it('applies SNAT through the NAT gateway for private egress', () => {
    const res = simulatePacket(t, { srcInstanceId: 'i-aws-app', dstIp: EXTERNAL_WEB_IP, protocol: 'https' });
    expect(res.success).toBe(true);
    const snat = res.hops.find((h) => h.nat?.kind === 'SNAT');
    expect(snat?.nat?.after).toBe('203.0.113.100');
    expect(res.path).toContain('nat-aws');
    expect(res.path).toContain('igw-aws');
  });

  it('crosses TGW → DX → DRG between AWS and OCI', () => {
    const res = simulatePacket(t, { srcInstanceId: 'i-aws-app', dstIp: '10.20.2.10', protocol: 'tcp', dstPort: 8080 });
    expect(res.success).toBe(true);
    expect(res.path).toEqual(expect.arrayContaining(['tgw-aws', 'dx-tokyo', 'drg-oci']));
    expect(res.hops.some((h) => h.stage === 'wan')).toBe(true);
  });

  it('fails over to the Osaka line when Tokyo is down (BGP)', () => {
    const c = structuredClone(t);
    c.gateways.find((g) => g.id === 'dx-tokyo')!.state = 'down';
    const res = simulatePacket(c, { srcInstanceId: 'i-aws-app', dstIp: '10.20.2.10', protocol: 'icmp' });
    expect(res.success).toBe(true);
    expect(res.path).toContain('dx-osaka');
    expect(res.path).not.toContain('dx-tokyo');
  });

  it('reaches Azure and GCP over the simulated VPN', () => {
    expect(simulatePacket(t, { srcInstanceId: 'i-oci-app', dstIp: '10.30.2.10', protocol: 'tcp', dstPort: 8080 }).success).toBe(true);
    expect(simulatePacket(t, { srcInstanceId: 'i-aws-app', dstIp: '10.40.2.10', protocol: 'icmp' }).success).toBe(true);
  });

  it('enforces security-group references (db only from app)', () => {
    expect(simulatePacket(t, { srcInstanceId: 'i-aws-app', dstIp: '10.10.3.10', protocol: 'tcp', dstPort: 5432 }).success).toBe(true);
    const web = simulatePacket(t, { srcInstanceId: 'i-aws-web', dstIp: '10.10.3.10', protocol: 'tcp', dstPort: 5432 });
    expect(web.success).toBe(false);
    expect(['SG_INGRESS_DENY', 'ACL_INGRESS_DENY']).toContain(web.dropCode);
  });

  it('isolates the database subnet from the Internet', () => {
    const res = simulatePacket(t, { srcInstanceId: 'i-aws-db', dstIp: EXTERNAL_WEB_IP, protocol: 'https' });
    expect(res.success).toBe(false);
    // defence in depth: the stateless NACL blocks first ...
    expect(res.dropCode).toBe('ACL_EGRESS_DENY');
    // ... and even without the NACL there is no route to the Internet.
    const c = structuredClone(t);
    delete c.subnets.find((s) => s.id === 'sn-aws-db')!.networkAclId;
    expect(simulatePacket(c, { srcInstanceId: 'i-aws-db', dstIp: EXTERNAL_WEB_IP, protocol: 'https' }).dropCode).toBe('NO_ROUTE');
  });

  it('rejects unsolicited inbound to a NAT gateway', () => {
    const res = simulatePacket(t, { srcIp: INTERNET_CLIENT_IP, dstIp: '203.0.113.100', protocol: 'https' });
    expect(res.dropCode).toBe('INBOUND_NOT_ALLOWED');
  });

  it('reports a closed port as TCP RST', () => {
    const res = simulatePacket(t, { srcInstanceId: 'i-aws-app', dstIp: '10.20.2.10', protocol: 'tcp', dstPort: 9999 });
    expect(['PORT_CLOSED', 'SG_INGRESS_DENY']).toContain(res.dropCode);
    const res2 = simulatePacket(t, { srcIp: INTERNET_CLIENT_IP, dstIp: '203.0.113.11', protocol: 'tcp', dstPort: 22 });
    expect(res2.success).toBe(true);
  });

  it('detects a missing return route (asymmetric routing)', () => {
    const c = structuredClone(t);
    c.gateways.find((g) => g.id === 'drg-oci')!.routes = c.gateways.find((g) => g.id === 'drg-oci')!.routes!.filter((x) => x.target.type === 'vpc');
    const res = simulatePacket(c, { srcInstanceId: 'i-aws-app', dstIp: '10.20.2.10', protocol: 'tcp', dstPort: 8080 });
    expect(res.delivered).toBe(true);
    expect(res.success).toBe(false);
    expect(res.dropCode).toBe('RETURN_PATH');
  });

  it('does not need a return path for one-way protocols (syslog)', () => {
    const c = structuredClone(t);
    c.gateways.find((g) => g.id === 'drg-oci')!.routes = c.gateways.find((g) => g.id === 'drg-oci')!.routes!.filter((x) => x.target.type === 'vpc');
    const res = simulatePacket(c, { srcInstanceId: 'i-aws-app', dstIp: '10.20.4.10', protocol: 'syslog' });
    expect(res.success).toBe(true);
    expect(res.oneWay).toBe(true);
  });

  it('drops oversized DF packets on a VPN link with a smaller MTU', () => {
    const res = simulatePacket(t, { srcInstanceId: 'i-aws-app', dstIp: '10.30.2.10', protocol: 'icmp', size: 1500 });
    expect(res.dropCode).toBe('MTU_EXCEEDED');
    expect(simulatePacket(t, { srcInstanceId: 'i-aws-app', dstIp: '10.30.2.10', protocol: 'icmp', size: 1500, dontFragment: false }).success).toBe(true);
  });

  it('detects routing loops through TTL', () => {
    const c = structuredClone(t);
    const tgw = c.gateways.find((g) => g.id === 'tgw-aws')!;
    const dx = c.gateways.find((g) => g.id === 'dx-tokyo')!;
    tgw.routes = [{ id: 'x', destination: '10.20.0.0/16', target: { type: 'gateway', id: 'dx-tokyo' }, origin: 'static' }];
    dx.routes = [{ id: 'y', destination: '10.20.0.0/16', target: { type: 'gateway', id: 'tgw-aws' }, origin: 'static' }];
    const res = simulatePacket(c, { srcInstanceId: 'i-aws-app', dstIp: '10.20.2.10', protocol: 'icmp' });
    expect(res.dropCode).toBe('TTL_EXCEEDED');
  });

  it('validates requests', () => {
    expect(simulatePacket(t, { srcInstanceId: 'i-aws-app', dstIp: '999.1.1.1', protocol: 'icmp' }).dropCode).toBe('INVALID_REQUEST');
    expect(simulatePacket(t, { srcInstanceId: 'i-aws-app', dstIp: '10.20.2.10', protocol: 'tcp', dstPort: 70000 }).dropCode).toBe('INVALID_REQUEST');
    expect(simulatePacket(t, { srcIp: '10.99.0.1', dstIp: '10.20.2.10', protocol: 'icmp' }).dropCode).toBe('SOURCE_NOT_FOUND');
  });

  it('delivers inside one subnet without routing', () => {
    const s = singleAwsPreset();
    s.instances.push({ id: 'i2', name: 'app-2', kind: 'pod', subnetId: 'sn-aws-private', ip: '10.10.2.11', securityGroupIds: ['sg-aws-app'], listeners: [] });
    const res = simulatePacket(s, { srcInstanceId: 'i2', dstIp: '10.10.2.10', protocol: 'icmp' });
    expect(res.success).toBe(true);
    expect(res.hops.some((h) => h.stage === 'acl-egress')).toBe(false);
  });
});

describe('browser labs', () => {
  it('has at least 10 labs with unique ids', () => {
    expect(BROWSER_LABS.length).toBeGreaterThanOrEqual(10);
    expect(new Set(BROWSER_LABS.map((l) => l.id)).size).toBe(BROWSER_LABS.length);
  });

  for (const lab of BROWSER_LABS) {
    it(`${lab.id}: initial state fails verification`, () => {
      expect(verifyLab(lab, lab.setup()).passed).toBe(false);
    });
  }

  // Apply the documented solution for each lab and prove the checker accepts it.
  const solutions: Record<string, (t: ReturnType<typeof multiCloudPreset>) => void> = {
    'vpc-subnet-design': (t) => {
      (['public', 'private', 'database', 'management'] as const).forEach((tier, i) =>
        t.subnets.push({ id: `s${i}`, name: `aws-${tier}`, vpcId: 'vpc-aws', cidr: `10.10.${i + 1}.0/24`, tier, az: 'tokyo-a' }),
      );
    },
    'ipam-cidr-fix': (t) => {
      t.subnets.find((s) => s.id === 'sn-oci-db')!.cidr = '10.20.3.0/24';
      t.instances.find((i) => i.id === 'i-oci-web')!.ip = '10.20.1.10';
      t.instances.find((i) => i.id === 'i-oci-db')!.ip = '10.20.3.10';
    },
    'internet-gateway': (t) => {
      t.routeTables.find((x) => x.id === 'rt-aws-public')!.routes.push({ id: 'n', destination: '0.0.0.0/0', target: { type: 'gateway', id: 'igw-aws' }, origin: 'static' });
    },
    'nat-gateway': (t) => {
      t.routeTables.find((x) => x.id === 'rt-aws-private')!.routes.push({ id: 'n', destination: '0.0.0.0/0', target: { type: 'gateway', id: 'nat-aws' }, origin: 'static' });
    },
    'longest-prefix-match': (t) => {
      t.routeTables.find((x) => x.id === 'rt-aws-private')!.routes.push({ id: 'n', destination: '10.20.2.0/24', target: { type: 'gateway', id: 'tgw-aws' }, origin: 'static' });
    },
    'security-group-tiers': (t) => {
      t.securityGroups.find((g) => g.id === 'sg-aws-web')!.ingress.push({ id: 'n', protocol: 'tcp', fromPort: 80, toPort: 80, cidr: '0.0.0.0/0' });
      t.securityGroups.find((g) => g.id === 'sg-aws-db')!.ingress = [{ id: 'n2', protocol: 'tcp', fromPort: 5432, toPort: 5432, securityGroupId: 'sg-aws-app' }];
    },
    'nacl-stateless': (t) => {
      t.networkAcls.find((a) => a.id === 'acl-aws-db')!.egress.push({ id: 'n', ruleNo: 110, action: 'allow', protocol: 'tcp', fromPort: 1024, toPort: 65535, cidr: '10.10.2.0/24' });
    },
    'vpc-peering': (t) => {
      t.routeTables.find((x) => x.id === 'rt-aws-private')!.routes.push({ id: 'n', destination: '10.50.0.0/16', target: { type: 'gateway', id: 'pcx-app-shared' }, origin: 'static' });
      t.routeTables.find((x) => x.id === 'rt-shared')!.routes.push({ id: 'n2', destination: '10.10.0.0/16', target: { type: 'gateway', id: 'pcx-app-shared' }, origin: 'static' });
    },
    'peering-non-transitive': (t) => {
      t.gateways.push({ id: 'pcx-a-c', name: 'pcx-a-c', type: 'peering', vpcIds: ['vpc-aws', 'vpc-c'], state: 'up' });
      const rt = t.routeTables.find((x) => x.id === 'rt-aws-private')!;
      rt.routes = rt.routes.filter((x) => x.destination !== '10.60.0.0/16');
      rt.routes.push({ id: 'n', destination: '10.60.0.0/16', target: { type: 'gateway', id: 'pcx-a-c' }, origin: 'static' });
      t.routeTables.find((x) => x.id === 'rt-c')!.routes.push({ id: 'n2', destination: '10.10.0.0/16', target: { type: 'gateway', id: 'pcx-a-c' }, origin: 'static' });
    },
    'hybrid-direct-connect': (t) => {
      t.gateways.find((g) => g.id === 'drg-oci')!.routes!.push({ id: 'n', destination: '10.10.0.0/16', target: { type: 'gateway', id: 'dx-tokyo' }, origin: 'bgp' });
    },
    'dual-region-failover': (t) => {
      const tgw = t.gateways.find((g) => g.id === 'tgw-aws')!;
      tgw.routes = [
        { id: 'a', destination: '10.10.0.0/16', target: { type: 'vpc', id: 'vpc-aws' }, origin: 'static' },
        { id: 'b', destination: '10.20.0.0/16', target: { type: 'gateway', id: 'dx-tokyo' }, origin: 'bgp', metric: 10 },
        { id: 'c', destination: '10.20.0.0/16', target: { type: 'gateway', id: 'dx-osaka' }, origin: 'bgp', metric: 20 },
      ];
    },
  };

  for (const lab of BROWSER_LABS) {
    it(`${lab.id}: documented solution passes verification`, () => {
      const fix = solutions[lab.id];
      expect(fix, `missing solution test for ${lab.id}`).toBeDefined();
      const t = lab.setup();
      fix(t);
      const v = verifyLab(lab, t);
      expect(v.results.filter((r) => !r.pass)).toEqual([]);
      expect(v.passed).toBe(true);
    });
  }
});

describe('asymmetric return path through NAT', () => {
  it('fails the reply when it would be source-NATed by a NAT gateway', () => {
    const t = multiCloudPreset();
    const rt = t.routeTables.find((x) => x.id === 'rt-oci-private')!;
    rt.routes = rt.routes.filter((x) => x.destination !== '10.0.0.0/8');
    const res = simulatePacket(t, { srcInstanceId: 'i-aws-app', dstIp: '10.20.2.10', protocol: 'tcp', dstPort: 8080 });
    expect(res.delivered).toBe(true);
    expect(res.success).toBe(false);
    expect(res.returnCode).toBe('RETURN_PATH');
  });
});
