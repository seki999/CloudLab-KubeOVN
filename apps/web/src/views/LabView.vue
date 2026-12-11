<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { getLab } from '@cloudlab/network-simulator';
import type { LabVerification } from '@cloudlab/network-simulator';
import ModeBadge from '@/components/ModeBadge.vue';
import ValidationPanel from '@/components/ValidationPanel.vue';
import { downloadText } from '@/lib/clipboard';
import { useLearningStore } from '@/stores/learning';
import { useTopologyStore } from '@/stores/topology';

const props = defineProps<{ id: string }>();
const { t, locale } = useI18n();
const store = useTopologyStore();
const learning = useLearningStore();
const lab = computed(() => getLab(props.id));
const hintsShown = ref(0);
const showSolution = ref(false);
const result = ref<LabVerification | null>(store.labResults[props.id] ?? null);
const isActive = computed(() => store.active.labId === props.id);
const hasWorkspace = computed(() => !!store.workspaces[`lab:${props.id}`]);
const title = computed(() => (lab.value ? (lab.value.title[locale.value as 'zh' | 'en' | 'ja'] ?? lab.value.title.zh) : ''));

const consoleLinks = [
  { to: '/console/subnets', label: 'Subnets' },
  { to: '/console/route-tables', label: 'Route Tables' },
  { to: '/console/security-groups', label: 'Security Groups' },
  { to: '/console/network-acls', label: 'Network ACLs' },
  { to: '/console/gateways', label: 'Gateways' },
  { to: '/console/instances', label: 'Instances' },
  { to: '/topology', label: 'Topology' },
  { to: '/packet', label: 'Packet Journey' },
];

function start(restart = false) {
  store.startLab(props.id, restart);
  result.value = null;
}
function verify() {
  const v = store.verifyActiveLab();
  result.value = v;
  if (v?.passed) learning.markLab(props.id);
}
function report() {
  if (!lab.value || !result.value) return;
  const r = result.value;
  const md = [
    `# 实验报告 / Lab report — ${title.value}`,
    '',
    `- Lab ID: \`${lab.value.id}\` (related lesson ${lab.value.lesson})`,
    `- Mode: **SIMULATION** (browser rule engine; no real infrastructure)`,
    `- Verified at: ${r.verifiedAt}`,
    `- Result: **${r.passed ? 'PASSED' : 'NOT PASSED'}**`,
    '',
    '## Checks',
    ...r.results.map((c) => `- ${c.pass ? '✅' : '❌'} ${c.label} — ${c.detail}`),
    '',
    '## Final topology (JSON)',
    '```json',
    JSON.stringify(store.topology, null, 2),
    '```',
  ].join('\n');
  downloadText(`lab-report-${lab.value.id}.md`, md, 'text/markdown');
}
</script>

<template>
  <div v-if="lab" class="page">
    <div class="page-header">
      <div>
        <RouterLink to="/labs" class="small">← {{ t('nav.labs') }}</RouterLink>
        <h1>{{ title }} <ModeBadge mode="simulation" /></h1>
        <p>{{ lab.scenario }}</p>
      </div>
      <div class="row">
        <RouterLink :to="`/learn/${lab.lesson}`" class="btn">Lesson {{ lab.lesson }}</RouterLink>
        <button v-if="!isActive" class="primary" data-testid="lab-start" @click="start(false)">{{ hasWorkspace ? t('lab.continue') : t('lab.start') }}</button>
        <button v-if="hasWorkspace" @click="start(true)">{{ t('lab.restart') }}</button>
      </div>
    </div>

    <div class="grid cols-2">
      <div class="card stack">
        <h3>{{ t('learn.objectives') }}</h3>
        <ul><li v-for="o in lab.objectives" :key="o">{{ o }}</li></ul>
        <h3>{{ t('lab.tasks') }}</h3>
        <ol><li v-for="x in lab.tasks" :key="x">{{ x }}</li></ol>
        <div v-if="isActive" class="row">
          <RouterLink v-for="l in consoleLinks" :key="l.to" :to="l.to" class="btn small">{{ l.label }}</RouterLink>
        </div>
        <h3>{{ t('lab.hints') }}</h3>
        <ol><li v-for="h in lab.hints.slice(0, hintsShown)" :key="h">{{ h }}</li></ol>
        <div class="row">
          <button class="small" :disabled="hintsShown >= lab.hints.length" @click="hintsShown++">{{ t('lab.showHint') }} ({{ hintsShown }}/{{ lab.hints.length }})</button>
          <button class="small" @click="showSolution = !showSolution">{{ t('lab.showSolution') }}</button>
        </div>
        <div v-if="showSolution" class="callout">{{ lab.solution }}</div>
      </div>
      <div class="stack">
        <div class="card stack">
          <div class="row">
            <h3 style="margin: 0">{{ t('lab.verify') }}</h3>
            <span class="spacer" />
            <button class="primary" data-testid="lab-verify" :disabled="!isActive" @click="verify">{{ t('lab.verify') }}</button>
            <button class="small" :disabled="!result" @click="report">{{ t('lab.report') }}</button>
          </div>
          <p v-if="!isActive" class="muted small">先点击“{{ t('lab.start') }}”载入实验工作区。</p>
          <div v-if="result" data-testid="lab-result">
            <div class="callout" :class="result.passed ? 'ok' : 'err'">
              <strong>{{ result.passed ? t('lab.passed') : t('lab.failed') }}</strong>
              <span class="small faint"> · {{ new Date(result.verifiedAt).toLocaleString() }}</span>
            </div>
            <ul class="checks">
              <li v-for="c in result.results" :key="c.id">
                <span class="badge" :class="c.pass ? 'ok' : 'err'">{{ c.pass ? '✔' : '✘' }}</span> {{ c.label }}
                <div class="small faint">{{ c.detail }}</div>
              </li>
            </ul>
          </div>
        </div>
        <ValidationPanel v-if="isActive" />
      </div>
    </div>
  </div>
  <div v-else class="page"><p>Unknown lab.</p></div>
</template>

<style scoped>
.checks {
  list-style: none;
  padding: 0;
  display: grid;
  gap: 8px;
}
</style>
