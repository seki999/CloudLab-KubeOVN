import type { Gateway, Route, SgRule, Topology, Vpc } from '@cloudlab/network-simulator';
import { attr, blank, block, comment, list, object, q, ref, renderFile, tfName } from './hcl';
import type { Block, Comment, Item } from './hcl';

const DISCLAIMER =
  'Teaching reference generated from a SIMULATED topology. It has not been applied to a real cloud account.\n' +
  'Review every resource, pricing and region before use. CloudLab never applies cloud-provider Terraform automatically.';

function tags(t: Topology, name: string): string {
  return object([
    ['Name', q(name)],
    ['Project', q('cloudlab-kubeovn')],
    ['Lab', q(t.name)],
  ]);
}

/* ----------------------------------------------------------------- local lab */

export interface LocalLabOptions {
  manifestFile?: string;
}

/**
 * Terraform root module for the LOCAL lab: applies the generated Kube-OVN manifests to
 * the dedicated CloudLab cluster with the hashicorp/kubernetes provider.
 */
export function generateLocalLabTerraform(opts: LocalLabOptions = {}): string {
  const file = opts.manifestFile ?? 'cloudlab-kubeovn.yaml';
  const items: (Block | Comment)[] = [
    comment(
      'CloudLab-KubeOVN local lab — applies Kube-OVN manifests to the dedicated lab cluster.\n' +
        'Usage: terraform init && terraform plan -out tfplan && terraform apply tfplan\n' +
        'Requires the Kube-OVN CRDs to be installed (kubernetes_manifest reads the CRD schema at plan time).',
    ),
    block('terraform', [], [
      attr('required_version', q('>= 1.6.0')),
      block('required_providers', [], [
        attr('kubernetes', object([
          ['source', q('hashicorp/kubernetes')],
          ['version', q('~> 2.36')],
        ])),
      ]),
    ]),
    block('variable', ['kubeconfig_path'], [
      attr('description', q('Kubeconfig of the dedicated CloudLab cluster (never a production cluster).')),
      attr('type', 'string'),
      attr('default', q('~/.kube/cloudlab-config')),
    ]),
    block('variable', ['kube_context'], [
      attr('description', q('Context name inside the kubeconfig.')),
      attr('type', 'string'),
      attr('default', q('cloudlab')),
      blank(),
      block('validation', [], [
        attr('condition', 'can(regex("^cloudlab", var.kube_context))'),
        attr('error_message', q('Refusing to run: the context name must start with "cloudlab" (dedicated lab cluster only).')),
      ]),
    ]),
    block('provider', ['kubernetes'], [
      attr('config_path', 'pathexpand(var.kubeconfig_path)'),
      attr('config_context', 'var.kube_context'),
    ]),
    block('locals', [], [
      attr('documents', `[for d in split("\\n---\\n", file("\${path.module}/${file}")) : yamldecode(d) if trimspace(replace(d, "/(?m)^#.*$/", "")) != ""]`),
      attr('manifests', '{ for m in local.documents : "${m.kind}/${try(m.metadata.namespace, "_")}/${m.metadata.name}" => m }'),
    ]),
    block('resource', ['kubernetes_manifest', 'cloudlab'], [
      attr('for_each', 'local.manifests'),
      attr('manifest', 'each.value'),
    ]),
    block('output', ['managed_objects'], [
      attr('description', q('Objects managed by this root module.')),
      attr('value', 'keys(local.manifests)'),
    ]),
  ];
  return renderFile(items);
}

/* ----------------------------------------------------------------------- AWS */

const AZ_MAP: Record<string, string> = {
  'tokyo-a': 'ap-northeast-1a',
  'tokyo-c': 'ap-northeast-1c',
  'tokyo-d': 'ap-northeast-1d',
  'osaka-a': 'ap-northeast-3a',
  'osaka-b': 'ap-northeast-3b',
};

