<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { Handle, Position, VueFlow, useVueFlow } from '@vue-flow/core';
import type { Connection, NodeDragEvent, NodeMouseEvent } from '@vue-flow/core';
import { Background } from '@vue-flow/background';
import { Controls } from '@vue-flow/controls';
import { MiniMap } from '@vue-flow/minimap';
import { cidrOverlaps, isValidCidr, ROUTER_GATEWAYS } from '@cloudlab/network-simulator';
import type { Gateway, GatewayType, Instance, InstanceKind, Topology } from '@cloudlab/network-simulator';
import { generateKubeOvnManifests } from '@cloudlab/terraform-generator';
import ModalDialog from '@/components/ModalDialog.vue';
import ModeBadge from '@/components/ModeBadge.vue';
import { buildGraph } from '@/components/topology/graph';
import { downloadText } from '@/lib/clipboard';
import { GATEWAY_LABEL, nextFreeIp, nextFreeSubnet } from '@/lib/topo-helpers';
import { useTopologyStore } from '@/stores/topology';

const { t } = useI18n();
const store = useTopologyStore();
const flow = useVueFlow('topology');

const filters = reactive({ provider: '', layer: 'all' as 'all' | '2' | '3' | '4' | '7', protocol: '', search: '', highlight: true });
const selectedId = ref<string | null>(null);
const notice = ref('');

const graph = computed(() => buildGraph(store.topology, { provider: filters.provider, layout: store.active.layout }));
const pathSet = computed(() => new Set(filters.highlight ? (store.lastPacket?.path ?? []) : []));
const dropped = computed(() => (store.lastPacket && !store.lastPacket.success ? store.lastPacket.hops.at(-1)?.deviceId : undefined));

const LAYER_TYPES: Record<string, string[]> = { '2': ['subnet', 'instance'], '3': ['vpc', 'gateway', 'internet', 'subnet'], '4': ['instance'], '7': ['instance'] };

function nodeClass(id: string, type: string, data: Record<string, unknown>): string {
  const cls: string[] = [];
  if (pathSet.value.has(id)) cls.push('on-path');
  if (dropped.value === id) cls.push('drop-point');
  if (filters.layer !== 'all' && !LAYER_TYPES[filters.layer].includes(type)) cls.push('dim');
  if (filters.protocol && type === 'instance') {
    const inst = data.inst as Instance;
    if (!inst.listeners.some((l) => l.protocol === filters.protocol)) cls.push('dim');
  }
  const q = filters.search.trim().toLowerCase();
  if (q) {
    const text = JSON.stringify(data).toLowerCase();
    cls.push(text.includes(q) ? 'match' : 'dim');
  }
  const gw = data.gw as Gateway | undefined;
  if (gw?.state === 'down') cls.push('down');
  return cls.join(' ');
}

const nodes = computed(() => graph.value.nodes.map((n) => ({ ...n, class: nodeClass(n.id, n.type, n.data) })));
const edges = computed(() =>
  graph.value.edges.map((e) => {
    const on = pathSet.value.has(e.source) && pathSet.value.has(e.target);
    return { ...e, animated: on, class: `${e.class ?? ''} ${on ? 'on-path' : ''}`, labelBgStyle: { fill: 'var(--bg-elev)' }, labelStyle: { fill: 'var(--text-dim)', fontSize: '10px' } };
  }),
);

const selected = computed(() => graph.value.nodes.find((n) => n.id === selectedId.value));

function onDragStop(e: NodeDragEvent) {
  for (const n of e.nodes) store.setNodePosition(n.id, { ...n.position });
}
function onDblClick(e: NodeMouseEvent) {
  selectedId.value = e.node.id;
}
function resetLayout() {
  store.active.layout = {};
  void nextTick(() => flow.fitView({ padding: 0.15 }));
}

// ------------------------------------------------------------------ palette / drop
const palette: { type: string; label: string; hint: string }[] = [
  { type: 'vpc', label: 'VPC', hint: 'canvas' },
  { type: 'subnet', label: 'Subnet', hint: '→ VPC' },
  { type: 'vm', label: 'VM', hint: '→ Subnet' },
  { type: 'pod', label: 'Pod', hint: '→ Subnet' },
  { type: 'database', label: 'Database', hint: '→ Subnet' },
  { type: 'function', label: 'Function', hint: '→ Subnet' },
  { type: 'loadbalancer', label: 'Load Balancer', hint: '→ Subnet' },
  { type: 'igw', label: 'Internet GW', hint: '→ VPC' },
  { type: 'nat', label: 'NAT GW', hint: '→ VPC' },
  { type: 'tgw', label: 'Transit GW', hint: 'canvas / VPC' },
  { type: 'drg', label: 'DRG', hint: 'canvas / VPC' },
  { type: 'dxgw', label: 'Direct Connect', hint: 'canvas' },
  { type: 'vpn', label: 'VPN GW', hint: 'canvas / VPC' },
];

