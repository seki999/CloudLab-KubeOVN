/**
 * Preset teaching topologies. All public addresses come from the RFC 5737
 * documentation ranges (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24) so the
 * examples never point at real hosts.
 */
import type {
  AclRule,
  CloudProvider,
  Gateway,
  Instance,
  LogicalRegion,
  NetworkAcl,
  Route,
  RouteTable,
  SecurityGroup,
  SgRule,
  Subnet,
  SubnetTier,
  Topology,
  Vpc,
} from './model';
import { emptyTopology } from './model';

let seq = 0;
const rid = (p: string) => `${p}-${(++seq).toString(36)}`;

export const r = {
  gw(destination: string, gatewayId: string, origin: Route['origin'] = 'static', metric?: number): Route {
    return { id: rid('r'), destination, target: { type: 'gateway', id: gatewayId }, origin, ...(metric !== undefined ? { metric } : {}) };
  },
  vpc(destination: string, vpcId: string): Route {
    return { id: rid('r'), destination, target: { type: 'vpc', id: vpcId }, origin: 'static' };
  },
  blackhole(destination: string): Route {
    return { id: rid('r'), destination, target: { type: 'blackhole' }, origin: 'static' };
  },
};

export const rule = {
  tcp(port: number | [number, number], cidr: string, description?: string): SgRule {
    const [from, to] = Array.isArray(port) ? port : [port, port];
    return { id: rid('sgr'), protocol: 'tcp', fromPort: from, toPort: to, cidr, description };
  },
  udp(port: number | [number, number], cidr: string, description?: string): SgRule {
    const [from, to] = Array.isArray(port) ? port : [port, port];
    return { id: rid('sgr'), protocol: 'udp', fromPort: from, toPort: to, cidr, description };
  },
  tcpFromSg(port: number, securityGroupId: string, description?: string): SgRule {
    return { id: rid('sgr'), protocol: 'tcp', fromPort: port, toPort: port, securityGroupId, description };
  },
  icmp(cidr: string): SgRule {
    return { id: rid('sgr'), protocol: 'icmp', cidr };
  },
  all(cidr = '0.0.0.0/0'): SgRule {
    return { id: rid('sgr'), protocol: 'all', cidr };
  },
};

export function acl(ruleNo: number, action: 'allow' | 'deny', protocol: AclRule['protocol'], cidr: string, ports?: [number, number]): AclRule {
  return { id: rid('acl'), ruleNo, action, protocol, cidr, ...(ports ? { fromPort: ports[0], toPort: ports[1] } : {}) };
}

/** Small fluent builder used by presets, labs and tests. */
export class TopologyBuilder {
  t: Topology;
  constructor(name: string, description?: string) {
    this.t = emptyTopology(name);
    if (description) this.t.description = description;
  }
  vpc(id: string, name: string, provider: CloudProvider, region: LogicalRegion, cidr: string): this {
    this.t.vpcs.push({ id, name, provider, region, cidr } satisfies Vpc);
    return this;
  }
  subnet(id: string, name: string, vpcId: string, cidr: string, tier: SubnetTier, az: string, routeTableId?: string, networkAclId?: string): this {
    const s: Subnet = { id, name, vpcId, cidr, tier, az };
    if (routeTableId) s.routeTableId = routeTableId;
    if (networkAclId) s.networkAclId = networkAclId;
    this.t.subnets.push(s);
    return this;
  }
  routeTable(id: string, name: string, vpcId: string, routes: Route[] = []): this {
    this.t.routeTables.push({ id, name, vpcId, routes } satisfies RouteTable);
    return this;
  }
  sg(id: string, name: string, vpcId: string, ingress: SgRule[], egress: SgRule[] = [rule.all()]): this {
    this.t.securityGroups.push({ id, name, vpcId, ingress, egress } satisfies SecurityGroup);
    return this;
  }
  nacl(id: string, name: string, vpcId: string, ingress: AclRule[], egress: AclRule[]): this {
    this.t.networkAcls.push({ id, name, vpcId, ingress, egress } satisfies NetworkAcl);
    return this;
  }
  gateway(g: Omit<Gateway, 'state'> & { state?: Gateway['state'] }): this {
    this.t.gateways.push({ state: 'up', ...g });
    return this;
  }
  instance(i: Omit<Instance, 'listeners' | 'securityGroupIds'> & Partial<Pick<Instance, 'listeners' | 'securityGroupIds'>>): this {
    this.t.instances.push({ listeners: [], securityGroupIds: [], ...i });
    return this;
  }
  build(): Topology {
    return structuredClone(this.t);
  }
}

