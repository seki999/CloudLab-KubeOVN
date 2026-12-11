<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { isValidCidr } from '@cloudlab/network-simulator';
import type { Route, RouteOrigin, Topology } from '@cloudlab/network-simulator';
import { describeTarget } from '@/lib/topo-helpers';

/**
 * Edits a route list. mode 'subnet': targets are gateways attached to the VPC.
 * mode 'gateway': targets are VPC attachments or other gateways (router gateways).
 */
const props = defineProps<{ routes: Route[]; topology: Topology; mode: 'subnet' | 'gateway'; vpcId?: string; gatewayId?: string; implicitLocal?: string }>();
const emit = defineEmits<{ change: [routes: Route[]] }>();
const { t } = useI18n();

const form = reactive({ destination: '', targetType: 'gateway' as 'gateway' | 'vpc' | 'blackhole', targetId: '', origin: 'static' as RouteOrigin, metric: '' });
const error = ref('');

const gatewayOptions = computed(() =>
  props.mode === 'subnet'
    ? props.topology.gateways.filter((g) => props.vpcId && g.vpcIds.includes(props.vpcId))
    : props.topology.gateways.filter((g) => g.id !== props.gatewayId && ['tgw', 'drg', 'vgw', 'dxgw', 'vpn'].includes(g.type)),
);
const vpcOptions = computed(() => {
  const gw = props.topology.gateways.find((g) => g.id === props.gatewayId);
  return props.topology.vpcs.filter((v) => gw?.vpcIds.includes(v.id));
});

function add() {
  error.value = '';
  if (!isValidCidr(form.destination)) {
    error.value = `Invalid CIDR: ${form.destination}`;
    return;
  }
  if (form.targetType !== 'blackhole' && !form.targetId) {
    error.value = 'Select a target';
    return;
  }
  const r: Route = {
    id: `r-${Math.random().toString(36).slice(2, 8)}`,
    destination: form.destination.trim(),
    target: form.targetType === 'blackhole' ? { type: 'blackhole' } : { type: form.targetType, id: form.targetId },
    origin: form.origin,
  };
  if (form.metric !== '') r.metric = Number(form.metric);
  emit('change', [...props.routes, r]);
  form.destination = '';
}
function del(id: string) {
  emit('change', props.routes.filter((r) => r.id !== id));
}
function update(id: string, patch: Partial<Route>) {
  emit('change', props.routes.map((r) => (r.id === id ? { ...r, ...patch } : r)));
}
</script>

<template>
  <div class="stack">
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Destination</th><th>Target</th><th>Origin</th><th>Metric</th><th /></tr>
        </thead>
        <tbody>
          <tr v-if="implicitLocal">
            <td class="mono">{{ implicitLocal }}</td><td>local</td><td><span class="badge neutral">local (implicit)</span></td><td>—</td><td />
          </tr>
          <tr v-for="r in routes" :key="r.id">
            <td class="mono">{{ r.destination }}</td>
            <td :class="{ 'error-text': r.target.type === 'gateway' && !topology.gateways.some((g) => g.id === r.target.id) }">{{ describeTarget(topology, r) }}</td>
            <td>
              <select :value="r.origin" :aria-label="`origin ${r.destination}`" @change="update(r.id, { origin: ($event.target as HTMLSelectElement).value as RouteOrigin })">
                <option value="static">static</option>
                <option value="bgp">bgp</option>
              </select>
            </td>
            <td>
              <input :value="r.metric ?? ''" type="number" min="0" style="width: 72px" :aria-label="`metric ${r.destination}`" @change="update(r.id, { metric: ($event.target as HTMLInputElement).value === '' ? undefined : Number(($event.target as HTMLInputElement).value) })" />
            </td>
            <td><button class="small danger" @click="del(r.id)">{{ t('common.delete') }}</button></td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="form-grid" data-testid="route-form">
      <label class="field">Destination CIDR<input v-model="form.destination" placeholder="0.0.0.0/0" data-testid="route-dest" /></label>
      <label class="field">Target type
        <select v-model="form.targetType" data-testid="route-target-type">
          <option value="gateway">gateway</option>
          <option v-if="mode === 'gateway'" value="vpc">VPC attachment</option>
          <option value="blackhole">blackhole</option>
        </select>
      </label>
      <label v-if="form.targetType === 'gateway'" class="field">Gateway
        <select v-model="form.targetId" data-testid="route-target">
          <option value="" disabled>—</option>
          <option v-for="g in gatewayOptions" :key="g.id" :value="g.id">{{ g.type.toUpperCase() }} {{ g.name }}</option>
        </select>
      </label>
      <label v-if="form.targetType === 'vpc'" class="field">VPC
        <select v-model="form.targetId">
          <option value="" disabled>—</option>
          <option v-for="v in vpcOptions" :key="v.id" :value="v.id">{{ v.name }}</option>
        </select>
      </label>
      <label class="field">Origin
        <select v-model="form.origin" data-testid="route-origin"><option value="static">static</option><option value="bgp">bgp</option></select>
      </label>
      <label class="field">Metric<input v-model="form.metric" type="number" min="0" placeholder="100" /></label>
      <button class="primary" data-testid="route-add" @click="add">{{ t('common.add') }}</button>
    </div>
    <p v-if="error" class="error-text">{{ error }}</p>
  </div>
</template>