function onPaletteDrag(ev: DragEvent, type: string) {
  ev.dataTransfer?.setData('application/cloudlab', type);
  if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'copy';
}

function hit(kind: 'vpc' | 'subnet', p: { x: number; y: number }): string | undefined {
  const list = kind === 'vpc' ? store.topology.vpcs : store.topology.subnets;
  for (const r of list) {
    const n = flow.findNode(r.id);
    if (!n) continue;
    const { x, y } = n.computedPosition;
    const w = n.dimensions.width;
    const h = n.dimensions.height;
    if (p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h) return r.id;
  }
  return undefined;
}

function nextVpcCidr(t: Topology): string {
  for (let i = 50; i < 250; i += 10) {
    const c = `10.${i}.0.0/16`;
    if (!t.vpcs.some((v) => isValidCidr(v.cidr, false) && cidrOverlaps(v.cidr, c))) return c;
  }
  return '172.16.0.0/16';
}
function nextPublicIp(t: Topology): string {
  const used = new Set([...t.instances.map((i) => i.publicIp), ...t.gateways.map((g) => g.publicIp)]);
  for (let i = 120; i < 250; i++) if (!used.has(`203.0.113.${i}`)) return `203.0.113.${i}`;
  return '203.0.113.250';
}

function onDrop(ev: DragEvent) {
  const type = ev.dataTransfer?.getData('application/cloudlab');
  if (!type) return;
  const p = flow.screenToFlowCoordinate({ x: ev.clientX, y: ev.clientY });
  notice.value = '';
  const t = store.topology;
  const subnetId = hit('subnet', p);
  const vpcId = hit('vpc', p);
  const id = store.newId(type);
  if (type === 'vpc') {
    store.upsert('vpcs', { id, name: `vpc-${id.slice(-4)}`, provider: (filters.provider || 'aws') as Topology['vpcs'][number]['provider'], region: 'tokyo', cidr: nextVpcCidr(t) });
    store.setNodePosition(id, p);
  } else if (type === 'subnet') {
    if (!vpcId) return void (notice.value = t.vpcs.length ? 'Drop the subnet onto a VPC.' : 'Create a VPC first.');
    const cidr = nextFreeSubnet(t, vpcId);
    if (!cidr) return void (notice.value = 'No free /24 left in this VPC.');
    store.upsert('subnets', { id, name: `subnet-${cidr.split('.')[2]}`, vpcId, cidr, tier: 'private', az: 'tokyo-a' });
  } else if (['vm', 'pod', 'database', 'function', 'loadbalancer'].includes(type)) {
    if (!subnetId) return void (notice.value = 'Drop workloads onto a subnet.');
    const ip = nextFreeIp(t, subnetId);
    if (!ip) return void (notice.value = 'Subnet is full.');
    const port = type === 'database' ? 5432 : type === 'vm' || type === 'loadbalancer' ? 80 : 8080;
    store.upsert('instances', { id, name: `${type}-${ip.split('.').at(-1)}`, kind: type as InstanceKind, subnetId, ip, securityGroupIds: [], listeners: [{ protocol: 'tcp', port }] });
  } else {
    const gtype = type as GatewayType;
    if ((gtype === 'igw' || gtype === 'nat') && !vpcId) return void (notice.value = `Drop the ${gtype.toUpperCase()} onto a VPC.`);
    if (gtype === 'igw' && t.gateways.some((g) => g.type === 'igw' && g.vpcIds.includes(vpcId!))) return void (notice.value = 'This VPC already has an Internet Gateway.');
    const g: Gateway = { id, name: `${gtype}-${id.slice(-4)}`, type: gtype, vpcIds: vpcId ? [vpcId] : [], state: 'up' };
    if (gtype === 'nat') {
      const pub = t.subnets.find((s) => s.vpcId === vpcId && s.tier === 'public');
      if (!pub) return void (notice.value = 'NAT Gateway needs a public subnet in this VPC.');
      g.subnetId = pub.id;
      g.publicIp = nextPublicIp(t);
    }
    if (ROUTER_GATEWAYS.includes(gtype)) g.routes = [];
    store.upsert('gateways', g);
    if (!['igw', 'nat'].includes(gtype)) store.setNodePosition(id, p);
  }
}

