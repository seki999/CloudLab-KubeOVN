<script setup lang="ts">
import { computed, reactive, ref, watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';
import type { SgRule } from '@cloudlab/network-simulator';
import ModalDialog from '@/components/ModalDialog.vue';
import ModeBadge from '@/components/ModeBadge.vue';
import RulesEditor from '@/components/RulesEditor.vue';
import { vpcName } from '@/lib/topo-helpers';
import { useTopologyStore } from '@/stores/topology';

const { t } = useI18n();
const store = useTopologyStore();
const selected = ref('');
const creating = ref(false);
const form = reactive({ name: 'new-sg', vpcId: '' });
watchEffect(() => {
  if (!store.topology.securityGroups.some((g) => g.id === selected.value)) selected.value = store.topology.securityGroups[0]?.id ?? '';
});
const sg = computed(() => store.topology.securityGroups.find((g) => g.id === selected.value));
const peers = computed(() => store.topology.securityGroups.filter((g) => g.vpcId === sg.value?.vpcId));
const members = computed(() => store.topology.instances.filter((i) => sg.value && i.securityGroupIds.includes(sg.value.id)));

function setRules(dir: 'ingress' | 'egress', rules: SgRule[]) {
  const id = selected.value;
  store.mutate((t) => {
    const g = t.securityGroups.find((x) => x.id === id);
    if (g) g[dir] = rules;
  });
}
function create() {
  if (!form.vpcId) return;
  const id = store.newId('sg');
  store.upsert('securityGroups', { id, name: form.name || 'sg', vpcId: form.vpcId, ingress: [], egress: [{ id: store.newId('sgr'), protocol: 'all', cidr: '0.0.0.0/0' }] });
  selected.value = id;
  creating.value = false;
}
function del() {
  if (sg.value && confirm(t('common.confirmDelete', { name: sg.value.name }))) store.remove('securityGroups', sg.value.id);
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>{{ t('nav.securityGroups') }} <ModeBadge mode="simulation" /></h1>
        <p>Security Group / NSG：<strong>有状态</strong>、仅允许 (allow-only) 规则，未匹配即隐式拒绝。来源可以是 CIDR 或另一个安全组。→ Kube-OVN SecurityGroup</p>
      </div>
      <button class="primary" @click="(form.vpcId = store.topology.vpcs[0]?.id ?? ''), (creating = true)">{{ t('common.create') }}</button>
    </div>
    <div class="md-layout">
      <div class="card md-list">
        <button v-for="g in store.topology.securityGroups" :key="g.id" class="md-item" :class="{ active: g.id === selected }" :data-testid="`sg-${g.name}`" @click="selected = g.id">
          <strong>{{ g.name }}</strong><span class="faint small">{{ vpcName(store.topology, g.vpcId) }}</span>
        </button>
      </div>
      <div v-if="sg" class="card stack">
        <div class="row">
          <h2 style="margin: 0">{{ sg.name }}</h2>
          <span class="badge neutral">{{ vpcName(store.topology, sg.vpcId) }}</span>
          <span class="spacer" />
          <button class="small danger" @click="del">{{ t('common.delete') }}</button>
        </div>
        <p class="small muted">Members: {{ members.map((m) => m.name).join(', ') || '—' }}</p>
        <h3>Inbound rules (ingress)</h3>
        <RulesEditor kind="sg" testid="sg-ingress" :rules="sg.ingress" :groups="peers" @change="(r) => setRules('ingress', r as SgRule[])" />
        <h3>Outbound rules (egress)</h3>
        <RulesEditor kind="sg" testid="sg-egress" :rules="sg.egress" :groups="peers" @change="(r) => setRules('egress', r as SgRule[])" />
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
