import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import {
  BROWSER_LABS,
  getLab,
  multiCloudPreset,
  PRESETS,
  simulatePacket,
  validateTopology,
  verifyLab,
} from '@cloudlab/network-simulator';
import type { LabVerification, PacketRequest, PacketResult, Topology } from '@cloudlab/network-simulator';
import { debounce, idbGet, idbSet } from '@/db/idb';

export type CollectionKey = 'vpcs' | 'subnets' | 'routeTables' | 'securityGroups' | 'networkAcls' | 'gateways' | 'instances';

export interface Workspace {
  id: string;
  kind: 'console' | 'lab';
  labId?: string;
  scenarioId?: string;
  topology: Topology;
  /** node positions saved from the 2D topology editor */
  layout: Record<string, { x: number; y: number }>;
  updatedAt: string;
}

export interface Snapshot {
  id: string;
  name: string;
  savedAt: string;
  topology: Topology;
  layout: Record<string, { x: number; y: number }>;
}

const KEY_WS = 'workspaces.v1';
const KEY_SNAP = 'snapshots.v1';

function newId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

function consoleWorkspace(): Workspace {
  return { id: 'console', kind: 'console', topology: multiCloudPreset(), layout: {}, updatedAt: new Date().toISOString() };
}

/**
 * All SIMULATION state lives here. LIVE LAB data (Phase 2 backend) must never be written
 * into this store — keeping the two data sources isolated is a project rule.
 */