export const INTERNET_CLIENT_IP = '192.0.2.50';
export const EXTERNAL_WEB_IP = '192.0.2.200';

/** AWS-like VPC with the four-tier subnet layout used across the course. */
export function addAwsVpc(b: TopologyBuilder, opts: { wan?: boolean } = {}): TopologyBuilder {
  const wan = opts.wan ?? true;
  b.vpc('vpc-aws', 'aws-tokyo-vpc', 'aws', 'tokyo', '10.10.0.0/16')
    .gateway({ id: 'igw-aws', name: 'aws-igw', type: 'igw', provider: 'aws', region: 'tokyo', vpcIds: ['vpc-aws'] })
    .gateway({ id: 'nat-aws', name: 'aws-natgw-1a', type: 'nat', provider: 'aws', region: 'tokyo', vpcIds: ['vpc-aws'], subnetId: 'sn-aws-public', publicIp: '203.0.113.100' })
    .routeTable('rt-aws-public', 'aws-public-rt', 'vpc-aws', [r.gw('0.0.0.0/0', 'igw-aws'), ...(wan ? [r.gw('10.0.0.0/8', 'tgw-aws')] : [])])
    .routeTable('rt-aws-private', 'aws-private-rt', 'vpc-aws', [r.gw('0.0.0.0/0', 'nat-aws'), ...(wan ? [r.gw('10.0.0.0/8', 'tgw-aws')] : [])])
    .routeTable('rt-aws-db', 'aws-database-rt', 'vpc-aws', wan ? [r.gw('10.20.0.0/16', 'tgw-aws')] : [])
    .routeTable('rt-aws-mgmt', 'aws-management-rt', 'vpc-aws', [r.gw('0.0.0.0/0', 'igw-aws'), ...(wan ? [r.gw('10.0.0.0/8', 'tgw-aws')] : [])])
    .nacl('acl-aws-db', 'aws-database-nacl', 'vpc-aws',
      [acl(100, 'allow', 'tcp', '10.10.2.0/24', [5432, 5432]), acl(110, 'allow', 'tcp', '10.20.0.0/16', [5432, 5432]), acl(120, 'allow', 'icmp', '10.0.0.0/8')],
      [acl(100, 'allow', 'tcp', '10.10.2.0/24', [1024, 65535]), acl(110, 'allow', 'tcp', '10.20.0.0/16', [1024, 65535]), acl(120, 'allow', 'icmp', '10.0.0.0/8')])
    .subnet('sn-aws-public', 'aws-public-1a', 'vpc-aws', '10.10.1.0/24', 'public', 'tokyo-a', 'rt-aws-public')
    .subnet('sn-aws-private', 'aws-private-1a', 'vpc-aws', '10.10.2.0/24', 'private', 'tokyo-a', 'rt-aws-private')
    .subnet('sn-aws-db', 'aws-database-1a', 'vpc-aws', '10.10.3.0/24', 'database', 'tokyo-a', 'rt-aws-db', 'acl-aws-db')
    .subnet('sn-aws-mgmt', 'aws-management-1a', 'vpc-aws', '10.10.4.0/24', 'management', 'tokyo-a', 'rt-aws-mgmt')
    .sg('sg-aws-web', 'aws-web-sg', 'vpc-aws', [rule.tcp(80, '0.0.0.0/0', 'HTTP from anywhere'), rule.tcp(443, '0.0.0.0/0', 'HTTPS from anywhere'), rule.icmp('10.0.0.0/8')])
    .sg('sg-aws-app', 'aws-app-sg', 'vpc-aws', [rule.tcpFromSg(8080, 'sg-aws-web', 'from web tier'), rule.tcp(8080, '10.20.0.0/16', 'from OCI'), rule.icmp('10.0.0.0/8')])
    .sg('sg-aws-db', 'aws-db-sg', 'vpc-aws', [rule.tcpFromSg(5432, 'sg-aws-app', 'PostgreSQL from app tier'), rule.icmp('10.0.0.0/8')])
    .sg('sg-aws-mgmt', 'aws-mgmt-sg', 'vpc-aws', [rule.tcp(22, '192.0.2.0/24', 'SSH from admin network'), rule.icmp('10.0.0.0/8'), rule.udp(162, '10.0.0.0/8', 'SNMP trap'), rule.udp(514, '10.0.0.0/8', 'syslog')])
    .instance({ id: 'i-aws-web', name: 'aws-web-1', kind: 'vm', subnetId: 'sn-aws-public', ip: '10.10.1.10', publicIp: '203.0.113.10', securityGroupIds: ['sg-aws-web'], listeners: [{ protocol: 'tcp', port: 80 }, { protocol: 'tcp', port: 443 }] })
    .instance({ id: 'i-aws-app', name: 'aws-app-1', kind: 'pod', subnetId: 'sn-aws-private', ip: '10.10.2.10', securityGroupIds: ['sg-aws-app'], listeners: [{ protocol: 'tcp', port: 8080 }] })
    .instance({ id: 'i-aws-db', name: 'aws-postgres', kind: 'database', subnetId: 'sn-aws-db', ip: '10.10.3.10', securityGroupIds: ['sg-aws-db'], listeners: [{ protocol: 'tcp', port: 5432 }] })
    .instance({ id: 'i-aws-bastion', name: 'aws-bastion', kind: 'vm', subnetId: 'sn-aws-mgmt', ip: '10.10.4.10', publicIp: '203.0.113.11', securityGroupIds: ['sg-aws-mgmt'], listeners: [{ protocol: 'tcp', port: 22 }, { protocol: 'udp', port: 162 }, { protocol: 'udp', port: 514 }] });
  return b;
}