// ------------------------------------------------------------------ connect
const connect = reactive({ open: false, source: '', target: '', dest: '', mode: '' as '' | 'route' | 'gwroute' | 'peering' | 'attach' });
function kindOf(id: string): 'vpc' | 'subnet' | 'gateway' | 'other' {
  if (store.topology.vpcs.some((v) => v.id === id)) return 'vpc';
  if (store.topology.subnets.some((s) => s.id === id)) return 'subnet';
  if (store.topology.gateways.some((g) => g.id === id)) return 'gateway';
  return 'other';
}
flow.onConnect((c: Connection) => {
  const s = kindOf(c.source);
  const tg = kindOf(c.target);
  const t = store.topology;
  Object.assign(connect, { source: c.source, target: c.target, dest: '', mode: '' });
  if (s === 'subnet' && tg === 'gateway') {
    const g = t.gateways.find((x) => x.id === c.target)!;
    const other = t.vpcs.find((v) => g.vpcIds.includes(v.id) && v.id !== t.subnets.find((x) => x.id === c.source)?.vpcId);
    connect.dest = g.type === 'igw' || g.type === 'nat' ? '0.0.0.0/0' : (other?.cidr ?? '10.0.0.0/8');
    connect.mode = 'route';
  } else if (s === 'vpc' && tg === 'vpc') connect.mode = 'peering';
  else if (s === 'gateway' && tg === 'vpc') connect.mode = 'attach';
  else if (s === 'gateway' && tg === 'gateway') {
    connect.mode = 'gwroute';
    connect.dest = '10.0.0.0/8';
  } else {
    notice.value = 'Supported connections: Subnet → Gateway (route), VPC → VPC (peering), Gateway → VPC (attach), Gateway → Gateway (WAN route).';
    return;
  }
  connect.open = true;
});

function applyConnect() {
  const t = store.topology;
  if ((connect.mode === 'route' || connect.mode === 'gwroute') && !isValidCidr(connect.dest)) return void (notice.value = `Invalid CIDR ${connect.dest}`);
  store.mutate((topo) => {
    const rid = store.newId('r');
    if (connect.mode === 'route') {
      const s = topo.subnets.find((x) => x.id === connect.source)!;
      const g = topo.gateways.find((x) => x.id === connect.target)!;
      if (!g.vpcIds.includes(s.vpcId)) {
        if (g.type === 'igw' || g.type === 'nat' || g.type === 'peering') {
          notice.value = `${g.name} is not attached to this subnet's VPC.`;
          return;
        }
        g.vpcIds.push(s.vpcId);
      }
      let rt = topo.routeTables.find((r) => r.id === s.routeTableId);
      if (!rt) {
        rt = { id: store.newId('rt'), name: `${s.name}-rt`, vpcId: s.vpcId, routes: [] };
        topo.routeTables.push(rt);
        s.routeTableId = rt.id;
      }
      rt.routes.push({ id: rid, destination: connect.dest.trim(), target: { type: 'gateway', id: g.id }, origin: 'static' });
    } else if (connect.mode === 'peering') {
      topo.gateways.push({ id: store.newId('pcx'), name: `pcx-${connect.source.slice(-4)}-${connect.target.slice(-4)}`, type: 'peering', vpcIds: [connect.source, connect.target], state: 'up' });
    } else if (connect.mode === 'attach') {
      const g = topo.gateways.find((x) => x.id === connect.source)!;
      const v = topo.vpcs.find((x) => x.id === connect.target)!;
      if (!g.vpcIds.includes(v.id)) g.vpcIds.push(v.id);
      if (ROUTER_GATEWAYS.includes(g.type)) (g.routes ??= []).push({ id: rid, destination: v.cidr, target: { type: 'vpc', id: v.id }, origin: 'static' });
    } else if (connect.mode === 'gwroute') {
      const g = topo.gateways.find((x) => x.id === connect.source)!;
      (g.routes ??= []).push({ id: rid, destination: connect.dest.trim(), target: { type: 'gateway', id: connect.target }, origin: 'bgp' });
    }
  });
  void t;
  connect.open = false;
}

