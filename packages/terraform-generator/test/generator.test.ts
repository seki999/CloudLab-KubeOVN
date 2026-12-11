import { describe, expect, it } from 'vitest';
import { multiCloudPreset, BROWSER_LABS } from '@cloudlab/network-simulator';
import {
  generateAwsReference,
  generateAzureReference,
  generateGcpReference,
  generateKubeOvnManifests,
  generateLocalLabTerraform,
  generateOciReference,
  k8sName,
  toYaml,
  yamlScalar,
} from '../src';

describe('yaml emitter', () => {
  it('quotes ambiguous scalars', () => {
    expect(yamlScalar('true')).toBe('"true"');
    expect(yamlScalar('80')).toBe('"80"');
    expect(yamlScalar('ip4.src == 10.0.0.0/8')).toBe('ip4.src == 10.0.0.0/8');
    expect(yamlScalar('a: b')).toBe('"a: b"');
    expect(yamlScalar('')).toBe('""');
  });
  it('renders nested structures', () => {
    expect(toYaml({ a: { b: [1, { c: 'x', d: [] }] } })).toBe('a:\n  b:\n  - 1\n  - c: x\n    d: []\n');
  });
});

describe('kube-ovn manifests', () => {
  const t = multiCloudPreset();
  const y = generateKubeOvnManifests(t, { lab: 'lab06' });
  it('creates one Vpc per VPC with the course CIDRs', () => {
    expect(y.match(/^kind: Vpc$/gm)).toHaveLength(4);
    expect(y).toContain('cidrBlock: 10.10.1.0/24');
    expect(y).toContain('cidrBlock: 10.20.4.0/24');
    expect(y).toContain('gateway: 10.10.1.1');
  });
  it('labels every object for safe cleanup', () => {
    const docs = y.split('\n---\n');
    expect(docs.every((d) => d.includes('cloudlab.io/managed: "true"'))).toBe(true);
    expect(docs.every((d) => d.includes('cloudlab.io/lab: lab06'))).toBe(true);
  });
  it('maps security groups and pods', () => {
    expect(y).toContain('kind: SecurityGroup');
    expect(y).toContain('remoteType: securityGroup');
    expect(y).toContain('ovn.kubernetes.io/ip_address: 10.10.2.10');
  });
  it('maps peering to vpcPeerings + staticRoutes', () => {
    const lab = BROWSER_LABS.find((l) => l.id === 'vpc-peering')!;
    const topo = lab.setup();
    topo.routeTables.find((r) => r.id === 'rt-aws-private')!.routes.push({ id: 'x', destination: '10.50.0.0/16', target: { type: 'gateway', id: 'pcx-app-shared' }, origin: 'static' });
    const out = generateKubeOvnManifests(topo);
    expect(out).toContain('vpcPeerings:');
    expect(out).toContain('localConnectIP: 169.254.100.1/30');
    expect(out).toContain('nextHopIP: 169.254.100.2');
  });
  it('produces RFC 1123 names', () => {
    expect(k8sName('cl', 'AWS_Tokyo VPC')).toBe('cl-aws-tokyo-vpc');
    expect(k8sName('x'.repeat(80)).length).toBeLessThanOrEqual(63);
  });
});

describe('terraform', () => {
  const t = multiCloudPreset();
  it('local lab refuses non-cloudlab contexts', () => {
    const hcl = generateLocalLabTerraform();
    expect(hcl).toContain('kubernetes_manifest');
    expect(hcl).toContain('regex("^cloudlab", var.kube_context)');
  });
  it('generates AWS reference resources', () => {
    const hcl = generateAwsReference(t);
    expect(hcl).toContain('resource "aws_vpc" "vpc_aws"');
    expect(hcl).toContain('resource "aws_nat_gateway" "nat_aws"');
    expect(hcl).toContain('referenced_security_group_id = aws_security_group.sg_aws_web.id');
    expect(hcl).toMatch(/not been applied/);
  });
  it('generates OCI, Azure and GCP references', () => {
    expect(generateOciReference(t)).toContain('resource "oci_core_vcn" "vpc_oci"');
    expect(generateAzureReference(t)).toContain('azurerm_virtual_network');
    expect(generateGcpReference(t)).toContain('google_compute_subnetwork');
  });
  it('aligns equals signs like terraform fmt', () => {
    const hcl = generateAwsReference(t);
    expect(hcl).toContain('  cidr_block           = "10.10.0.0/16"\n  enable_dns_support   = true');
  });
});
