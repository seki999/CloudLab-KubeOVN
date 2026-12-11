<script setup lang="ts">
import { computed } from 'vue';
import { VueFlow } from '@vue-flow/core';
import { Background } from '@vue-flow/background';
import { Controls } from '@vue-flow/controls';
import { PRESETS } from '@cloudlab/network-simulator';
import { buildGraph } from './topology/graph';

/** Read-only interactive architecture diagram (pan / zoom / drag) for lessons. */
const props = defineProps<{ preset: string; provider?: string }>();
const graph = computed(() => {
  const t = (PRESETS[props.preset] ?? PRESETS['multi-cloud']).build();
  return buildGraph(t, { provider: props.provider ?? '', layout: {} });
});
const label = (d: Record<string, unknown>) => {
  const x = (d.vpc ?? d.subnet ?? d.inst ?? d.gw) as { name?: string; cidr?: string; ip?: string; type?: string } | undefined;
  if (!x) return '☁ Internet';
  return `${x.type ? x.type.toUpperCase() + ' ' : ''}${x.name ?? ''}${x.cidr ? ' ' + x.cidr : ''}${x.ip ? ' ' + x.ip : ''}`;
};
</script>

<template>
  <div class="mini">
    <VueFlow :id="`mini-${preset}`" :nodes="graph.nodes" :edges="graph.edges" :fit-view-on-init="true" :min-zoom="0.1" :nodes-connectable="false" :delete-key-code="null">
      <template #node-vpc="{ data }"><div class="n">{{ label(data) }}</div></template>
      <template #node-subnet="{ data }"><div class="n">{{ label(data) }}</div></template>
      <template #node-instance="{ data }"><div class="n">{{ label(data) }}</div></template>
      <template #node-gateway="{ data }"><div class="n">{{ label(data) }}</div></template>
      <template #node-internet="{ data }"><div class="n">{{ label(data) }}</div></template>
      <Background :gap="18" />
      <Controls :show-interactive="false" />
    </VueFlow>
  </div>
</template>

<style scoped>
.mini {
  height: 380px;
  border: 1px solid var(--border);
  border-radius: 8px;
}
.n {
  font-size: 10px;
  color: var(--text);
}
:deep(.vue-flow__node-vpc),
:deep(.vue-flow__node-subnet),
:deep(.vue-flow__node-instance),
:deep(.vue-flow__node-gateway),
:deep(.vue-flow__node-internet) {
  background: var(--bg-elev2);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 4px 8px;
}
:deep(.vue-flow__node-gateway) {
  border-color: var(--accent);
}
</style>