// ------------------------------------------------------------------ export / snapshots
const fileInput = ref<HTMLInputElement | null>(null);
const snapName = ref('');
function exportJson() {
  downloadText(`${store.topology.name}.topology.json`, JSON.stringify({ topology: store.topology, layout: store.active.layout }, null, 2), 'application/json');
}
async function importJson(ev: Event) {
  const f = (ev.target as HTMLInputElement).files?.[0];
  if (!f) return;
  try {
    const data = JSON.parse(await f.text()) as { topology?: Topology; layout?: Record<string, { x: number; y: number }> } & Partial<Topology>;
    const topo = (data.topology ?? data) as Topology;
    if (topo.schema !== 'cloudlab.topology/v1' || !Array.isArray(topo.vpcs)) throw new Error('Not a cloudlab.topology/v1 file');
    store.replaceTopology(topo, data.layout ?? {});
    notice.value = `Imported ${topo.name}`;
  } catch (e) {
    notice.value = `Import failed: ${(e as Error).message}`;
  } finally {
    (ev.target as HTMLInputElement).value = '';
  }
}
function exportYaml() {
  downloadText(`${store.topology.name}.kube-ovn.yaml`, generateKubeOvnManifests(store.topology), 'text/yaml');
}
async function saveSnap() {
  await store.saveSnapshot(snapName.value);
  snapName.value = '';
  notice.value = 'Saved to IndexedDB.';
}
function removeSelected() {
  const n = selected.value;
  if (!n) return;
  const map: Record<string, 'vpcs' | 'subnets' | 'instances' | 'gateways'> = { vpc: 'vpcs', subnet: 'subnets', instance: 'instances', gateway: 'gateways' };
  const key = map[n.type];
  if (key && confirm(t('common.confirmDelete', { name: n.id }))) {
    store.remove(key, n.id);
    selectedId.value = null;
  }
}
watch(
  () => filters.provider,
  () => nextTick(() => flow.fitView({ padding: 0.15 })),
);
</script>