export function addOciVcn(b: TopologyBuilder, opts: { wan?: boolean } = {}): TopologyBuilder {
  const wan = opts.wan ?? true;
  b.vpc('vpc-oci', 'oci-osaka-vcn', 'oci', 'osaka', '10.20.0.0/16')
    .gateway({ id: 'igw-oci', name: 'oci-internet-gw', type: 'igw', provider: 'oci', region: 'osaka', vpcIds: ['vpc-oci'] })
    .gateway({ id: 'nat-oci', name: 'oci-nat-gw', type: 'nat', provider: 'oci', region: 'osaka', vpcIds: ['vpc-oci'], subnetId: 'sn-oci-public', publicIp: '198.51.100.100' })
    .routeTable('rt-oci-public', 'oci-public-rt', 'vpc-oci', [r.gw('0.0.0.0/0', 'igw-oci'), ...(wan ? [r.gw('10.0.0.0/8', 'drg-oci')] : [])])
    .routeTable('rt-oci-private', 'oci-private-rt', 'vpc-oci', [r.gw('0.0.0.0/0', 'nat-oci'), ...(wan ? [r.gw('10.0.0.0/8', 'drg-oci')] : [])])
    .routeTable('rt-oci-db', 'oci-database-rt', 'vpc-oci', wan ? [r.gw('10.10.0.0/16', 'drg-oci')] : [])
    .routeTable('rt-oci-mgmt', 'oci-management-rt', 'vpc-oci', wan ? [r.gw('10.0.0.0/8', 'drg-oci')] : [])
    .subnet('sn-oci-public', 'oci-public', 'vpc-oci', '10.20.1.0/24', 'public', 'osaka-ad1', 'rt-oci-public')
    .subnet('sn-oci-private', 'oci-private', 'vpc-oci', '10.20.2.0/24', 'private', 'osaka-ad1', 'rt-oci-private')
    .subnet('sn-oci-db', 'oci-database', 'vpc-oci', '10.20.3.0/24', 'database', 'osaka-ad1', 'rt-oci-db')
    .subnet('sn-oci-mgmt', 'oci-management', 'vpc-oci', '10.20.4.0/24', 'management', 'osaka-ad1', 'rt-oci-mgmt')
    .sg('nsg-oci-web', 'oci-web-nsg', 'vpc-oci', [rule.tcp(80, '0.0.0.0/0'), rule.icmp('10.0.0.0/8')])
    .sg('nsg-oci-app', 'oci-app-nsg', 'vpc-oci', [rule.tcp(8080, '10.0.0.0/8', 'from private WAN'), rule.icmp('10.0.0.0/8')])
    .sg('nsg-oci-db', 'oci-db-nsg', 'vpc-oci', [rule.tcp(5432, '10.20.2.0/24'), rule.tcp(1521, '10.20.2.0/24'), rule.icmp('10.0.0.0/8')])
    .sg('nsg-oci-mon', 'oci-monitor-nsg', 'vpc-oci', [rule.udp([161, 162], '10.0.0.0/8'), rule.udp(514, '10.0.0.0/8'), rule.tcp(9090, '10.0.0.0/8'), rule.icmp('10.0.0.0/8')])
    .instance({ id: 'i-oci-web', name: 'oci-web-1', kind: 'vm', subnetId: 'sn-oci-public', ip: '10.20.1.10', publicIp: '198.51.100.10', securityGroupIds: ['nsg-oci-web'], listeners: [{ protocol: 'tcp', port: 80 }] })
    .instance({ id: 'i-oci-app', name: 'oci-app-1', kind: 'pod', subnetId: 'sn-oci-private', ip: '10.20.2.10', securityGroupIds: ['nsg-oci-app'], listeners: [{ protocol: 'tcp', port: 8080 }] })
    .instance({ id: 'i-oci-db', name: 'oci-db', kind: 'database', subnetId: 'sn-oci-db', ip: '10.20.3.10', securityGroupIds: ['nsg-oci-db'], listeners: [{ protocol: 'tcp', port: 5432 }, { protocol: 'tcp', port: 1521 }] })
    .instance({ id: 'i-oci-mon', name: 'oci-monitor', kind: 'pod', subnetId: 'sn-oci-mgmt', ip: '10.20.4.10', securityGroupIds: ['nsg-oci-mon'], listeners: [{ protocol: 'udp', port: 162 }, { protocol: 'udp', port: 514 }, { protocol: 'tcp', port: 9090 }] });
  return b;
}

