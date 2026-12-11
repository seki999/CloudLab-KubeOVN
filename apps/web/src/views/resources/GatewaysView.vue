<script setup lang="ts">
import { computed, reactive, ref, watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';
import { isValidIp, ROUTER_GATEWAYS } from '@cloudlab/network-simulator';
import type { Gateway, GatewayType, Route } from '@cloudlab/network-simulator';
import ModalDialog from '@/components/ModalDialog.vue';
import ModeBadge from '@/components/ModeBadge.vue';
import RoutesEditor from '@/components/RoutesEditor.vue';
import { GATEWAY_LABEL, vpcName } from '@/lib/topo-helpers';
import { useTopologyStore } from '@/stores/topology';

const { t } = useI18n();
const store = useTopologyStore();
const selected = ref('');
const editing = ref(false);
const error = ref('');
const types = Object.keys(GATEWAY_LABEL) as GatewayType[];
const form = reactive<Gateway>({ id: '', name: '', type: 'igw', vpcIds: [], state: 'up' });

watchEffect(() => {
  if (!store.topology.gateways.some((g) => g.id === selected.value)) selected.value = store.topology.gateways[0]?.id ?? '';
});
const gw = computed(() => store.topology.gateways.find((g) => g.id === selected.value));
const isRouter = (g?: Gateway) => !!g && ROUTER_GATEWAYS.includes(g.type);
const publicSubnets = computed(() => store.topology.subnets.filter((s) => form.vpcIds.includes(s.vpcId)));

function open(g?: Gateway) {
  error.value = '';
  Object.assign(form, { id: '', name: 'new-gateway', type: 'igw', vpcIds: [], state: 'up', subnetId: undefined, publicIp: undefined, mtu: undefined, asn: undefined, routes: undefined, region: undefined, provider: undefined, latencyMs: undefined }, g ? structuredClone(JSON.parse(JSON.stringify(g))) : {});
  editing.value = true;
}
function save() {
  if (!form.name.trim()) return void (error.value = 'Name required');
  if (form.type === 'peering' && form.vpcIds.length !== 2) return void (error.value = 'Peering needs exactly two VPCs');
  if (['igw', 'nat', 'vgw'].includes(form.type) && form.vpcIds.length !== 1) return void (error.value = `${form.type} attaches to exactly one VPC`);
  if (form.type === 'nat' && (!form.subnetId || !form.publicIp)) return void (error.value = 'NAT needs a subnet and a public IP');
  if (form.publicIp && !isValidIp(form.publicIp)) return void (error.value = 'Invalid public IP');
  const g: Gateway = JSON.parse(JSON.stringify({ ...form, id: form.id || store.newId(form.type) }));
  if (isRouter(g) && !g.routes) g.routes = [];
  if (!isRouter(g)) delete g.routes;
  if (g.type !== 'nat') {
    delete g.subnetId;
    delete g.publicIp;
  }
  store.upsert('gateways', g);
  selected.value = g.id;
  editing.value = false;
}
function toggleState(g: Gateway) {
  store.mutate((t) => {
    const x = t.gateways.find((y) => y.id === g.id);
    if (x) x.state = x.state === 'up' ? 'down' : 'up';
  });
}
function setRoutes(routes: Route[]) {
  const id = selected.value;
  store.mutate((t) => {
    const g = t.gateways.find((x) => x.id === id);
    if (g) g.routes = routes;
  });
}
function del(g: Gateway) {
  if (confirm(t('common.confirmDelete', { name: g.name }))) store.remove('gateways', g.id);
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>{{ t('nav.gateways') }} <ModeBadge mode="simulation" /></h1>
        <p>IGW / NAT / Peering / TGW / DRG / VGW / DX / VPN。TGW、DRG、DX、VPN 为<strong>教学抽象模型</strong>：拥有自己的路由表，用于理解路由传播，不代表实现了真实的云服务。</p>
      </div>
      <button class="primary" data-testid="gw-create" @click="open()">{{ t('common.create') }}</button>
    </div>
    <div class="md-layout">
      <div class="card md-list">
        <button v-for="g in store.topology.gateways" :key="g.id" class="md-item" :class="{ active: g.id === selected }" :data-testid="`gw-${g.name}`" @click="selected = g.id">
          <span class="row"><strong>{{ g.name }}</strong> <span class="badge" :class="g.state === 'up' ? 'ok' : 'err'">{{ g.state }}</span></span>
          <span class="faint small">{{ g.type.toUpperCase() }} · {{ g.vpcIds.map((v) => vpcName(store.topology, v)).join(', ') || 'WAN' }}</span>
        </button>
      </div>
      <div v-if="gw" class="card stack">
        <div class="row">
          <h2 style="margin: 0">{{ gw.name }}</h2>
          <span class="badge neutral">{{ GATEWAY_LABEL[gw.type] }}</span>
          <span class="spacer" />
          <button class="small" :data-testid="`gw-toggle-${gw.name}`" @click="toggleState(gw)">{{ gw.state === 'up' ? 'Set DOWN (inject failure)' : 'Set UP (recover)' }}</button>
          <button class="small" @click="open(gw)">{{ t('common.edit') }}</button>
          <button class="small danger" @click="del(gw)">{{ t('common.delete') }}</button>
        </div>
        <table>
          <tbody>
            <tr><th>Attachments</th><td>{{ gw.vpcIds.map((v) => vpcName(store.topology, v)).join(', ') || '— (WAN only)' }}</td></tr>
            <tr v-if="gw.subnetId"><th>Subnet</th><td>{{ store.topology.subnets.find((s) => s.id === gw?.subnetId)?.name }}</td></tr>
            <tr v-if="gw.publicIp"><th>Public IP</th><td class="mono">{{ gw.publicIp }}</td></tr>
            <tr v-if="gw.asn"><th>ASN</th><td>{{ gw.asn }}</td></tr>
            <tr v-if="gw.mtu"><th>MTU</th><td>{{ gw.mtu }}</td></tr>
            <tr v-if="gw.latencyMs"><th>Latency (teaching value)</th><td>{{ gw.latencyMs }} ms</td></tr>
          </tbody>
        </table>
        <template v-if="isRouter(gw)">
          <h3>{{ gw.type.toUpperCase() }} route table</h3>
          <RoutesEditor :routes="gw.routes ?? []" :topology="store.topology" mode="gateway" :gateway-id="gw.id" @change="setRoutes" />
        </template>
      </div>
    </div>
    <ModalDialog v-if="editing" :title="form.id ? t('common.edit') : t('common.create')" @close="editing = false">
      <div class="form-grid">
        <label class="field">{{ t('common.name') }}<input v-model="form.name" data-testid="gw-name" /></label>
        <label class="field">Type<select v-model="form.type" data-testid="gw-type" :disabled="!!form.id"><option v-for="x in types" :key="x" :value="x">{{ x }} — {{ GATEWAY_LABEL[x] }}</option></select></label>
        <label class="field">State<select v-model="form.state"><option>up</option><option>down</option></select></label>
        <label v-if="form.type === 'nat'" class="field">Subnet<select v-model="form.subnetId"><option v-for="s in publicSubnets" :key="s.id" :value="s.id">{{ s.name }} ({{ s.tier }})</option></select></label>
        <label v-if="form.type === 'nat'" class="field">Public IP<input v-model="form.publicIp" placeholder="203.0.113.x" /></label>
        <label v-if="isRouter(form)" class="field">ASN<input v-model.number="form.asn" type="number" /></label>
        <label class="field">MTU<input v-model.number="form.mtu" type="number" placeholder="(none)" data-testid="gw-mtu" /></label>
      </div>
      <fieldset style="margin-top: 10px">
        <legend class="small muted">Attached VPCs</legend>
        <label v-for="v in store.topology.vpcs" :key="v.id" class="row small">
          <input v-model="form.vpcIds" type="checkbox" :value="v.id" :data-testid="`gw-vpc-${v.id}`" /> {{ v.name }} <code>{{ v.cidr }}</code>
        </label>
      </fieldset>
      <p v-if="error" class="error-text">{{ error }}</p>
      <template #footer>
        <button @click="editing = false">{{ t('common.cancel') }}</button>
        <button class="primary" data-testid="gw-save" @click="save">{{ t('common.save') }}</button>
      </template>
    </ModalDialog>
  </div>
</template>