function awsRouteTarget(g: Gateway | undefined): [string, string] | null {
  if (!g) return null;
  const n = tfName(g.id);
  switch (g.type) {
    case 'igw':
      return ['gateway_id', ref('aws_internet_gateway', n)];
    case 'nat':
      return ['nat_gateway_id', ref('aws_nat_gateway', n)];
    case 'peering':
      return ['vpc_peering_connection_id', ref('aws_vpc_peering_connection', n)];
    case 'tgw':
      return ['transit_gateway_id', ref('aws_ec2_transit_gateway', n)];
    case 'vgw':
      return ['gateway_id', ref('aws_vpn_gateway', n)];
    default:
      return null;
  }
}

function awsSgRule(t: Topology, sgRes: string, r: SgRule, dir: 'ingress' | 'egress', i: number): Block {
  const type = dir === 'ingress' ? 'aws_vpc_security_group_ingress_rule' : 'aws_vpc_security_group_egress_rule';
  const body: Item[] = [attr('security_group_id', ref('aws_security_group', sgRes))];
  body.push(attr('ip_protocol', q(r.protocol === 'all' ? '-1' : r.protocol)));
  if ((r.protocol === 'tcp' || r.protocol === 'udp') && r.fromPort !== undefined) {
    body.push(attr('from_port', String(r.fromPort)), attr('to_port', String(r.toPort ?? r.fromPort)));
  }
  if (r.protocol === 'icmp') body.push(attr('from_port', '-1'), attr('to_port', '-1'));
  if (r.securityGroupId) {
    const peer = t.securityGroups.find((g) => g.id === r.securityGroupId);
    body.push(attr('referenced_security_group_id', ref('aws_security_group', tfName(peer?.id ?? r.securityGroupId))));
  } else body.push(attr('cidr_ipv4', q(r.cidr ?? '0.0.0.0/0')));
  if (r.description) body.push(attr('description', q(r.description)));
  return block('resource', [type, `${sgRes}_${dir}_${i}`], body);
}

