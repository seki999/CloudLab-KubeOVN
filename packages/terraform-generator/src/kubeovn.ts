/**
 * Convert the teaching topology into Kube-OVN manifests for the LIVE LAB cluster.
 *
 * Mapping (approximate — see docs/service-mapping.md):
 *   VPC / VCN / VNet      -> kubeovn.io/v1 Vpc
 *   Subnet                -> kubeovn.io/v1 Subnet (+ one Namespace bound to it)
 *   Security Group        -> kubeovn.io/v1 SecurityGroup (pods opt in via annotations)
 *   Network ACL           -> Subnet.spec.acls (OVN ACL match syntax)
 *   VPC Peering           -> Vpc.spec.vpcPeerings + staticRoutes
 *   Instance (vm/pod/...) -> Pod with fixed IP annotation
 * NOT generated (needs Phase 3/4 components): IGW / NAT GW (VpcNatGateway + EIP need an
 * external network via Multus), TGW / DRG / DX (FRRouting + BGP), cloud managed services.
 */
import type { NetworkAcl, RuleProtocol, SecurityGroup, Topology } from '@cloudlab/network-simulator';
import { nthIp } from '@cloudlab/network-simulator';
import { toYamlDocuments } from './yaml';
import type { Json } from './yaml';

export const MANAGED_LABELS = {
  'app.kubernetes.io/part-of': 'cloudlab-kubeovn',
  'cloudlab.io/managed': 'true',
};

export interface KubeOvnOptions {
  /** value of the cloudlab.io/lab label, used by cleanup */
  lab?: string;
  /** prefix for every cluster-scoped name (avoid collisions with non-lab objects) */
  prefix?: string;
  /** image used for instance pods */
  image?: string;
  includePods?: boolean;
}

/** RFC 1123 label: lowercase alphanumerics and '-', max 63 chars. */
export function k8sName(...parts: string[]): string {
  const n = parts
    .join('-')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return n.slice(0, 63).replace(/-$/, '');
}

function ovnProto(p: RuleProtocol): 'tcp' | 'udp' | 'icmp' | 'all' {
  return p;
}

function aclMatch(direction: 'ingress' | 'egress', proto: RuleProtocol, cidr: string, from?: number, to?: number): string {
  const peer = direction === 'ingress' ? `ip4.src == ${cidr}` : `ip4.dst == ${cidr}`;
  const parts = [peer];
  if (proto === 'icmp') parts.push('icmp4');
  if (proto === 'tcp' || proto === 'udp') {
    const port = direction === 'ingress' ? `${proto}.dst` : `${proto}.dst`;
    if (from !== undefined) {
      const t = to ?? from;
      parts.push(t === from ? `${port} == ${from}` : `${port} >= ${from} && ${port} <= ${t}`);
    } else parts.push(proto);
  }
  if (proto === 'all') parts.push('ip4');
  return parts.join(' && ');
}

function subnetAcls(acl: NetworkAcl | undefined, subnetCidr: string): Json[] | undefined {
  if (!acl) return undefined;
  const out: Json[] = [];
  // OVN: higher priority wins; NACL: lower rule number wins.
  const prio = (ruleNo: number) => Math.max(1001, 3000 - ruleNo);
  for (const r of acl.ingress) {
    out.push({
      action: r.action === 'allow' ? 'allow' : 'drop',
      direction: 'to-lport',
      match: `${aclMatch('ingress', r.protocol, r.cidr, r.fromPort, r.toPort)} && ip4.dst == ${subnetCidr}`,
      priority: prio(r.ruleNo),
    });
  }
  for (const r of acl.egress) {
    out.push({
      action: r.action === 'allow' ? 'allow' : 'drop',
      direction: 'from-lport',
      match: `${aclMatch('egress', r.protocol, r.cidr, r.fromPort, r.toPort)} && ip4.src == ${subnetCidr}`,
      priority: prio(r.ruleNo),
    });
  }
  // implicit deny of the NACL model, scoped to traffic crossing the subnet boundary
  out.push({ action: 'drop', direction: 'to-lport', match: `ip4.dst == ${subnetCidr} && ip4.src != ${subnetCidr}`, priority: 1000 });
  out.push({ action: 'drop', direction: 'from-lport', match: `ip4.src == ${subnetCidr} && ip4.dst != ${subnetCidr}`, priority: 1000 });
  return out;
}