<template>
  <div class="topo-page">
    <div class="toolbar row">
      <strong>{{ t('nav.topology') }}</strong>
      <ModeBadge mode="simulation" />
      <div class="seg">
        <button class="small active">{{ t('topo.view2d') }}</button>
        <button class="small" disabled :title="t('common.planned') + ' (Phase 5)'">{{ t('topo.view3d') }} · {{ t('common.planned') }}</button>
      </div>
      <select v-model="filters.provider" :aria-label="t('topo.filterProvider')">
        <option value="">{{ t('topo.filterProvider') }}: {{ t('common.all') }}</option>
        <option v-for="p in ['aws', 'oci', 'azure', 'gcp', 'onprem']" :key="p" :value="p">{{ p }}</option>
      </select>
      <select v-model="filters.layer" :aria-label="t('topo.filterLayer')">
        <option value="all">{{ t('topo.filterLayer') }}: {{ t('common.all') }}</option>
        <option value="2">L2 Subnet / Pod</option>
        <option value="3">L3 VPC / Router / Gateway</option>
        <option value="4">L4 Security Group</option>
        <option value="7">L7 Services</option>
      </select>
      <select v-model="filters.protocol" aria-label="protocol">
        <option value="">Protocol: {{ t('common.all') }}</option>
        <option value="tcp">TCP listeners</option>
        <option value="udp">UDP listeners</option>
      </select>
      <input v-model="filters.search" type="search" :placeholder="t('topo.search')" data-testid="topo-search" style="width: 150px" />
      <label class="row small"><input v-model="filters.highlight" type="checkbox" /> {{ t('topo.highlightPath') }}</label>
      <span class="spacer" />
      <button class="small" @click="resetLayout">Auto layout</button>
      <button class="small" data-testid="topo-export-json" @click="exportJson">{{ t('topo.exportJson') }}</button>
      <button class="small" @click="fileInput?.click()">{{ t('topo.importJson') }}</button>
      <input ref="fileInput" type="file" accept=".json,application/json" hidden @change="importJson" />
      <button class="small" @click="exportYaml">YAML</button>
      <RouterLink class="btn small" to="/terraform">Terraform →</RouterLink>
    </div>
    <div v-if="notice" class="callout small notice">{{ notice }} <button class="ghost small" @click="notice = ''">✕</button></div>
    <div class="body">
      <aside class="palette">
        <div class="small muted">{{ t('topo.palette') }}</div>
        <div v-for="p in palette" :key="p.type" class="pal-item" draggable="true" :data-testid="`pal-${p.type}`" @dragstart="onPaletteDrag($event, p.type)">
          <span>{{ p.label }}</span><span class="faint small">{{ p.hint }}</span>
        </div>
        <p class="small faint">{{ t('topo.dropHint') }}</p>
        <p class="small faint">{{ t('topo.doubleClick') }}</p>
        <hr />
        <div class="small muted">{{ t('topo.snapshots') }}</div>
        <div class="row"><input v-model="snapName" placeholder="name" style="width: 110px" /><button class="small" @click="saveSnap">{{ t('common.save') }}</button></div>
        <div v-for="s in store.snapshots" :key="s.id" class="snap">
          <span class="small" :title="s.savedAt">{{ s.name }}</span>
          <span class="row">
            <button class="small" @click="store.restoreSnapshot(s.id)">{{ t('topo.restore') }}</button>
            <button class="small danger" @click="store.deleteSnapshot(s.id)">✕</button>
          </span>
        </div>
      </aside>
      <div class="canvas" @drop.prevent="onDrop" @dragover.prevent>
        <VueFlow
          id="topology"
          :nodes="nodes"
          :edges="edges"
          :min-zoom="0.15"
          :max-zoom="2"
          :fit-view-on-init="true"
          :delete-key-code="null"
          :nodes-connectable="true"
          :elevate-nodes-on-select="false"
          @node-drag-stop="onDragStop"
          @node-double-click="onDblClick"
        >
          <template #node-vpc="{ data }">
            <Handle type="source" :position="Position.Right" />
            <Handle type="target" :position="Position.Left" />
            <div class="n-vpc-head"><span class="prov" :class="data.vpc.provider" /> <strong>{{ data.vpc.name }}</strong> <code>{{ data.vpc.cidr }}</code> <span class="faint">{{ data.vpc.region }}</span></div>
          </template>
          <template #node-subnet="{ data }">
            <Handle type="source" :position="Position.Right" />
            <div class="n-subnet-head">
              <span class="tier" :class="data.subnet.tier">{{ data.subnet.tier }}</span> <strong>{{ data.subnet.name }}</strong> <code>{{ data.subnet.cidr }}</code>
              <div class="faint tiny">RT: {{ data.routeTable ?? 'local only' }}<span v-if="data.acl"> · ACL: {{ data.acl }}</span></div>
            </div>
          </template>
          <template #node-instance="{ data }">
            <div class="n-inst" :title="data.sgs.join(', ')">
              <div><strong>{{ data.inst.name }}</strong></div>
              <div class="mono tiny">{{ data.inst.ip }}<span v-if="data.inst.publicIp"> / {{ data.inst.publicIp }}</span></div>
              <div v-if="filters.layer === '4'" class="tiny faint">SG: {{ data.sgs.join(', ') || '—' }}</div>
              <div v-if="filters.layer === '7'" class="tiny faint">{{ data.inst.listeners.map((l: { protocol: string; port: number }) => `${l.protocol}/${l.port}`).join(' ') || '—' }}</div>
            </div>
          </template>
          <template #node-gateway="{ data }">
            <Handle type="source" :position="Position.Bottom" />
            <Handle type="target" :position="Position.Top" />
            <div class="n-gw" :class="data.gw.state">
              <div class="tiny faint">{{ data.gw.type.toUpperCase() }}<span v-if="data.gw.asn"> · AS{{ data.gw.asn }}</span></div>
              <strong>{{ data.gw.name }}</strong>
              <div v-if="data.gw.state === 'down'" class="tiny err">DOWN</div>
            </div>
          </template>
          <template #node-internet>
            <Handle type="target" :position="Position.Bottom" />
            <div class="n-inet">☁ Internet (simulated)</div>
          </template>
          <Background :gap="20" />
          <Controls />
          <MiniMap pannable zoomable />
        </VueFlow>
      </div>
      <aside v-if="selected" class="details card">
        <div class="row"><strong>{{ selected.type }}</strong><span class="spacer" /><button class="ghost small" @click="selectedId = null">✕</button></div>
        <pre class="mono tiny">{{ JSON.stringify(Object.values(selected.data)[0], null, 2) }}</pre>
        <p v-if="selected.type === 'gateway'" class="small muted">{{ GATEWAY_LABEL[(selected.data.gw as Gateway).type] }}</p>
        <div class="row">
          <RouterLink v-if="selected.type === 'instance'" class="btn small" :to="{ path: '/packet', query: { dst: (selected.data.inst as Instance).ip } }">Packet Journey →</RouterLink>
          <button v-if="selected.type !== 'internet'" class="small danger" @click="removeSelected">{{ t('common.delete') }}</button>
        </div>
      </aside>
    </div>
    <ModalDialog v-if="connect.open" :title="t('topo.connectTitle')" @close="connect.open = false">
      <p class="small muted">{{ connect.source }} → {{ connect.target }} ({{ connect.mode }})</p>
      <label v-if="connect.mode === 'route' || connect.mode === 'gwroute'" class="field">{{ t('topo.routeDest') }}<input v-model="connect.dest" data-testid="connect-dest" /></label>
      <p v-if="connect.mode === 'peering'">Create a VPC Peering connection between the two VPCs (routes must be added on both sides).</p>
      <p v-if="connect.mode === 'attach'">Attach the VPC to this gateway and add a route to its CIDR.</p>
      <template #footer>
        <button @click="connect.open = false">{{ t('common.cancel') }}</button>
        <button class="primary" data-testid="connect-apply" @click="applyConnect">{{ t('common.create') }}</button>
      </template>
    </ModalDialog>
  </div>
