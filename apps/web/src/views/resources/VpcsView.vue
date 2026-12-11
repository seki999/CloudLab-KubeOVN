<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { cidrSize, isValidCidr, parseCidr } from '@cloudlab/network-simulator';
import type { CloudProvider, LogicalRegion, Vpc } from '@cloudlab/network-simulator';
import ModalDialog from '@/components/ModalDialog.vue';
import ModeBadge from '@/components/ModeBadge.vue';
import { useTopologyStore } from '@/stores/topology';

const { t } = useI18n();
const store = useTopologyStore();
const editing = ref<Vpc | null>(null);
const form = reactive<Vpc>({ id: '', name: '', provider: 'aws', region: 'tokyo', cidr: '' });
const error = ref('');
const providers: CloudProvider[] = ['aws', 'oci', 'azure', 'gcp', 'onprem'];
const regions: LogicalRegion[] = ['tokyo', 'osaka'];

function open(v?: Vpc) {
  error.value = '';
  Object.assign(form, v ?? { id: '', name: 'new-vpc', provider: 'aws', region: 'tokyo', cidr: '10.60.0.0/16' });
  editing.value = v ?? ({} as Vpc);
}
function save() {
  if (!form.name.trim()) return void (error.value = 'Name required');
  if (!isValidCidr(form.cidr)) return void (error.value = `Invalid CIDR ${form.cidr} (host bits must be zero)`);
  store.upsert('vpcs', { ...form, id: form.id || store.newId('vpc'), name: form.name.trim(), cidr: form.cidr.trim() });
  editing.value = null;
}
function del(v: Vpc) {
  if (confirm(t('common.confirmDelete', { name: v.name }))) store.remove('vpcs', v.id);
}
const count = (v: Vpc, k: 'subnets' | 'routeTables' | 'securityGroups') => store.topology[k].filter((x) => x.vpcId === v.id).length;
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>{{ t('nav.vpcs') }} <ModeBadge mode="simulation" /></h1>
        <p>VPC (AWS/GCP) · VCN (OCI) · VNet (Azure) → Kube-OVN Vpc</p>
      </div>
      <button class="primary" data-testid="vpc-create" @click="open()">{{ t('common.create') }}</button>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>{{ t('common.name') }}</th><th>Provider</th><th>Region</th><th>CIDR</th><th>Addresses</th><th>Subnets</th><th>Route tables</th><th>SGs</th><th>{{ t('common.actions') }}</th></tr></thead>
        <tbody>
          <tr v-for="v in store.topology.vpcs" :key="v.id">
            <td><strong>{{ v.name }}</strong><div class="faint small mono">{{ v.id }}</div></td>
            <td><span class="prov" :class="v.provider" /> {{ v.provider }}</td>
            <td>{{ v.region }}</td>
            <td class="mono">{{ v.cidr }}</td>
            <td>{{ isValidCidr(v.cidr) ? cidrSize(parseCidr(v.cidr).prefix).toLocaleString() : '—' }}</td>
            <td>{{ count(v, 'subnets') }}</td>
            <td>{{ count(v, 'routeTables') }}</td>
            <td>{{ count(v, 'securityGroups') }}</td>
            <td class="row">
              <button class="small" @click="open(v)">{{ t('common.edit') }}</button>
              <button class="small danger" @click="del(v)">{{ t('common.delete') }}</button>
            </td>
          </tr>
          <tr v-if="!store.topology.vpcs.length"><td colspan="9" class="muted">{{ t('common.empty') }}</td></tr>
        </tbody>
      </table>
    </div>
    <ModalDialog v-if="editing" :title="form.id ? t('common.edit') : t('common.create')" @close="editing = null">
      <div class="form-grid">
        <label class="field">{{ t('common.name') }}<input v-model="form.name" data-testid="vpc-name" /></label>
        <label class="field">Provider<select v-model="form.provider"><option v-for="p in providers" :key="p">{{ p }}</option></select></label>
        <label class="field">Region<select v-model="form.region"><option v-for="r in regions" :key="r">{{ r }}</option></select></label>
        <label class="field">CIDR<input v-model="form.cidr" data-testid="vpc-cidr" /></label>
      </div>
      <p v-if="error" class="error-text">{{ error }}</p>
      <template #footer>
        <button @click="editing = null">{{ t('common.cancel') }}</button>
        <button class="primary" data-testid="vpc-save" @click="save">{{ t('common.save') }}</button>
      </template>
    </ModalDialog>
  </div>
</template>