export function generateAwsReference(t: Topology): string {
  const vpcs = t.vpcs.filter((v) => v.provider === 'aws');
  const vpcIds = new Set(vpcs.map((v) => v.id));
  const items: (Block | Comment)[] = [
    comment(DISCLAIMER),
    block('terraform', [], [
      attr('required_version', q('>= 1.6.0')),
      block('required_providers', [], [attr('aws', object([['source', q('hashicorp/aws')], ['version', q('~> 6.0')]]))]),
    ]),
    block('provider', ['aws'], [attr('region', 'var.region')]),
    block('variable', ['region'], [attr('type', 'string'), attr('default', q('ap-northeast-1'))]),
  ];

  for (const v of vpcs) {
    const n = tfName(v.id);
    items.push(block('resource', ['aws_vpc', n], [
      attr('cidr_block', q(v.cidr)),
      attr('enable_dns_support', 'true'),
      attr('enable_dns_hostnames', 'true'),
      attr('tags', tags(t, v.name)),
    ]));
  }
  for (const s of t.subnets.filter((x) => vpcIds.has(x.vpcId))) {
    items.push(block('resource', ['aws_subnet', tfName(s.id)], [
      attr('vpc_id', ref('aws_vpc', tfName(s.vpcId))),
      attr('cidr_block', q(s.cidr)),
      attr('availability_zone', q(AZ_MAP[s.az] ?? 'ap-northeast-1a')),
      attr('map_public_ip_on_launch', s.tier === 'public' ? 'true' : 'false'),
      attr('tags', tags(t, s.name)),
    ]));
  }
  for (const g of t.gateways) {
    const n = tfName(g.id);
    if (g.type === 'igw' && vpcIds.has(g.vpcIds[0])) {
      items.push(block('resource', ['aws_internet_gateway', n], [attr('vpc_id', ref('aws_vpc', tfName(g.vpcIds[0]))), attr('tags', tags(t, g.name))]));
    }
    if (g.type === 'nat' && vpcIds.has(g.vpcIds[0]) && g.subnetId) {
      items.push(block('resource', ['aws_eip', `${n}_eip`], [attr('domain', q('vpc')), attr('tags', tags(t, `${g.name}-eip`))]));
      items.push(block('resource', ['aws_nat_gateway', n], [
        attr('allocation_id', ref('aws_eip', `${n}_eip`)),
        attr('subnet_id', ref('aws_subnet', tfName(g.subnetId))),
        attr('tags', tags(t, g.name)),
      ]));
    }
    if (g.type === 'peering' && g.vpcIds.every((x) => vpcIds.has(x))) {
      items.push(block('resource', ['aws_vpc_peering_connection', n], [
        attr('vpc_id', ref('aws_vpc', tfName(g.vpcIds[0]))),
        attr('peer_vpc_id', ref('aws_vpc', tfName(g.vpcIds[1]))),
        attr('auto_accept', 'true'),
        attr('tags', tags(t, g.name)),
      ]));
    }
    if (g.type === 'tgw' && g.vpcIds.some((x) => vpcIds.has(x))) {
      items.push(block('resource', ['aws_ec2_transit_gateway', n], [
        attr('amazon_side_asn', String(g.asn ?? 64512)),
        attr('description', q(g.name)),
        attr('tags', tags(t, g.name)),
      ]));
      for (const vid of g.vpcIds.filter((x) => vpcIds.has(x))) {
        const subnetIds = t.subnets.filter((s) => s.vpcId === vid && s.tier === 'private').map((s) => ref('aws_subnet', tfName(s.id)));
        items.push(block('resource', ['aws_ec2_transit_gateway_vpc_attachment', `${n}_${tfName(vid)}`], [
          attr('transit_gateway_id', ref('aws_ec2_transit_gateway', n)),
          attr('vpc_id', ref('aws_vpc', tfName(vid))),
          attr('subnet_ids', list(subnetIds)),
        ]));
      }
    }
    if (['dxgw', 'drg', 'vpn'].includes(g.type)) {
      items.push(comment(`${g.name} (${g.type}) is a teaching model of a private line / remote gateway. Real equivalents\n(aws_dx_gateway, aws_dx_private_virtual_interface, aws_vpn_connection) need a physical\nconnection or a customer gateway and are intentionally not generated.`));
    }
  }
  for (const rt of t.routeTables.filter((x) => vpcIds.has(x.vpcId))) {
    const n = tfName(rt.id);
    items.push(block('resource', ['aws_route_table', n], [attr('vpc_id', ref('aws_vpc', tfName(rt.vpcId))), attr('tags', tags(t, rt.name))]));
    rt.routes.forEach((r: Route, i) => {
      const target = r.target.type === 'gateway' ? awsRouteTarget(t.gateways.find((g) => g.id === r.target.id)) : null;
      if (!target) {
        items.push(comment(`Route ${r.destination} -> ${r.target.type}${r.target.id ? `:${r.target.id}` : ''} has no direct AWS equivalent here (skipped).`));
        return;
      }
      items.push(block('resource', ['aws_route', `${n}_${i}`], [
        attr('route_table_id', ref('aws_route_table', n)),
        attr('destination_cidr_block', q(r.destination)),
        attr(target[0], target[1]),
      ]));
    });
  }
  for (const s of t.subnets.filter((x) => vpcIds.has(x.vpcId) && x.routeTableId)) {
    items.push(block('resource', ['aws_route_table_association', tfName(s.id)], [
      attr('subnet_id', ref('aws_subnet', tfName(s.id))),
      attr('route_table_id', ref('aws_route_table', tfName(s.routeTableId!))),
    ]));
  }
  for (const a of t.networkAcls.filter((x) => vpcIds.has(x.vpcId))) {
    const n = tfName(a.id);
    const subnetIds = t.subnets.filter((s) => s.networkAclId === a.id).map((s) => ref('aws_subnet', tfName(s.id)));
    items.push(block('resource', ['aws_network_acl', n], [
      attr('vpc_id', ref('aws_vpc', tfName(a.vpcId))),
      attr('subnet_ids', list(subnetIds)),
      attr('tags', tags(t, a.name)),
    ]));
    (['ingress', 'egress'] as const).forEach((dir) =>
      a[dir].forEach((r) => {
        const body: Item[] = [
          attr('network_acl_id', ref('aws_network_acl', n)),
          attr('rule_number', String(r.ruleNo)),
          attr('egress', dir === 'egress' ? 'true' : 'false'),
          attr('protocol', q(r.protocol === 'all' ? '-1' : r.protocol)),
          attr('rule_action', q(r.action)),
          attr('cidr_block', q(r.cidr)),
        ];
        if ((r.protocol === 'tcp' || r.protocol === 'udp') && r.fromPort !== undefined) {
          body.push(attr('from_port', String(r.fromPort)), attr('to_port', String(r.toPort ?? r.fromPort)));
        }
        if (r.protocol === 'icmp') body.push(attr('icmp_type', '-1'), attr('icmp_code', '-1'));
        items.push(block('resource', ['aws_network_acl_rule', `${n}_${dir}_${r.ruleNo}`], body));
      }),
    );
  }
  for (const g of t.securityGroups.filter((x) => vpcIds.has(x.vpcId))) {
    const n = tfName(g.id);
    items.push(block('resource', ['aws_security_group', n], [
      attr('name', q(g.name)),
      attr('description', q(`CloudLab ${g.name}`)),
      attr('vpc_id', ref('aws_vpc', tfName(g.vpcId))),
      attr('tags', tags(t, g.name)),
    ]));
    g.ingress.forEach((r, i) => items.push(awsSgRule(t, n, r, 'ingress', i)));
    g.egress.forEach((r, i) => items.push(awsSgRule(t, n, r, 'egress', i)));
  }
  if (vpcs.length === 0) items.push(comment('No AWS-style VPC in this topology.'));
  return renderFile(items);
}