/** AWS TGW ⇄ Direct Connect (Tokyo primary / Osaka backup) ⇄ OCI DRG + VPN to Azure and GCP. */
export function addVirtualWan(b: TopologyBuilder): TopologyBuilder {
  b.gateway({
    id: 'tgw-aws', name: 'aws-tgw', type: 'tgw', provider: 'aws', region: 'tokyo', vpcIds: ['vpc-aws'], asn: 64512,
    routes: [
      r.vpc('10.10.0.0/16', 'vpc-aws'),
      r.gw('10.20.0.0/16', 'dx-tokyo', 'bgp', 10),
      r.gw('10.20.0.0/16', 'dx-osaka', 'bgp', 20),
      r.gw('10.30.0.0/16', 'vpn-azure', 'bgp'),
      r.gw('10.40.0.0/16', 'vpn-gcp', 'bgp'),
    ],
  })
    .gateway({ id: 'dx-tokyo', name: 'dx-tokyo-primary', type: 'dxgw', region: 'tokyo', vpcIds: [], asn: 64600, latencyMs: 4, mtu: 9001,
      routes: [r.gw('10.20.0.0/16', 'drg-oci', 'bgp'), r.gw('10.0.0.0/8', 'tgw-aws', 'bgp')] })
    .gateway({ id: 'dx-osaka', name: 'dx-osaka-backup', type: 'dxgw', region: 'osaka', vpcIds: [], asn: 64601, latencyMs: 9, mtu: 9001,
      routes: [r.gw('10.20.0.0/16', 'drg-oci', 'bgp'), r.gw('10.0.0.0/8', 'tgw-aws', 'bgp')] })
    .gateway({
      id: 'drg-oci', name: 'oci-drg', type: 'drg', provider: 'oci', region: 'osaka', vpcIds: ['vpc-oci'], asn: 31898,
      routes: [r.vpc('10.20.0.0/16', 'vpc-oci'), r.gw('10.0.0.0/8', 'dx-tokyo', 'bgp', 10), r.gw('10.0.0.0/8', 'dx-osaka', 'bgp', 20)],
    });
  return b;
}

