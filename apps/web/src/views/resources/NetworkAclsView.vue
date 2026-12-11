<script setup lang="ts">
import { computed, reactive, ref, watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';
import type { AclRule } from '@cloudlab/network-simulator';
import ModalDialog from '@/components/ModalDialog.vue';
import ModeBadge from '@/components/ModeBadge.vue';
import RulesEditor from '@/components/RulesEditor.vue';
import { vpcName } from '@/lib/topo-helpers';
import { useTopologyStore } from '@/stores/topology';

const { t } = useI18n();
const store = useTopologyStore();
const selected = ref('');
const creating = ref(false);
const form = reactive({ name: 'new-nacl', vpcId: '' });
watchEffect(() => {
  if (!store.topology.networkAcls.some((g) => g.id === selected.value)) selected.value = store.topology.networkAcls[0]?.id ?? '';
});
const acl = computed(() => store.topology.networkAcls.find((g) => g.id === selected.value));
const subnets = computed(() => store.topology.subnets.filter((s) => s.vpcId === acl.value?.vpcId));

function setRules(dir: 'ingress' | 'egress', rules: AclRule[]) {
  const id = selected.value;
  store.mutate((t) => {
    const a = t.networkAcls.find((x) => x.id === id);
    if (a) a[dir] = rules;
  });
}
function toggleAssoc(subnetId: string, on: boolean) {
  const id = selected.value;
  store.mutate((t) => {
    const s = t.subnets.find((x) => x.id === subnetId);
    if (!s) return;
    if (on) s.networkAclId = id;
    else if (s.networkAclId === id) delete s.networkAclId;
  });
}
function create() {
  if (!form.vpcId) return;
  const id = store.newId('acl');
  store.upsert('networkAcls', { id, name: form.name || 'nacl', vpcId: form.vpcId, ingress: [], egress: [] });
  selected.value = id;
  creating.value = false;
}
function del() {
  if (acl.value && confirm(t('common.confirmDelete', { name: acl.value.name }))) store.remove('networkAcls', acl.value.id);
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>{{ t('nav.networkAcls') }} <ModeBadge mode="simulation" /></h1>
        <p>Network ACL / Security List：<strong>无状态</strong>，按规则号从小到大匹配，第一条命中即生效，最后隐式拒绝。返回流量（临时端口）必须显式放行。→ Kube-OVN Subnet ACL</p>
      </div>
      <button class="primary" @click="(form.vpcId = store.topology.vpcs[0]?.id ?? ''), (creating = true)">{{ t('common.create') }}</button>
    </div>
    <div class="md-layout">
      <div class="card md-list">
        <button v-for="a in store.topology.networkAcls" :key="a.id" class="md-item" :class="{ active: a.id === selected }" :data-testid="`acl-${a.name}`" @click="selected = a.id">
          <strong>{{ a.name }}</strong><span class="faint small">{{ vpcName(store.topology, a.vpcId) }}</span>
        </button>
        <p v-if="!store.topology.networkAcls.length" class="muted small">没有自定义 ACL：所有子网使用默认 ACL（允许全部）。</p>
      </div>
      <div v-if="acl" class="card stack">
        <div class="row">
          <h2 style="margin: 0">{{ acl.name }}</h2>
          <span class="spacer" />
          <button class="small danger" @click="del">{{ t('common.delete') }}</button>
        </div>
        <h3>Inbound</h3>
        <RulesEditor kind="acl" testid="acl-ingress" :rules="acl.ingress" @change="(r) => setRules('ingress', r as AclRule[])" />
        <h3>Outbound</h3>
        <RulesEditor kind="acl" testid="acl-egress" :rules="acl.egress" @change="(r) => setRules('egress', r as AclRule[])" />
        <h3>Subnet associations</h3>
        <label v-for="s in subnets" :key="s.id" class="row small">
          <input type="checkbox" :checked="s.networkAclId === acl.id" @change="toggleAssoc(s.id, ($event.target as HTMLInputElement).checked)" />
          {{ s.name }} <code>{{ s.cidr }}</code>
        </label>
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