/* ----------------------------------------------------------------------- OCI */

export function generateOciReference(t: Topology): string {
  const vcns = t.vpcs.filter((v) => v.provider === 'oci');
  const ids = new Set(vcns.map((v) => v.id));
  const items: (Block | Comment)[] = [
    comment(DISCLAIMER),
    block('terraform', [], [
      attr('required_version', q('>= 1.6.0')),
      block('required_providers', [], [attr('oci', object([['source', q('oracle/oci')], ['version', q('~> 7.0')]]))]),
    ]),
    block('variable', ['compartment_ocid'], [attr('type', 'string'), attr('description', q('Target compartment OCID.'))]),
  ];
  for (const v of vcns) {
    items.push(block('resource', ['oci_core_vcn', tfName(v.id)], [
      attr('compartment_id', 'var.compartment_ocid'),
      attr('cidr_blocks', list([q(v.cidr)])),
      attr('display_name', q(v.name)),
      attr('dns_label', q(v.name.replace(/[^a-z0-9]/gi, '').slice(0, 15).toLowerCase() || 'vcn')),
    ]));
  }
  for (const g of t.gateways.filter((x) => x.vpcIds.some((v) => ids.has(v)))) {
    const n = tfName(g.id);
    const vcn = ref('oci_core_vcn', tfName(g.vpcIds.find((v) => ids.has(v))!));
    if (g.type === 'igw') items.push(block('resource', ['oci_core_internet_gateway', n], [attr('compartment_id', 'var.compartment_ocid'), attr('vcn_id', vcn), attr('display_name', q(g.name))]));
    if (g.type === 'nat') items.push(block('resource', ['oci_core_nat_gateway', n], [attr('compartment_id', 'var.compartment_ocid'), attr('vcn_id', vcn), attr('display_name', q(g.name))]));
    if (g.type === 'drg') {
      items.push(block('resource', ['oci_core_drg', n], [attr('compartment_id', 'var.compartment_ocid'), attr('display_name', q(g.name))]));
      items.push(block('resource', ['oci_core_drg_attachment', `${n}_attachment`], [attr('drg_id', ref('oci_core_drg', n)), attr('vcn_id', vcn)]));
    }
  }
  const ociTarget = (g?: Gateway): string | null => {
    if (!g) return null;
    const n = tfName(g.id);
    return g.type === 'igw' ? ref('oci_core_internet_gateway', n) : g.type === 'nat' ? ref('oci_core_nat_gateway', n) : g.type === 'drg' ? ref('oci_core_drg', n) : null;
  };
  for (const rt of t.routeTables.filter((x) => ids.has(x.vpcId))) {
    const rules: Item[] = [];
    for (const r of rt.routes) {
      const target = r.target.type === 'gateway' ? ociTarget(t.gateways.find((g) => g.id === r.target.id)) : null;
      if (!target) continue;
      rules.push(block('route_rules', [], [attr('destination', q(r.destination)), attr('destination_type', q('CIDR_BLOCK')), attr('network_entity_id', target)]));
    }
    items.push(block('resource', ['oci_core_route_table', tfName(rt.id)], [
      attr('compartment_id', 'var.compartment_ocid'),
      attr('vcn_id', ref('oci_core_vcn', tfName(rt.vpcId))),
      attr('display_name', q(rt.name)),
      ...rules,
    ]));
  }
  for (const s of t.subnets.filter((x) => ids.has(x.vpcId))) {
    const body: Item[] = [
      attr('compartment_id', 'var.compartment_ocid'),
      attr('vcn_id', ref('oci_core_vcn', tfName(s.vpcId))),
      attr('cidr_block', q(s.cidr)),
      attr('display_name', q(s.name)),
      attr('prohibit_public_ip_on_vnic', s.tier === 'public' ? 'false' : 'true'),
    ];
    if (s.routeTableId) body.push(attr('route_table_id', ref('oci_core_route_table', tfName(s.routeTableId))));
    items.push(block('resource', ['oci_core_subnet', tfName(s.id)], body));
  }
  for (const g of t.securityGroups.filter((x) => ids.has(x.vpcId))) {
    const n = tfName(g.id);
    items.push(block('resource', ['oci_core_network_security_group', n], [
      attr('compartment_id', 'var.compartment_ocid'),
      attr('vcn_id', ref('oci_core_vcn', tfName(g.vpcId))),
      attr('display_name', q(g.name)),
    ]));
    g.ingress.forEach((r, i) => {
      if (!r.cidr) return;
      const proto = r.protocol === 'all' ? 'all' : r.protocol === 'tcp' ? '6' : r.protocol === 'udp' ? '17' : '1';
      const body: Item[] = [
        attr('network_security_group_id', ref('oci_core_network_security_group', n)),
        attr('direction', q('INGRESS')),
        attr('protocol', q(proto)),
        attr('source', q(r.cidr)),
        attr('source_type', q('CIDR_BLOCK')),
      ];
      if ((r.protocol === 'tcp' || r.protocol === 'udp') && r.fromPort !== undefined) {
        const opt = r.protocol === 'tcp' ? 'tcp_options' : 'udp_options';
        body.push(block(opt, [], [block('destination_port_range', [], [attr('min', String(r.fromPort)), attr('max', String(r.toPort ?? r.fromPort))])]));
      }
      items.push(block('resource', ['oci_core_network_security_group_security_rule', `${n}_ingress_${i}`], body));
    });
  }
  if (vcns.length === 0) items.push(comment('No OCI-style VCN in this topology.'));
  return renderFile(items);
}

