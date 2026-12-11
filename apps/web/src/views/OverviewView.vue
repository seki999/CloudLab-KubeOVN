<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { PRESETS } from '@cloudlab/network-simulator';
import { LESSONS } from '@/content/lessons';
import ModeBadge from '@/components/ModeBadge.vue';
import ValidationPanel from '@/components/ValidationPanel.vue';
import { useLearningStore } from '@/stores/learning';
import { useTopologyStore } from '@/stores/topology';

const { t } = useI18n();
const store = useTopologyStore();
const learning = useLearningStore();
const topo = computed(() => store.topology);

const bgpPeers = computed(() => {
  // count distinct gateway pairs connected by BGP-originated routes
  const pairs = new Set<string>();
  for (const g of topo.value.gateways) for (const r of g.routes ?? []) if (r.origin === 'bgp' && r.target.type === 'gateway') pairs.add([g.id, r.target.id].sort().join('|'));
  return pairs.size;
});

const stats = computed(() => [
  { key: 'vpcs', v: topo.value.vpcs.length, to: '/console/vpcs' },
  { key: 'subnets', v: topo.value.subnets.length, to: '/console/subnets' },
  { key: 'vms', v: topo.value.instances.filter((i) => i.kind === 'vm').length, to: '/console/instances' },
  { key: 'pods', v: topo.value.instances.filter((i) => i.kind === 'pod').length, to: '/console/instances' },
  { key: 'gateways', v: topo.value.gateways.length, to: '/console/gateways' },
  { key: 'bgpPeers', v: bgpPeers.value, to: '/console/gateways' },
]);

const liveMetrics = ['Kubernetes Node', 'Network traffic', 'CPU', 'Memory', 'Latency', 'Packet Loss'];
const labPct = computed(() => Math.round((learning.completedLabs.length / Math.max(1, store.labs.length)) * 100));
const lessonPct = computed(() => Math.round((learning.completedLessons.length / Math.max(1, LESSONS.length)) * 100));

function reset(key: string) {
  if (confirm(t('settings.resetTopology') + '?')) store.resetConsole(key);
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>{{ t('overview.title') }} <ModeBadge mode="simulation" /></h1>
        <p>{{ topo.name }} — {{ topo.description }}</p>
      </div>
      <div class="row">
        <select aria-label="preset" @change="reset(($event.target as HTMLSelectElement).value)">
          <option value="">{{ t('settings.resetTopology') }}…</option>
          <option v-for="(p, k) in PRESETS" :key="k" :value="k">{{ p.label }}</option>
        </select>
        <RouterLink to="/topology" class="btn primary">{{ t('nav.topology') }}</RouterLink>
      </div>
    </div>

    <div class="grid cols-4">
      <RouterLink v-for="s in stats" :key="s.key" :to="s.to" class="card stat clickable" style="text-decoration: none; color: inherit">
        <span class="value" :data-testid="`stat-${s.key}`">{{ s.v }}</span>
        <span class="label">{{ t(`overview.${s.key}`) }}</span>
      </RouterLink>
      <div class="card stat">
        <span class="value">{{ labPct }}%</span>
        <span class="label">{{ t('overview.labProgress') }} ({{ learning.completedLabs.length }}/{{ store.labs.length }})</span>
      </div>
      <div class="card stat">
        <span class="value">{{ lessonPct }}%</span>
        <span class="label">{{ t('overview.lessonProgress') }}</span>
      </div>
    </div>

    <div class="grid cols-2" style="margin-top: 14px">
      <ValidationPanel />
      <div class="card">
        <h3>{{ t('overview.liveOnly') }} <span class="badge live">LIVE LAB</span></h3>
        <p class="muted small">{{ t('overview.liveOnlyHint') }}</p>
        <div class="grid cols-3">
          <div v-for="m in liveMetrics" :key="m" class="metric">
            <span class="faint small">{{ m }}</span>
            <span class="value">N/A</span>
          </div>
        </div>
        <template v-if="store.lastPacket">
          <hr />
          <h3>{{ t('overview.lastPath') }}</h3>
          <p class="small">
            {{ store.lastPacket.request.srcIp }} → {{ store.lastPacket.request.dstIp }} ({{ store.lastPacket.request.protocol }}):
            <span class="badge" :class="store.lastPacket.success ? 'ok' : 'err'">{{ store.lastPacket.success ? 'OK' : store.lastPacket.dropCode }}</span>
            · ~{{ store.lastPacket.latencyMs }} ms <span class="badge sim">SIMULATION</span>
          </p>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.metric {
  display: flex;
  flex-direction: column;
  padding: 8px;
  border: 1px dashed var(--border);
  border-radius: 6px;
}
.metric .value {
  font-size: 1.2rem;
  color: var(--text-faint);
}
</style>
