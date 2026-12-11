<script setup lang="ts">
import { computed, reactive, ref, watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Route } from '@cloudlab/network-simulator';
import ModalDialog from '@/components/ModalDialog.vue';
import ModeBadge from '@/components/ModeBadge.vue';
import RoutesEditor from '@/components/RoutesEditor.vue';
import { vpcName } from '@/lib/topo-helpers';
import { useTopologyStore } from '@/stores/topology';

const { t } = useI18n();
const store = useTopologyStore();
const selected = ref('');
const creating = ref(false);
const form = reactive({ name: 'new-rt', vpcId: '' });

watchEffect(() => {
  if (!store.topology.routeTables.some((r) => r.id === selected.value)) selected.value = store.topology.routeTables[0]?.id ?? '';
});
const rt = computed(() => store.topology.routeTables.find((r) => r.id === selected.value));
const vpc = computed(() => store.topology.vpcs.find((v) => v.id === rt.value?.vpcId));
const subnetsOfVpc = computed(() => store.topology.subnets.filter((s) => s.vpcId === rt.value?.vpcId));

function setRoutes(routes: Route[]) {
  const id = selected.value;
  store.mutate((t) => {
    const r = t.routeTables.find((x) => x.id === id);
    if (r) r.routes = routes;
  });
}
function toggleAssoc(subnetId: string, on: boolean) {
  const id = selected.value;
  store.mutate((t) => {
    const s = t.subnets.find((x) => x.id === subnetId);
    if (!s) return;
    if (on) s.routeTableId = id;
    else if (s.routeTableId === id) delete s.routeTableId;
  });
}
function create() {
  if (!form.vpcId) return;
  const id = store.newId('rt');
  store.upsert('routeTables', { id, name: form.name || 'rt', vpcId: form.vpcId, routes: [] });
  selected.value = id;
  creating.value = false;
}
function del() {
  if (rt.value && confirm(t('common.confirmDelete', { name: rt.value.name }))) store.remove('routeTables', rt.value.id);
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>{{ t('nav.routeTables') }} <ModeBadge mode="simulation" /></h1>
        <p>路由按<strong>最长前缀匹配</strong>选择；同长度时 local &gt; static &gt; bgp，再比较 metric。BGP 路由在下一跳故障时被撤销，static 不会。</p>
      </div>
      <button class="primary" @click="(form.vpcId = store.topology.vpcs[0]?.id ?? ''), (creating = true)">{{ t('common.create') }}</button>
    </div>
    <div class="layout">
      <div class="card list">
        <button v-for="r in store.topology.routeTables" :key="r.id" class="item" :class="{ active: r.id === selected }" :data-testid="`rt-${r.name}`" @click="selected = r.id">
          <strong>{{ r.name }}</strong><span class="faint small">{{ vpcName(store.topology, r.vpcId) }} · {{ r.routes.length }} routes</span>
        </button>
        <p v-if="!store.topology.routeTables.length" class="muted">{{ t('common.empty') }}</p>
      </div>
      <div v-if="rt" class="card stack">
        <div class="row">
          <h2 style="margin: 0">{{ rt.name }}</h2>
          <span class="badge neutral">{{ vpcName(store.topology, rt.vpcId) }}</span>
          <span class="spacer" />
          <button class="small danger" @click="del">{{ t('common.delete') }}</button>
        </div>
        <RoutesEditor :routes="rt.routes" :topology="store.topology" mode="subnet" :vpc-id="rt.vpcId" :implicit-local="vpc?.cidr" @change="setRoutes" />
        <div>
          <h3>Subnet associations</h3>
          <label v-for="s in subnetsOfVpc" :key="s.id" class="row small">
            <input type="checkbox" :checked="s.routeTableId === rt.id" @change="toggleAssoc(s.id, ($event.target as HTMLInputElement).checked)" />
            {{ s.name }} <code>{{ s.cidr }}</code>
            <span v-if="s.routeTableId && s.routeTableId !== rt.id" class="faint">(currently {{ store.topology.routeTables.find((x) => x.id === s.routeTableId)?.name }})</span>
          </label>
        </div>
      </div>
    </div>
    <ModalDialog v-if="creating" :title="t('common.create')" @close="creating = false">
      <div class="form-grid">
        <label class="field">{{ t('common.name') }}<input v-model="form.name" /></label>
        <label class="field">VPC<select v-model="form.vpcId"><option v-for="v in store.topology.vpcs" :key="v.id" :value="v.id">{{ v.name }}</option></select></label>
      </div>
      <template #footer><button class="primary" @click="create">{{ t('common.create') }}</button></template>
    </ModalDialog>
  </div>
</template>

<style scoped>
.layout {
  display: grid;
  grid-template-columns: 260px 1fr;
  gap: 14px;
  align-items: start;
}
.list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px;
}
.item {
  flex-direction: column;
  align-items: flex-start;
  background: transparent;
  border-color: transparent;
}
.item.active {
  background: var(--accent-bg);
  border-color: var(--accent);
}
@media (max-width: 900px) {
  .layout {
    grid-template-columns: 1fr;
  }
}
</style>
