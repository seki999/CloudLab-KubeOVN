/**
 * Cloud resource model used by the browser simulator.
 *
 * IMPORTANT: this is a TEACHING ABSTRACTION. It borrows vocabulary from AWS / OCI /
 * Azure / GCP so learners can map concepts, but it is NOT compatible with any real
 * cloud provider API and nothing here creates real infrastructure.
 */

export type CloudProvider = 'aws' | 'oci' | 'azure' | 'gcp' | 'onprem';

/** Logical regions of the lab (not real cloud regions). */
export type LogicalRegion = 'tokyo' | 'osaka';

export type SubnetTier = 'public' | 'private' | 'database' | 'management';

export type L4Protocol = 'tcp' | 'udp' | 'icmp';
export type RuleProtocol = L4Protocol | 'all';

/** Application-level protocols offered by Packet Journey; each maps to L4 + default port. */
export type AppProtocol =
  | 'icmp'
  | 'tcp'
  | 'udp'
  | 'http'
  | 'https'
  | 'dns'
  | 'snmp-get'
  | 'snmp-trap'
  | 'syslog';

export interface Vpc {
  id: string;
  name: string;
  provider: CloudProvider;
  region: LogicalRegion;
  cidr: string;
}

export interface Subnet {
  id: string;
  name: string;
  vpcId: string;
  cidr: string;
  tier: SubnetTier;
  az: string;
  routeTableId?: string;
  networkAclId?: string;
}

export type RouteTargetType = 'local' | 'gateway' | 'vpc' | 'blackhole';

export interface RouteTarget {
  type: RouteTargetType;
  /** gateway id (type=gateway) or vpc attachment id (type=vpc, only inside router-type gateways). */
  id?: string;
}

export type RouteOrigin = 'local' | 'static' | 'bgp';

export interface Route {
  id: string;
  destination: string;
  target: RouteTarget;
  /** static routes stay installed when the next hop dies; bgp routes are withdrawn. */
  origin: RouteOrigin;
  /** lower is preferred among routes with the same prefix length (models BGP local-pref / AS path tiebreak). */
  metric?: number;
}

export interface RouteTable {
  id: string;
  name: string;
  vpcId: string;
  routes: Route[];
}

export interface SgRule {
  id: string;
  protocol: RuleProtocol;
  fromPort?: number;
  toPort?: number;
  /** CIDR peer. Exactly one of cidr / securityGroupId should be set. */
  cidr?: string;
  /** Reference another security group as the peer (AWS style "source SG"). */
  securityGroupId?: string;
  description?: string;
}

export interface SecurityGroup {
  id: string;
  name: string;
  vpcId: string;
  ingress: SgRule[];
  egress: SgRule[];
}

export interface AclRule {
  id: string;
  ruleNo: number;
  protocol: RuleProtocol;
  fromPort?: number;
  toPort?: number;
  cidr: string;
  action: 'allow' | 'deny';
}

export interface NetworkAcl {
  id: string;
  name: string;
  vpcId: string;
  ingress: AclRule[];
  egress: AclRule[];
}

export type GatewayType =
  | 'igw' // Internet Gateway
  | 'nat' // NAT Gateway
  | 'peering' // VPC Peering connection
  | 'tgw' // AWS Transit Gateway (teaching model)
  | 'drg' // OCI Dynamic Routing Gateway (teaching model)
  | 'vgw' // AWS Virtual Private Gateway (teaching model)
  | 'dxgw' // Direct Connect Gateway / virtual private line endpoint (teaching model)
  | 'vpn'; // IPSec / WireGuard VPN endpoint (teaching model)

/** Gateways that own a route table and forward between attachments. */
export const ROUTER_GATEWAYS: GatewayType[] = ['tgw', 'drg', 'vgw', 'dxgw', 'vpn'];

export interface Gateway {
  id: string;
  name: string;
  type: GatewayType;
  provider?: CloudProvider;
  region?: LogicalRegion;
  /** Attached VPCs. igw/nat/vgw: one; peering: exactly two; tgw/drg: many. */
  vpcIds: string[];
  /** NAT gateway placement (must be a public subnet). */
  subnetId?: string;
  /** NAT gateway / EIP public address. */
  publicIp?: string;
  /** Route table of router-type gateways (tgw, drg, vgw, dxgw, vpn). */
  routes?: Route[];
  state: 'up' | 'down';
  /** Link MTU (bytes). Packets larger than this with DF set are dropped. */
  mtu?: number;
  /** Simulated one-way latency contribution in milliseconds (teaching value, not measured). */
  latencyMs?: number;
  asn?: number;
}

export type InstanceKind =
  | 'vm'
  | 'pod'
  | 'database'
  | 'function'
  | 'loadbalancer'
  | 'apigateway'
  | 'device';

export interface Listener {
  protocol: L4Protocol;
  port: number;
}

export interface Instance {
  id: string;
  name: string;
  kind: InstanceKind;
  subnetId: string;
  ip: string;
  publicIp?: string;
  securityGroupIds: string[];
  listeners: Listener[];
}

export interface Topology {
  schema: 'cloudlab.topology/v1';
  name: string;
  description?: string;
  vpcs: Vpc[];
  subnets: Subnet[];
  routeTables: RouteTable[];
  securityGroups: SecurityGroup[];
  networkAcls: NetworkAcl[];
  gateways: Gateway[];
  instances: Instance[];
}

export function emptyTopology(name = 'untitled'): Topology {
  return {
    schema: 'cloudlab.topology/v1',
    name,
    vpcs: [],
    subnets: [],
    routeTables: [],
    securityGroups: [],
    networkAcls: [],
    gateways: [],
    instances: [],
  };
}

export const APP_PROTOCOLS: Record<AppProtocol, { l4: L4Protocol; port?: number; label: string; osi: number; oneWay?: boolean }> = {
  icmp: { l4: 'icmp', label: 'ICMP (ping)', osi: 3 },
  tcp: { l4: 'tcp', label: 'TCP', osi: 4 },
  udp: { l4: 'udp', label: 'UDP', osi: 4 },
  http: { l4: 'tcp', port: 80, label: 'HTTP', osi: 7 },
  https: { l4: 'tcp', port: 443, label: 'HTTPS (TLS)', osi: 7 },
  dns: { l4: 'udp', port: 53, label: 'DNS', osi: 7 },
  'snmp-get': { l4: 'udp', port: 161, label: 'SNMP GET', osi: 7 },
  'snmp-trap': { l4: 'udp', port: 162, label: 'SNMP Trap', osi: 7, oneWay: true },
  syslog: { l4: 'udp', port: 514, label: 'Syslog', osi: 7, oneWay: true },
};

export const PROVIDER_TERMS: Record<CloudProvider, { network: string; securityGroup: string; acl: string; label: string }> = {
  aws: { network: 'VPC', securityGroup: 'Security Group', acl: 'Network ACL', label: 'AWS (simulated)' },
  oci: { network: 'VCN', securityGroup: 'Network Security Group', acl: 'Security List', label: 'OCI (simulated)' },
  azure: { network: 'VNet', securityGroup: 'NSG', acl: 'NSG (subnet)', label: 'Azure (simulated)' },
  gcp: { network: 'VPC Network', securityGroup: 'Firewall Rule (tag)', acl: 'Firewall Policy', label: 'GCP (simulated)' },
  onprem: { network: 'On-prem network', securityGroup: 'Host firewall', acl: 'Router ACL', label: 'On-prem (simulated)' },
};
