<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { cidrContainsCidr, isValidCidr, usableHostCount } from '@cloudlab/network-simulator';
import type { Subnet, SubnetTier } from '@cloudlab/network-simulator';
import ModalDialog from '@/components/ModalDialog.vue';
import ModeBadge from '@/components/ModeBadge.vue';
import { nextFreeSubnet, vpcName } from '@/lib/topo-helpers';
import { useTopologyStore } from '@/stores/topology';

const { t } = useI18n();
const store = useTopologyStore();
const editing = ref(false);
const error = ref('');
const filterVpc = ref('');
const form = reactive<Subnet>({ id: '', name: '', vpcId: '', cidr: '', tier: 'private', az: 'tokyo-a' });
const tiers: SubnetTier[] = ['public', 'private', 'database', 'management'];

const list = computed(() => store.topology.subnets.filter((s) => !filterVpc.value || s.vpcId === filterVpc.value));
const rts = computed(() => store.topology.routeTables.filter((r) => r.vpcId === form.vpcId));
const acls = computed(() => store.topology.networkAcls.filter((a) => a.vpcId === form.vpcId));
const provider = (vpcId: string) => store.topology.vpcs.find((v) => v.id === vpcId)?.provider ?? 'onprem';

function open(s?: Subnet) {
  error.value = '';
  if (s) Object.assign(form, { routeTableId: undefined, networkAclId: undefined, ...s });
  else {
    const vpcId = filterVpc.value || store.topology.vpcs[0]?.id || '';
    Object.assign(form, { id: '', name: 'new-subnet', vpcId, cidr: nextFreeSubnet(store.topology, vpcId) ?? '', tier: 'private', az: 'tokyo-a', routeTableId: undefined, networkAclId: undefined });
  }
  editing.value = true;
}
function onVpcChange() {
  if (!form.id) form.cidr = nextFreeSubnet(store.topology, form.vpcId) ?? '';
  form.routeTableId = undefined;
  form.networkAclId = undefined;
}
function save() {
  const vpc = store.topology.vpcs.find((v) => v.id === form.vpcId);
  if (!vpc) return void (error.value = 'Select a VPC');
  if (!isValidCidr(form.cidr)) return void (error.value = `Invalid CIDR ${form.cidr}`);
  if (isValidCidr(vpc.cidr) && !cidrContainsCidr(vpc.cidr, form.cidr)) return void (error.value = `${form.cidr} is not inside ${vpc.cidr}`);
  const s: Subnet = { id: form.id || store.newId('subnet'), name: form.name.trim() || 'subnet', vpcId: form.vpcId, cidr: form.cidr.trim(), tier: form.tier, az: form.az.trim() || 'tokyo-a' };
  if (form.routeTableId) s.routeTableId = form.routeTableId;
  if (form.networkAclId) s.networkAclId = form.networkAclId;
  store.upsert('subnets', s);
  editing.value = false;
}
function del(s: Subnet) {
  if (confirm(t('common.confirmDelete', { name: s.name }))) store.remove('subnets', s.id);
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>{{ t('nav.subnets') }} <ModeBadge mode="simulation" /></h1>
        <p>Subnet → Kube-OVN Subnet (OVN logical switch)。可用地址数按各云平台保留规则计算。</p>
      </div>
      <div class="row">
        <select v-model="filterVpc" aria-label="filter vpc"><option value="">{{ t('common.all') }} VPC</option><option v-for="v in store.topology.vpcs" :key="v.id" :value="v.id">{{ v.name }}</option></select>
        <button class="primary" data-testid="subnet-create" :disabled="!store.topology.vpcs.length" @click="open()">{{ t('common.create') }}</button>
      </div>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>{{ t('common.name') }}</th><th>VPC</th><th>CIDR</th><th>Tier</th><th>AZ</th><th>Usable</th><th>Route table</th><th>ACL</th><th>{{ t('common.actions') }}</th></tr></thead>
        <tbody>
          <tr v-for="s in list" :key="s.id">
            <td><strong>{{ s.name }}</strong></td>
            <td>{{ vpcName(store.topology, s.vpcId) }}</td>
            <td class="mono">{{ s.cidr }}</td>
            <td><span class="badge neutral">{{ s.tier }}</span></td>
            <td>{{ s.az }}</td>
            <td>{{ isValidCidr(s.cidr, false) ? usableHostCount(s.cidr, provider(s.vpcId)) : '—' }}</td>
            <td>{{ store.topology.routeTables.find((r) => r.id === s.routeTableId)?.name ?? '— (local only)' }}</td>
            <td>{{ store.topology.networkAcls.find((a) => a.id === s.networkAclId)?.name ?? 'default (allow all)' }}</td>
            <td class="row">
              <button class="small" @click="open(s)">{{ t('common.edit') }}</button>
              <button class="small danger" @click="del(s)">{{ t('common.delete') }}</button>
            </td>
          </tr>
          <tr v-if="!list.length"><td colspan="9" class="muted">{{ t('common.empty') }}</td></tr>
        </tbody>
      </table>
    </div>
    <ModalDialog v-if="editing" :title="form.id ? t('common.edit') : t('common.create')" @close="editing = false">
      <div class="form-grid">
        <label class="field">{{ t('common.name') }}<input v-model="form.name" data-testid="subnet-name" /></label>
        <label class="field">VPC<select v-model="form.vpcId" data-testid="subnet-vpc" @change="onVpcChange"><option v-for="v in store.topology.vpcs" :key="v.id" :value="v.id">{{ v.name }} ({{ v.cidr }})</option></select></label>
        <label class="field">CIDR<input v-model="form.cidr" data-testid="subnet-cidr" /></label>
        <label class="field">Tier<select v-model="form.tier" data-testid="subnet-tier"><option v-for="x in tiers" :key="x">{{ x }}</option></select></label>
        <label class="field">AZ<input v-model="form.az" /></label>
        <label class="field">Route table<select v-model="form.routeTableId"><option :value="undefined">— (local only)</option><option v-for="r in rts" :key="r.id" :value="r.id">{{ r.name }}</option></select></label>
        <label class="field">Network ACL<select v-model="form.networkAclId"><option :value="undefined">default (allow all)</option><option v-for="a in acls" :key="a.id" :value="a.id">{{ a.name }}</option></select></label>
      </div>
      <p v-if="error" class="error-text">{{ error }}</p>
      <template #footer>
        <button @click="editing = false">{{ t('common.cancel') }}</button>
        <button class="primary" data-testid="subnet-save" @click="save">{{ t('common.save') }}</button>
      </template>
    </ModalDialog>
  </div>
</template>
