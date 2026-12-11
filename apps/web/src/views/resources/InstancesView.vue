<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { isValidIp } from '@cloudlab/network-simulator';
import type { Instance, InstanceKind, Listener } from '@cloudlab/network-simulator';
import ModalDialog from '@/components/ModalDialog.vue';
import ModeBadge from '@/components/ModeBadge.vue';
import { ipInSubnet, nextFreeIp, sortIp, subnetName } from '@/lib/topo-helpers';
import { useTopologyStore } from '@/stores/topology';

const { t } = useI18n();
const store = useTopologyStore();
const editing = ref(false);
const error = ref('');
const kinds: InstanceKind[] = ['vm', 'pod', 'database', 'function', 'loadbalancer', 'apigateway', 'device'];
const form = reactive({ id: '', name: '', kind: 'vm' as InstanceKind, subnetId: '', ip: '', publicIp: '', securityGroupIds: [] as string[], listeners: '' });

const list = computed(() => [...store.topology.instances].sort((a, b) => sortIp(a.ip, b.ip)));
const subnet = computed(() => store.topology.subnets.find((s) => s.id === form.subnetId));
const sgOptions = computed(() => store.topology.securityGroups.filter((g) => g.vpcId === subnet.value?.vpcId));

const fmtListeners = (l: Listener[]) => l.map((x) => `${x.protocol}/${x.port}`).join(', ');
function parseListeners(s: string): Listener[] | null {
  if (!s.trim()) return [];
  const out: Listener[] = [];
  for (const part of s.split(/[,\s]+/).filter(Boolean)) {
    const m = /^(tcp|udp)\/(\d{1,5})$/i.exec(part);
    if (!m || Number(m[2]) > 65535 || Number(m[2]) < 1) return null;
    out.push({ protocol: m[1].toLowerCase() as 'tcp' | 'udp', port: Number(m[2]) });
  }
  return out;
}

function open(i?: Instance) {
  error.value = '';
  if (i) Object.assign(form, { ...i, publicIp: i.publicIp ?? '', securityGroupIds: [...i.securityGroupIds], listeners: fmtListeners(i.listeners) });
  else {
    const subnetId = store.topology.subnets[0]?.id ?? '';
    Object.assign(form, { id: '', name: 'new-instance', kind: 'vm', subnetId, ip: nextFreeIp(store.topology, subnetId) ?? '', publicIp: '', securityGroupIds: [], listeners: 'tcp/80' });
  }
  editing.value = true;
}
function onSubnet() {
  if (!form.id) form.ip = nextFreeIp(store.topology, form.subnetId) ?? '';
  form.securityGroupIds = form.securityGroupIds.filter((id) => sgOptions.value.some((g) => g.id === id));
}
function save() {
  if (!subnet.value) return void (error.value = 'Select a subnet');
  if (!isValidIp(form.ip) || !ipInSubnet(subnet.value.cidr, form.ip)) return void (error.value = `IP must be inside ${subnet.value.cidr}`);
  if (form.publicIp && !isValidIp(form.publicIp)) return void (error.value = 'Invalid public IP');
  const listeners = parseListeners(form.listeners);
  if (!listeners) return void (error.value = 'Listeners format: tcp/80, udp/514');
  const inst: Instance = { id: form.id || store.newId('i'), name: form.name.trim() || 'instance', kind: form.kind, subnetId: form.subnetId, ip: form.ip.trim(), securityGroupIds: [...form.securityGroupIds], listeners };
  if (form.publicIp) inst.publicIp = form.publicIp.trim();
  store.upsert('instances', inst);
  editing.value = false;
}
function del(i: Instance) {
  if (confirm(t('common.confirmDelete', { name: i.name }))) store.remove('instances', i.id);
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>{{ t('nav.instances') }} <ModeBadge mode="simulation" /></h1>
        <p>VM / Pod / 数据库 / 函数等工作负载的<strong>模拟</strong>端点。LIVE LAB 中 VM 对应 KubeVirt (Phase 4)，Pod 对应带固定 IP 注解的 Kubernetes Pod。</p>
      </div>
      <button class="primary" data-testid="inst-create" :disabled="!store.topology.subnets.length" @click="open()">{{ t('common.create') }}</button>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>{{ t('common.name') }}</th><th>Kind</th><th>Subnet</th><th>Private IP</th><th>Public IP</th><th>Security groups</th><th>Listening</th><th>{{ t('common.actions') }}</th></tr></thead>
        <tbody>
          <tr v-for="i in list" :key="i.id">
            <td><strong>{{ i.name }}</strong></td>
            <td><span class="badge neutral">{{ i.kind }}</span></td>
            <td>{{ subnetName(store.topology, i.subnetId) }}</td>
            <td class="mono">{{ i.ip }}</td>
            <td class="mono">{{ i.publicIp ?? '—' }}</td>
            <td>{{ i.securityGroupIds.map((id) => store.topology.securityGroups.find((g) => g.id === id)?.name ?? id).join(', ') || '—' }}</td>
            <td class="mono small">{{ fmtListeners(i.listeners) || '—' }}</td>
            <td class="row">
              <RouterLink class="btn small" :to="{ path: '/packet', query: { dst: i.ip } }">Packet →</RouterLink>
              <button class="small" @click="open(i)">{{ t('common.edit') }}</button>
              <button class="small danger" @click="del(i)">{{ t('common.delete') }}</button>
            </td>
          </tr>
          <tr v-if="!list.length"><td colspan="8" class="muted">{{ t('common.empty') }}</td></tr>
        </tbody>
      </table>
    </div>
    <ModalDialog v-if="editing" :title="form.id ? t('common.edit') : t('common.create')" @close="editing = false">
      <div class="form-grid">
        <label class="field">{{ t('common.name') }}<input v-model="form.name" data-testid="inst-name" /></label>
        <label class="field">Kind<select v-model="form.kind"><option v-for="k in kinds" :key="k">{{ k }}</option></select></label>
        <label class="field">Subnet<select v-model="form.subnetId" @change="onSubnet"><option v-for="s in store.topology.subnets" :key="s.id" :value="s.id">{{ s.name }} ({{ s.cidr }})</option></select></label>
        <label class="field">Private IP<input v-model="form.ip" data-testid="inst-ip" /></label>
        <label class="field">Public IP / EIP<input v-model="form.publicIp" placeholder="(none)" data-testid="inst-public-ip" /></label>
        <label class="field">Listeners<input v-model="form.listeners" placeholder="tcp/80, udp/514" data-testid="inst-listeners" /></label>
      </div>
      <fieldset style="margin-top: 10px">
        <legend class="small muted">Security groups</legend>
        <label v-for="g in sgOptions" :key="g.id" class="row small"><input v-model="form.securityGroupIds" type="checkbox" :value="g.id" /> {{ g.name }}</label>
        <span v-if="!sgOptions.length" class="faint small">—</span>
      </fieldset>
      <p v-if="error" class="error-text">{{ error }}</p>
      <template #footer>
        <button @click="editing = false">{{ t('common.cancel') }}</button>
        <button class="primary" data-testid="inst-save" @click="save">{{ t('common.save') }}</button>
      </template>
    </ModalDialog>
  </div>
</template>
