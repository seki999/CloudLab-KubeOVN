/**
 * Converts a Topology into Vue Flow nodes/edges with a deterministic default layout:
 * VPC group nodes in columns, subnets stacked inside, instances inside subnets,
 * IGW/NAT above their VPC, WAN gateways (TGW/DRG/DX/VPN/Peering) in a row below.
 */
import { ROUTER_GATEWAYS } from '@cloudlab/network-simulator';
import type { Gateway, Topology } from '@cloudlab/network-simulator';

export interface FlowNode {
  id: string;
  type: 'vpc' | 'subnet' | 'instance' | 'gateway' | 'internet';
  position: { x: number; y: number };
  parentNode?: string;
  data: Record<string, unknown>;
  style?: Record<string, string>;
  class?: string;
  draggable?: boolean;
  zIndex?: number;
}
export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  animated?: boolean;
  class?: string;
  style?: Record<string, string>;
  data?: Record<string, unknown>;
}

export const VPC_W = 430;
const SUBNET_W = VPC_W - 30;
const INST_W = 118;
const INST_H = 44;
const PER_ROW = 3;

export function subnetHeight(n: number): number {
  return 46 + Math.max(1, Math.ceil(n / PER_ROW)) * (INST_H + 8);
}

export interface GraphOptions {
  provider: string; // '' = all
  layout: Record<string, { x: number; y: number }>;
}

export function buildGraph(t: Topology, opts: GraphOptions): { nodes: FlowNode[]; edges: FlowEdge[] } {
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const vpcs = t.vpcs.filter((v) => !opts.provider || v.provider === opts.provider);
  const vpcIds = new Set(vpcs.map((v) => v.id));
  const pos = (id: string, def: { x: number; y: number }) => opts.layout[id] ?? def;

  let maxH = 0;
  vpcs.forEach((v, col) => {
    const subnets = t.subnets.filter((s) => s.vpcId === v.id);
    let y = 44;
    const subnetPos: Record<string, number> = {};
    for (const s of subnets) {
      subnetPos[s.id] = y;
      y += subnetHeight(t.instances.filter((i) => i.subnetId === s.id).length) + 12;
    }
    const h = Math.max(140, y + 6);
    maxH = Math.max(maxH, h);
    nodes.push({
      id: v.id,
      type: 'vpc',
      position: pos(v.id, { x: col * (VPC_W + 60), y: 0 }),
      data: { vpc: v },
      style: { width: `${VPC_W}px`, height: `${h}px` },
      zIndex: 0,
    });
    for (const s of subnets) {
      const insts = t.instances.filter((i) => i.subnetId === s.id);
      nodes.push({
        id: s.id,
        type: 'subnet',
        parentNode: v.id,
        position: pos(s.id, { x: 15, y: subnetPos[s.id] }),
        data: { subnet: s, routeTable: t.routeTables.find((r) => r.id === s.routeTableId)?.name, acl: t.networkAcls.find((a) => a.id === s.networkAclId)?.name },
        style: { width: `${SUBNET_W}px`, height: `${subnetHeight(insts.length)}px` },
        zIndex: 1,
      });
      insts.forEach((i, k) => {
        nodes.push({
          id: i.id,
          type: 'instance',
          parentNode: s.id,
          position: pos(i.id, { x: 10 + (k % PER_ROW) * (INST_W + 10), y: 38 + Math.floor(k / PER_ROW) * (INST_H + 8) }),
          data: { inst: i, sgs: i.securityGroupIds.map((id) => t.securityGroups.find((g) => g.id === id)?.name ?? id) },
          style: { width: `${INST_W}px` },
          zIndex: 2,
        });
      });
    }
  });

  const visibleGw = (g: Gateway) => !opts.provider || g.provider === opts.provider || g.vpcIds.some((v) => vpcIds.has(v));
  const gws = t.gateways.filter(visibleGw);
  const edgeGw = gws.filter((g) => g.type === 'igw' || g.type === 'nat');
  const wanGw = gws.filter((g) => !(g.type === 'igw' || g.type === 'nat'));

  // IGW / NAT above their VPC
  const perVpcCount: Record<string, number> = {};
  for (const g of edgeGw) {
    const v = g.vpcIds[0];
    const col = vpcs.findIndex((x) => x.id === v);
    const k = (perVpcCount[v] = (perVpcCount[v] ?? 0) + 1) - 1;
    nodes.push({ id: g.id, type: 'gateway', position: pos(g.id, { x: Math.max(0, col) * (VPC_W + 60) + 40 + k * 190, y: -120 }), data: { gw: g }, zIndex: 3 });
  }
  if (edgeGw.some((g) => g.type === 'igw')) {
    nodes.push({ id: 'internet', type: 'internet', position: pos('internet', { x: Math.max(0, (vpcs.length - 1) * (VPC_W + 60)) / 2 + 120, y: -260 }), data: {}, zIndex: 3 });
    for (const g of edgeGw.filter((x) => x.type === 'igw')) edges.push({ id: `e-inet-${g.id}`, source: g.id, target: 'internet', class: 'edge-inet' });
  }
  // WAN row below
  wanGw.forEach((g, k) => {
    nodes.push({ id: g.id, type: 'gateway', position: pos(g.id, { x: k * 210, y: maxH + 110 + (k % 2) * 90 }), data: { gw: g }, zIndex: 3 });
  });

  const present = new Set(nodes.map((n) => n.id));
  const add = (e: FlowEdge) => {
    if (present.has(e.source) && present.has(e.target) && !edges.some((x) => x.id === e.id)) edges.push(e);
  };

  // subnet -> gateway routes
  for (const s of t.subnets) {
    const rt = t.routeTables.find((r) => r.id === s.routeTableId);
    if (!rt) continue;
    const byGw = new Map<string, string[]>();
    for (const r of rt.routes) if (r.target.type === 'gateway' && r.target.id) byGw.set(r.target.id, [...(byGw.get(r.target.id) ?? []), r.destination]);
    for (const [gid, dests] of byGw) add({ id: `e-${s.id}-${gid}`, source: s.id, target: gid, label: dests.join(', '), class: 'edge-route', data: { kind: 'route' } });
  }
  // NAT placement
  for (const g of edgeGw.filter((x) => x.type === 'nat' && x.subnetId)) add({ id: `e-place-${g.id}`, source: g.id, target: g.subnetId!, class: 'edge-place', label: 'in' });
  // router gateways
  for (const g of wanGw) {
    if (g.type === 'peering') {
      for (const v of g.vpcIds) add({ id: `e-${g.id}-${v}`, source: g.id, target: v, class: 'edge-attach', label: 'peering' });
      continue;
    }
    for (const v of g.vpcIds) add({ id: `e-att-${g.id}-${v}`, source: g.id, target: v, class: 'edge-attach', label: 'attach' });
    if (!ROUTER_GATEWAYS.includes(g.type)) continue;
    const byGw = new Map<string, string[]>();
    for (const r of g.routes ?? []) if (r.target.type === 'gateway' && r.target.id) byGw.set(r.target.id, [...(byGw.get(r.target.id) ?? []), `${r.destination}${r.origin === 'bgp' ? ' (bgp)' : ''}`]);
    for (const [gid, dests] of byGw) add({ id: `e-${g.id}-${gid}`, source: g.id, target: gid, label: dests.join(', '), class: 'edge-wan', data: { kind: 'wan' } });
  }
  return { nodes, edges };
}
