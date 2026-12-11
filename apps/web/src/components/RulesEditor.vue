<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { describeAclRule, describeSgRule, isValidCidr } from '@cloudlab/network-simulator';
import type { AclRule, RuleProtocol, SecurityGroup, SgRule } from '@cloudlab/network-simulator';

type Rule = SgRule | AclRule;
const props = defineProps<{ rules: Rule[]; kind: 'sg' | 'acl'; groups?: SecurityGroup[]; testid?: string }>();
const emit = defineEmits<{ change: [rules: Rule[]] }>();
const { t } = useI18n();

const form = reactive({ protocol: 'tcp' as RuleProtocol, ports: '', peerType: 'cidr' as 'cidr' | 'sg', cidr: '0.0.0.0/0', sg: '', ruleNo: '', action: 'allow' as 'allow' | 'deny', description: '' });
const error = ref('');

function parsePorts(): [number, number] | null | 'err' {
  if (form.protocol === 'all' || form.protocol === 'icmp' || !form.ports.trim()) return null;
  const m = /^(\d{1,5})(?:\s*-\s*(\d{1,5}))?$/.exec(form.ports.trim());
  if (!m) return 'err';
  const a = Number(m[1]);
  const b = m[2] ? Number(m[2]) : a;
  if (a < 0 || b > 65535 || a > b) return 'err';
  return [a, b];
}

function add() {
  error.value = '';
  const ports = parsePorts();
  if (ports === 'err') return void (error.value = 'Ports: "80" or "1024-65535"');
  const id = `rule-${Math.random().toString(36).slice(2, 8)}`;
  if (props.kind === 'acl') {
    if (!isValidCidr(form.cidr)) return void (error.value = `Invalid CIDR ${form.cidr}`);
    const ruleNo = Number(form.ruleNo || (Math.max(0, ...props.rules.map((r) => (r as AclRule).ruleNo)) + 10));
    if (!Number.isInteger(ruleNo) || ruleNo < 1 || ruleNo > 32766) return void (error.value = 'Rule number 1-32766');
    if (props.rules.some((r) => (r as AclRule).ruleNo === ruleNo)) return void (error.value = `Rule #${ruleNo} already exists`);
    const r: AclRule = { id, ruleNo, protocol: form.protocol, action: form.action, cidr: form.cidr.trim(), ...(ports ? { fromPort: ports[0], toPort: ports[1] } : {}) };
    emit('change', [...props.rules, r]);
  } else {
    const r: SgRule = { id, protocol: form.protocol, ...(ports ? { fromPort: ports[0], toPort: ports[1] } : {}) };
    if (form.peerType === 'cidr') {
      if (!isValidCidr(form.cidr)) return void (error.value = `Invalid CIDR ${form.cidr}`);
      r.cidr = form.cidr.trim();
    } else {
      if (!form.sg) return void (error.value = 'Select a security group');
      r.securityGroupId = form.sg;
    }
    if (form.description) r.description = form.description;
    emit('change', [...props.rules, r]);
  }
  form.ports = '';
  form.ruleNo = '';
}

function del(id: string) {
  emit('change', props.rules.filter((r) => r.id !== id));
}
const sorted = () => (props.kind === 'acl' ? [...props.rules].sort((a, b) => (a as AclRule).ruleNo - (b as AclRule).ruleNo) : props.rules);
const groupName = (id: string) => props.groups?.find((g) => g.id === id)?.name ?? id;
</script>

<template>
  <div class="stack" :data-testid="testid">
    <div class="table-wrap">
      <table>
        <thead><tr><th>Rule</th><th v-if="kind === 'sg'">Description</th><th /></tr></thead>
        <tbody>
          <tr v-for="r in sorted()" :key="r.id">
            <td class="mono">{{ kind === 'acl' ? describeAclRule(r as AclRule) : describeSgRule(r as SgRule, groupName) }}</td>
            <td v-if="kind === 'sg'" class="muted">{{ (r as SgRule).description }}</td>
            <td><button class="small danger" @click="del(r.id)">{{ t('common.delete') }}</button></td>
          </tr>
          <tr v-if="kind === 'acl'"><td class="mono faint">* DENY all 0.0.0.0/0 (implicit)</td><td /></tr>
          <tr v-if="kind === 'sg' && !rules.length"><td class="faint" colspan="3">(no rules → implicit deny)</td></tr>
        </tbody>
      </table>
    </div>
    <div class="form-grid">
      <label v-if="kind === 'acl'" class="field">Rule #<input v-model="form.ruleNo" type="number" min="1" placeholder="auto" /></label>
      <label v-if="kind === 'acl'" class="field">Action<select v-model="form.action"><option value="allow">allow</option><option value="deny">deny</option></select></label>
      <label class="field">Protocol
        <select v-model="form.protocol" data-testid="rule-protocol"><option value="tcp">tcp</option><option value="udp">udp</option><option value="icmp">icmp</option><option value="all">all</option></select>
      </label>
      <label class="field">Ports<input v-model="form.ports" placeholder="80 / 1024-65535" :disabled="form.protocol === 'all' || form.protocol === 'icmp'" data-testid="rule-ports" /></label>
      <label v-if="kind === 'sg'" class="field">Peer
        <select v-model="form.peerType" data-testid="rule-peer-type"><option value="cidr">CIDR</option><option value="sg">Security Group</option></select>
      </label>
      <label v-if="kind === 'acl' || form.peerType === 'cidr'" class="field">CIDR<input v-model="form.cidr" data-testid="rule-cidr" /></label>
      <label v-else class="field">Source SG
        <select v-model="form.sg" data-testid="rule-sg"><option value="" disabled>—</option><option v-for="g in groups" :key="g.id" :value="g.id">{{ g.name }}</option></select>
      </label>
      <label v-if="kind === 'sg'" class="field">Description<input v-model="form.description" /></label>
      <button class="primary" data-testid="rule-add" @click="add">{{ t('common.add') }}</button>
    </div>
    <p v-if="error" class="error-text">{{ error }}</p>
  </div>
</template>