export const useTopologyStore = defineStore('topology', () => {
  const workspaces = ref<Record<string, Workspace>>({ console: consoleWorkspace() });
  const activeId = ref('console');
  const snapshots = ref<Snapshot[]>([]);
  const lastPacket = ref<PacketResult | null>(null);
  const lastRequest = ref<PacketRequest | null>(null);
  const labResults = ref<Record<string, LabVerification>>({});
  const loaded = ref(false);

  const active = computed(() => workspaces.value[activeId.value] ?? workspaces.value.console);
  const topology = computed(() => active.value.topology);
  const issues = computed(() => validateTopology(topology.value));
  const activeLab = computed(() => (active.value.labId ? getLab(active.value.labId) : undefined));

  const persist = debounce(() => {
    void idbSet(KEY_WS, { workspaces: workspaces.value, activeId: activeId.value, labResults: labResults.value });
  }, 400);

  async function load() {
    try {
      const saved = await idbGet<{ workspaces: Record<string, Workspace>; activeId: string; labResults?: Record<string, LabVerification> }>(KEY_WS);
      if (saved?.workspaces?.console) {
        workspaces.value = saved.workspaces;
        activeId.value = saved.workspaces[saved.activeId] ? saved.activeId : 'console';
        labResults.value = saved.labResults ?? {};
      }
      snapshots.value = (await idbGet<Snapshot[]>(KEY_SNAP)) ?? [];
    } finally {
      loaded.value = true;
    }
  }

  watch([workspaces, activeId, labResults], () => persist(), { deep: true });

  function touch() {
    active.value.updatedAt = new Date().toISOString();
    lastPacket.value = null;
  }

  function mutate(fn: (t: Topology) => void) {
    fn(active.value.topology);
    touch();
  }

  function upsert<K extends CollectionKey>(key: K, item: Topology[K][number]) {
    mutate((t) => {
      const list = t[key] as { id: string }[];
      const idx = list.findIndex((x) => x.id === (item as { id: string }).id);
      if (idx >= 0) list[idx] = item as { id: string };
      else list.push(item as { id: string });
    });
  }

  /** Remove a resource and clean up references so the topology stays consistent. */
  function remove(key: CollectionKey, id: string) {
    mutate((t) => {
      (t[key] as { id: string }[]).splice((t[key] as { id: string }[]).findIndex((x) => x.id === id) >>> 0, 1);
      if (key === 'vpcs') {
        const subnetIds = t.subnets.filter((s) => s.vpcId === id).map((s) => s.id);
        t.subnets = t.subnets.filter((s) => s.vpcId !== id);
        t.instances = t.instances.filter((i) => !subnetIds.includes(i.subnetId));
        t.routeTables = t.routeTables.filter((r) => r.vpcId !== id);
        t.securityGroups = t.securityGroups.filter((g) => g.vpcId !== id);
        t.networkAcls = t.networkAcls.filter((a) => a.vpcId !== id);
        t.gateways.forEach((g) => (g.vpcIds = g.vpcIds.filter((v) => v !== id)));
        t.gateways = t.gateways.filter((g) => !(['igw', 'nat', 'peering'].includes(g.type) && g.vpcIds.length < (g.type === 'peering' ? 2 : 1)));
      }
      if (key === 'subnets') t.instances = t.instances.filter((i) => i.subnetId !== id);
      if (key === 'routeTables') t.subnets.forEach((s) => s.routeTableId === id && delete s.routeTableId);
      if (key === 'networkAcls') t.subnets.forEach((s) => s.networkAclId === id && delete s.networkAclId);
      if (key === 'securityGroups') t.instances.forEach((i) => (i.securityGroupIds = i.securityGroupIds.filter((x) => x !== id)));
      // routes pointing at removed gateways stay as-is on purpose: they become
      // blackholes, exactly like a real route table after deleting its target.
      delete active.value.layout[id];
    });
  }

  function resetConsole(presetKey = 'multi-cloud') {
    const p = PRESETS[presetKey] ?? PRESETS['multi-cloud'];
    workspaces.value.console = { ...consoleWorkspace(), topology: p.build() };
    activeId.value = 'console';
    lastPacket.value = null;
  }

  function replaceTopology(t: Topology, layout: Workspace['layout'] = {}) {
    active.value.topology = t;
    active.value.layout = layout;
    touch();
  }

  function startLab(labId: string, restart = false) {
    const lab = getLab(labId);
    if (!lab) throw new Error(`Unknown lab ${labId}`);
    const id = `lab:${labId}`;
    if (restart || !workspaces.value[id]) {
      workspaces.value[id] = { id, kind: 'lab', labId, topology: lab.setup(), layout: {}, updatedAt: new Date().toISOString() };
    }
    activeId.value = id;
    lastPacket.value = null;
  }

  /** Troubleshooting scenario: isolated workspace seeded with a faulty topology. */
  function startScenario(scenarioId: string, build: () => Topology, restart = false) {
    const id = `scenario:${scenarioId}`;
    if (restart || !workspaces.value[id]) {
      workspaces.value[id] = { id, kind: 'lab', scenarioId, topology: build(), layout: {}, updatedAt: new Date().toISOString() };
    }
    activeId.value = id;
    lastPacket.value = null;
  }

  function exitLab() {
    activeId.value = 'console';
    lastPacket.value = null;
  }

  function verifyActiveLab(): LabVerification | null {
    const lab = activeLab.value;
    if (!lab) return null;
    const v = verifyLab(lab, structuredClone(JSON.parse(JSON.stringify(topology.value))) as Topology);
    labResults.value[lab.id] = v;
    return v;
  }

  function runPacket(req: PacketRequest): PacketResult {
    const res = simulatePacket(topology.value, req);
    lastPacket.value = res;
    lastRequest.value = req;
    return res;
  }

  async function saveSnapshot(name: string) {
    snapshots.value.unshift({
      id: newId('snap'),
      name: name || `${topology.value.name} ${new Date().toLocaleString()}`,
      savedAt: new Date().toISOString(),
      topology: JSON.parse(JSON.stringify(topology.value)),
      layout: JSON.parse(JSON.stringify(active.value.layout)),
    });
    await idbSet(KEY_SNAP, snapshots.value);
  }

  async function deleteSnapshot(id: string) {
    snapshots.value = snapshots.value.filter((s) => s.id !== id);
    await idbSet(KEY_SNAP, snapshots.value);
  }

  function restoreSnapshot(id: string) {
    const s = snapshots.value.find((x) => x.id === id);
    if (s) replaceTopology(JSON.parse(JSON.stringify(s.topology)), JSON.parse(JSON.stringify(s.layout)));
  }

  function setNodePosition(id: string, pos: { x: number; y: number }) {
    active.value.layout[id] = pos;
  }

  return {
    workspaces,
    activeId,
    active,
    topology,
    issues,
    activeLab,
    snapshots,
    lastPacket,
    lastRequest,
    labResults,
    loaded,
    labs: BROWSER_LABS,
    load,
    mutate,
    upsert,
    remove,
    resetConsole,
    replaceTopology,
    startLab,
    startScenario,
    exitLab,
    verifyActiveLab,
    runPacket,
    saveSnapshot,
    deleteSnapshot,
    restoreSnapshot,
    setNodePosition,
    newId,
  };
});