/* --------------------------------------------------------------- Azure / GCP */

export function generateAzureReference(t: Topology): string {
  const vnets = t.vpcs.filter((v) => v.provider === 'azure');
  const items: (Block | Comment)[] = [
    comment(DISCLAIMER),
    block('terraform', [], [
      attr('required_version', q('>= 1.6.0')),
      block('required_providers', [], [attr('azurerm', object([['source', q('hashicorp/azurerm')], ['version', q('~> 4.0')]]))]),
    ]),
    block('provider', ['azurerm'], [block('features', [], [])]),
    block('variable', ['resource_group_name'], [attr('type', 'string')]),
    block('variable', ['location'], [attr('type', 'string'), attr('default', q('japaneast'))]),
  ];
  for (const v of vnets) {
    items.push(block('resource', ['azurerm_virtual_network', tfName(v.id)], [
      attr('name', q(v.name)),
      attr('address_space', list([q(v.cidr)])),
      attr('location', 'var.location'),
      attr('resource_group_name', 'var.resource_group_name'),
    ]));
    for (const s of t.subnets.filter((x) => x.vpcId === v.id)) {
      items.push(block('resource', ['azurerm_subnet', tfName(s.id)], [
        attr('name', q(s.name)),
        attr('resource_group_name', 'var.resource_group_name'),
        attr('virtual_network_name', ref('azurerm_virtual_network', tfName(v.id), 'name')),
        attr('address_prefixes', list([q(s.cidr)])),
      ]));
    }
    for (const g of t.securityGroups.filter((x) => x.vpcId === v.id)) {
      const rules: Item[] = g.ingress.filter((r) => r.cidr).map((r, i) =>
        block('security_rule', [], [
          attr('name', q(`in-${i}`)),
          attr('priority', String(100 + i * 10)),
          attr('direction', q('Inbound')),
          attr('access', q('Allow')),
          attr('protocol', q(r.protocol === 'all' ? '*' : r.protocol === 'icmp' ? 'Icmp' : r.protocol === 'tcp' ? 'Tcp' : 'Udp')),
          attr('source_port_range', q('*')),
          attr('destination_port_range', q(r.fromPort !== undefined && (r.protocol === 'tcp' || r.protocol === 'udp') ? (r.toPort && r.toPort !== r.fromPort ? `${r.fromPort}-${r.toPort}` : String(r.fromPort)) : '*')),
          attr('source_address_prefix', q(r.cidr!)),
          attr('destination_address_prefix', q('*')),
        ]),
      );
      items.push(block('resource', ['azurerm_network_security_group', tfName(g.id)], [
        attr('name', q(g.name)),
        attr('location', 'var.location'),
        attr('resource_group_name', 'var.resource_group_name'),
        ...rules,
      ]));
    }
  }
  if (vnets.length === 0) items.push(comment('No Azure-style VNet in this topology.'));
  return renderFile(items);
}