export function addAzureAndGcp(b: TopologyBuilder): TopologyBuilder {
  b.vpc('vpc-azure', 'azure-tokyo-vnet', 'azure', 'tokyo', '10.30.0.0/16')
    .vpc('vpc-gcp', 'gcp-osaka-vpc', 'gcp', 'osaka', '10.40.0.0/16')
    .gateway({ id: 'vpn-azure', name: 'azure-vpn-gw', type: 'vpn', provider: 'azure', region: 'tokyo', vpcIds: ['vpc-azure'], asn: 65515, mtu: 1400, latencyMs: 6,
      routes: [r.vpc('10.30.0.0/16', 'vpc-azure'), r.gw('10.0.0.0/8', 'tgw-aws', 'bgp')] })
    .gateway({ id: 'vpn-gcp', name: 'gcp-ha-vpn', type: 'vpn', provider: 'gcp', region: 'osaka', vpcIds: ['vpc-gcp'], asn: 65520, mtu: 1400, latencyMs: 8,
      routes: [r.vpc('10.40.0.0/16', 'vpc-gcp'), r.gw('10.0.0.0/8', 'tgw-aws', 'bgp')] })
    .routeTable('rt-azure', 'azure-udr', 'vpc-azure', [r.gw('10.0.0.0/8', 'vpn-azure')])
    .routeTable('rt-gcp', 'gcp-routes', 'vpc-gcp', [r.gw('10.0.0.0/8', 'vpn-gcp')])
    .subnet('sn-azure-app', 'azure-app-subnet', 'vpc-azure', '10.30.2.0/24', 'private', 'tokyo-zone1', 'rt-azure')
    .subnet('sn-gcp-app', 'gcp-app-subnet', 'vpc-gcp', '10.40.2.0/24', 'private', 'osaka-a', 'rt-gcp')
    .sg('nsg-azure-app', 'azure-app-nsg', 'vpc-azure', [rule.tcp(8080, '10.0.0.0/8'), rule.icmp('10.0.0.0/8')])
    .sg('fw-gcp-app', 'gcp-allow-internal', 'vpc-gcp', [rule.tcp(8080, '10.0.0.0/8'), rule.icmp('10.0.0.0/8')])
    .instance({ id: 'i-azure-app', name: 'azure-app-1', kind: 'vm', subnetId: 'sn-azure-app', ip: '10.30.2.10', securityGroupIds: ['nsg-azure-app'], listeners: [{ protocol: 'tcp', port: 8080 }] })
    .instance({ id: 'i-gcp-fn', name: 'gcp-function', kind: 'function', subnetId: 'sn-gcp-app', ip: '10.40.2.10', securityGroupIds: ['fw-gcp-app'], listeners: [{ protocol: 'tcp', port: 8080 }] });
  return b;
}

/** Full four-cloud teaching topology used as the default console workspace. */
export function multiCloudPreset(): Topology {
  const b = new TopologyBuilder('multi-cloud-lab', 'AWS (Tokyo) + OCI (Osaka) + Azure + GCP connected through a simulated Virtual WAN.');
  addAwsVpc(b);
  addOciVcn(b);
  addVirtualWan(b);
  addAzureAndGcp(b);
  return b.build();
}

export function singleAwsPreset(): Topology {
  const b = new TopologyBuilder('aws-single-vpc', 'One AWS-style VPC with public / private / database / management subnets.');
  addAwsVpc(b, { wan: false });
  return b.build();
}

export const PRESETS: Record<string, { label: string; build: () => Topology }> = {
  'multi-cloud': { label: 'Multi-cloud (AWS + OCI + Azure + GCP)', build: multiCloudPreset },
  'aws-single': { label: 'Single AWS-style VPC', build: singleAwsPreset },
};