</template>

<style scoped>
.topo-page {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.toolbar {
  padding: 8px 14px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-elev);
}
.seg {
  display: inline-flex;
}
.seg .active {
  background: var(--accent-bg);
  border-color: var(--accent);
}
.notice {
  margin: 6px 14px 0;
}
.body {
  flex: 1;
  display: flex;
  min-height: 520px;
  position: relative;
}
.palette {
  width: 180px;
  padding: 10px;
  border-right: 1px solid var(--border);
  background: var(--bg-elev);
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.pal-item {
  display: flex;
  justify-content: space-between;
  padding: 6px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg-elev2);
  cursor: grab;
  font-size: 12px;
}
.snap {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 4px;
}
.canvas {
  flex: 1;
  position: relative;
}
.details {
  position: absolute;
  right: 12px;
  top: 12px;
  width: 320px;
  max-height: calc(100% - 24px);
  overflow: auto;
  z-index: 10;
  box-shadow: var(--shadow);
}
.tiny {
  font-size: 10px;
}
.err {
  color: var(--err);
}
:deep(.vue-flow__node-vpc) {
  background: color-mix(in srgb, var(--bg-elev) 70%, transparent);
  border: 1.5px solid var(--border);
  border-radius: 12px;
  padding: 8px 10px;
  font-size: 12px;
  color: var(--text);
}
:deep(.vue-flow__node-subnet) {
  background: var(--bg-elev2);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 6px 8px;
  font-size: 11px;
  color: var(--text);
}
:deep(.vue-flow__node-instance) {
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 4px 6px;
  font-size: 11px;
  color: var(--text);
}
:deep(.vue-flow__node-gateway),
:deep(.vue-flow__node-internet) {
  background: var(--bg-elev);
  border: 1.5px solid var(--accent);
  border-radius: 20px;
  padding: 6px 12px;
  font-size: 11px;
  color: var(--text);
  min-width: 140px;
  text-align: center;
}
:deep(.vue-flow__node.down) {
  border-color: var(--err) !important;
  border-style: dashed !important;
}
:deep(.vue-flow__node.on-path) {
  border-color: var(--ok) !important;
  box-shadow: 0 0 0 3px var(--ok-bg);
}
:deep(.vue-flow__node.drop-point) {
  border-color: var(--err) !important;
  box-shadow: 0 0 0 3px var(--err-bg);
}
:deep(.vue-flow__node.match) {
  box-shadow: 0 0 0 3px var(--warn-bg);
  border-color: var(--warn) !important;
}
:deep(.vue-flow__node.dim) {
  opacity: 0.25;
}
:deep(.vue-flow__edge.on-path .vue-flow__edge-path) {
  stroke: var(--ok);
  stroke-width: 3;
}
:deep(.vue-flow__edge.edge-wan .vue-flow__edge-path) {
  stroke: var(--sim);
}
:deep(.vue-flow__edge.edge-attach .vue-flow__edge-path),
:deep(.vue-flow__edge.edge-place .vue-flow__edge-path) {
  stroke-dasharray: 5 4;
}
.tier {
  font-size: 10px;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--bg-hover);
}
.tier.public {
  color: var(--ok);
}
.tier.database {
  color: var(--warn);
}
.tier.management {
  color: var(--sim);
}
.n-gw.down strong {
  text-decoration: line-through;
}
@media (max-width: 900px) {
  .palette {
    display: none;
  }
}
</style>