export function generateGcpReference(t: Topology): string {
  const nets = t.vpcs.filter((v) => v.provider === 'gcp');
  const items: (Block | Comment)[] = [
    comment(DISCLAIMER),
    block('terraform', [], [
      attr('required_version', q('>= 1.6.0')),
      block('required_providers', [], [attr('google', object([['source', q('hashicorp/google')], ['version', q('~> 6.0')]]))]),
    ]),
    block('variable', ['project_id'], [attr('type', 'string')]),
    block('variable', ['region'], [attr('type', 'string'), attr('default', q('asia-northeast2'))]),
  ];
  for (const v of nets) {
    items.push(block('resource', ['google_compute_network', tfName(v.id)], [
      attr('project', 'var.project_id'),
      attr('name', q(v.name)),
      attr('auto_create_subnetworks', 'false'),
    ]));
    items.push(comment(`GCP VPC networks have no network-level CIDR; ${v.cidr} is the planning range for its subnets.`));
    for (const s of t.subnets.filter((x) => x.vpcId === v.id)) {
      items.push(block('resource', ['google_compute_subnetwork', tfName(s.id)], [
        attr('project', 'var.project_id'),
        attr('name', q(s.name)),
        attr('region', 'var.region'),
        attr('network', ref('google_compute_network', tfName(v.id))),
        attr('ip_cidr_range', q(s.cidr)),
      ]));
    }
    for (const g of t.securityGroups.filter((x) => x.vpcId === v.id)) {
      g.ingress.filter((r) => r.cidr).forEach((r, i) => {
        const allow: Item[] = [attr('protocol', q(r.protocol))];
        if ((r.protocol === 'tcp' || r.protocol === 'udp') && r.fromPort !== undefined) {
          allow.push(attr('ports', list([q(r.toPort && r.toPort !== r.fromPort ? `${r.fromPort}-${r.toPort}` : String(r.fromPort))])));
        }
        items.push(block('resource', ['google_compute_firewall', `${tfName(g.id)}_${i}`], [
          attr('project', 'var.project_id'),
          attr('name', q(`${g.name}-${i}`)),
          attr('network', ref('google_compute_network', tfName(v.id))),
          attr('direction', q('INGRESS')),
          attr('source_ranges', list([q(r.cidr!)])),
          block('allow', [], allow),
        ]));
      });
    }
  }
  if (nets.length === 0) items.push(comment('No GCP-style VPC network in this topology.'));
  return renderFile(items);
}

export function providersInUse(t: Topology): Vpc['provider'][] {
  return [...new Set(t.vpcs.map((v) => v.provider))];
}