function sgRules(sg: SecurityGroup, dir: 'ingress' | 'egress', names: Map<string, string>): Json[] {
  return sg[dir].map((r, i) => {
    const base: Record<string, Json> = {
      ipVersion: 'ipv4',
      policy: 'allow',
      priority: Math.min(200, i + 1),
      protocol: ovnProto(r.protocol),
    };
    if (r.securityGroupId) {
      base.remoteType = 'securityGroup';
      base.remoteSecurityGroup = names.get(r.securityGroupId) ?? r.securityGroupId;
    } else {
      base.remoteType = 'address';
      base.remoteAddress = r.cidr ?? '0.0.0.0/0';
    }
    if ((r.protocol === 'tcp' || r.protocol === 'udp') && r.fromPort !== undefined) {
      base.portRangeMin = r.fromPort;
      base.portRangeMax = r.toPort ?? r.fromPort;
    }
    return base;
  });
}

export function generateKubeOvnManifests(t: Topology, opts: KubeOvnOptions = {}): string {
  const prefix = opts.prefix ?? 'cl';
  const lab = k8sName(opts.lab ?? t.name);
  const labels = { ...MANAGED_LABELS, 'cloudlab.io/lab': lab };
  const image = opts.image ?? 'docker.io/library/busybox:1.36';
  const docs: Json[] = [];
  const vpcName = new Map(t.vpcs.map((v) => [v.id, k8sName(prefix, v.name)]));
  const subnetName = new Map(t.subnets.map((s) => [s.id, k8sName(prefix, s.name)]));
  const nsName = new Map(t.subnets.map((s) => [s.id, k8sName(prefix, s.name)]));
  const sgName = new Map(t.securityGroups.map((g) => [g.id, k8sName(prefix, g.name)]));

  // peering: allocate a /30 link per peering connection from 169.254.100.0/24
  const peerings = t.gateways.filter((g) => g.type === 'peering' && g.vpcIds.length === 2);
  const peerIps = new Map<string, Record<string, string>>();
  peerings.forEach((p, i) => {
    const base = 4 * i;
    peerIps.set(p.id, { [p.vpcIds[0]]: `169.254.100.${base + 1}`, [p.vpcIds[1]]: `169.254.100.${base + 2}` });
  });

  for (const v of t.vpcs) {
    const subnets = t.subnets.filter((s) => s.vpcId === v.id);
    const vpcPeerings: Json[] = [];
    const staticRoutes: Json[] = [];
    for (const p of peerings.filter((x) => x.vpcIds.includes(v.id))) {
      const remote = p.vpcIds.find((x) => x !== v.id)!;
      const ips = peerIps.get(p.id)!;
      vpcPeerings.push({ remoteVpc: vpcName.get(remote) ?? remote, localConnectIP: `${ips[v.id]}/30` });
    }
    // Kube-OVN VPCs have ONE logical router: merge peering routes of all route tables.
    const seen = new Set<string>();
    for (const rt of t.routeTables.filter((x) => x.vpcId === v.id)) {
      for (const r of rt.routes) {
        if (r.target.type !== 'gateway') continue;
        const p = peerings.find((x) => x.id === r.target.id);
        if (!p || seen.has(r.destination)) continue;
        seen.add(r.destination);
        const remote = p.vpcIds.find((x) => x !== v.id)!;
        staticRoutes.push({ cidr: r.destination, nextHopIP: peerIps.get(p.id)![remote], policy: 'policyDst' });
      }
    }
    docs.push({
      apiVersion: 'kubeovn.io/v1',
      kind: 'Vpc',
      metadata: { name: vpcName.get(v.id)!, labels: { ...labels, 'cloudlab.io/provider': v.provider, 'cloudlab.io/region': v.region } },
      spec: {
        namespaces: subnets.map((s) => nsName.get(s.id)!),
        ...(staticRoutes.length ? { staticRoutes } : {}),
        ...(vpcPeerings.length ? { vpcPeerings } : {}),
      },
    });
  }

  for (const s of t.subnets) {
    docs.push({
      apiVersion: 'v1',
      kind: 'Namespace',
      metadata: { name: nsName.get(s.id)!, labels: { ...labels, 'cloudlab.io/tier': s.tier } },
    });
  }

  for (const s of t.subnets) {
    const acls = subnetAcls(t.networkAcls.find((a) => a.id === s.networkAclId), s.cidr);
    docs.push({
      apiVersion: 'kubeovn.io/v1',
      kind: 'Subnet',
      metadata: { name: subnetName.get(s.id)!, labels: { ...labels, 'cloudlab.io/tier': s.tier } },
      spec: {
        vpc: vpcName.get(s.vpcId) ?? s.vpcId,
        cidrBlock: s.cidr,
        gateway: nthIp(s.cidr, 1),
        protocol: 'IPv4',
        namespaces: [nsName.get(s.id)!],
        ...(acls ? { acls } : {}),
      },
    });
  }

  for (const g of t.securityGroups) {
    docs.push({
      apiVersion: 'kubeovn.io/v1',
      kind: 'SecurityGroup',
      metadata: { name: sgName.get(g.id)!, labels },
      spec: {
        allowSameGroupTraffic: true,
        ingressRules: sgRules(g, 'ingress', sgName),
        egressRules: sgRules(g, 'egress', sgName),
      },
    });
  }

  if (opts.includePods ?? true) {
    for (const i of t.instances) {
      const tcp = i.listeners.filter((l) => l.protocol === 'tcp').map((l) => l.port);
      const cmd = tcp.length
        ? `${tcp.map((p) => `mkdir -p /www/${p} && echo ${i.name}:${p} > /www/${p}/index.html && httpd -p ${p} -h /www/${p}`).join(' && ')} && exec sleep 2147483647`
        : 'exec sleep 2147483647';
      docs.push({
        apiVersion: 'v1',
        kind: 'Pod',
        metadata: {
          name: k8sName(i.name),
          namespace: nsName.get(i.subnetId)!,
          labels: { ...labels, 'cloudlab.io/instance-kind': i.kind },
          annotations: {
            'ovn.kubernetes.io/logical_switch': subnetName.get(i.subnetId)!,
            'ovn.kubernetes.io/ip_address': i.ip,
            ...(i.securityGroupIds.length
              ? { 'ovn.kubernetes.io/port_security': 'true', 'ovn.kubernetes.io/security_groups': i.securityGroupIds.map((x) => sgName.get(x) ?? x).join(',') }
              : {}),
          },
        },
        spec: {
          automountServiceAccountToken: false,
          terminationGracePeriodSeconds: 1,
          containers: [
            {
              name: 'workload',
              image,
              command: ['sh', '-c', cmd],
              resources: { requests: { cpu: '10m', memory: '16Mi' }, limits: { cpu: '100m', memory: '64Mi' } },
              securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'], add: ['NET_BIND_SERVICE'] } },
            },
          ],
        },
      });
    }
  }

  const skipped = t.gateways.filter((g) => g.type !== 'peering').map((g) => `${g.name} (${g.type})`);
  const header = [
    'CloudLab-KubeOVN — generated Kube-OVN manifests (LIVE LAB input).',
    `Topology: ${t.name}. Generated by @cloudlab/terraform-generator.`,
    'Apply ONLY to the dedicated CloudLab cluster:  kubectl --context cloudlab apply -f <file>',
    'Cleanup:  kubectl --context cloudlab delete pod,subnet,securitygroup,vpc,namespace -l cloudlab.io/lab=' + lab,
    'NOTE: Kube-OVN routes are per-VPC (one logical router), not per subnet like AWS route tables.',
    ...(skipped.length ? [`Not generated (need VpcNatGateway/EIP or FRRouting, later phases): ${skipped.join(', ')}`] : []),
  ].join('\n');
  return toYamlDocuments(docs, header);
}
