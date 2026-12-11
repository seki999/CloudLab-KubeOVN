<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import CodeBlock from '@/components/CodeBlock.vue';
import ValidationPanel from '@/components/ValidationPanel.vue';
import { buildScenarioTopology, judgeScenario, SCENARIOS } from '@/content/troubleshooting';
import type { SimScenario } from '@/content/troubleshooting';
import { useLearningStore } from '@/stores/learning';
import { useTopologyStore } from '@/stores/topology';

const props = defineProps<{ id: string }>();
const { t } = useI18n();
const store = useTopologyStore();
const learning = useLearningStore();
const scenario = computed(() => SCENARIOS.find((s) => s.id === props.id));
const hintsShown = ref(0);
const showFix = ref(false);
const result = ref<{ pass: boolean; details: string[] } | null>(null);
const choice = ref<number | null>(null);
const inWorkspace = computed(() => store.active.scenarioId === props.id);

watch(
  () => props.id,
  () => {
    hintsShown.value = 0;
    showFix.value = false;
    result.value = null;
    choice.value = null;
  },
);

function start(restart = false) {
  const s = scenario.value;
  if (s?.kind !== 'sim') return;
  store.startScenario(s.id, () => buildScenarioTopology(s), restart);
  result.value = null;
}
function verify() {
  const s = scenario.value as SimScenario;
  result.value = judgeScenario(s, JSON.parse(JSON.stringify(store.topology)));
  if (result.value.pass) learning.markTroubleshooting(s.id, hintsShown.value);
}
function answer(i: number) {
  const s = scenario.value;
  if (s?.kind !== 'diag') return;
  choice.value = i;
  if (i === s.answer) learning.markTroubleshooting(s.id, hintsShown.value);
}
</script>

<template>
  <div v-if="scenario" class="page">
    <div class="page-header">
      <div>
        <RouterLink to="/troubleshooting" class="small">← {{ t('nav.troubleshooting') }}</RouterLink>
        <h1>{{ scenario.title }}</h1>
        <div class="row">
          <span class="badge" :class="scenario.kind === 'sim' ? 'sim' : 'neutral'">{{ scenario.kind === 'sim' ? 'SIMULATION' : 'DIAG · SAMPLE OUTPUT' }}</span>
          <span class="badge info">{{ scenario.category }}</span>
          <span v-if="learning.state.troubleshooting[scenario.id]" class="badge ok">✔ solved</span>
        </div>
      </div>
    </div>
    <div class="grid cols-2">
      <div class="card stack">
        <h3>故障现象</h3><p>{{ scenario.symptom }}</p>
        <h3>任务</h3><p>{{ scenario.task }}</p>
        <h3>排查命令</h3>
        <table><tbody><tr v-for="c in scenario.commands" :key="c.cmd"><td class="mono">{{ c.cmd }}</td><td>{{ c.purpose }}</td></tr></tbody></table>
        <h3>{{ t('lab.hints') }}</h3>
        <ol><li v-for="h in scenario.hints.slice(0, hintsShown)" :key="h">{{ h }}</li></ol>
        <button v-if="hintsShown < scenario.hints.length" class="small" @click="hintsShown++">{{ t('lab.showHint') }} ({{ hintsShown }}/{{ scenario.hints.length }})</button>
      </div>
      <div class="card stack">
        <template v-if="scenario.kind === 'sim'">
          <h3>故障工作区</h3>
          <p class="small muted">故障已注入到一份独立的多云模拟拓扑中，不影响控制台拓扑。在控制台资源页或拓扑页修改配置后回到此处验证。</p>
          <div class="row">
            <button v-if="!inWorkspace" class="primary" data-testid="scenario-start" @click="start()">{{ t('lab.start') }}</button>
            <template v-else>
              <RouterLink to="/topology" class="btn">{{ t('nav.topology') }}</RouterLink>
              <RouterLink to="/packet" class="btn">{{ t('nav.packet') }}</RouterLink>
              <button class="primary" data-testid="scenario-verify" @click="verify">{{ t('lab.verify') }}</button>
              <button class="small" @click="start(true)">{{ t('lab.restart') }}</button>
            </template>
          </div>
          <div v-if="result" class="callout" :class="result.pass ? 'ok' : 'err'" data-testid="scenario-result">
            <strong>{{ result.pass ? t('lab.passed') : '未通过' }}</strong>
            <ul class="mono small"><li v-for="d in result.details" :key="d">{{ d }}</li></ul>
          </div>
          <ValidationPanel v-if="inWorkspace" />
        </template>
        <template v-else>
          <h3>示例输出 <span class="badge warn">SAMPLE — 非实时数据</span></h3>
          <CodeBlock :code="scenario.sampleOutput" lang="text" />
          <h3>根因是？</h3>
          <div class="stack">
            <button v-for="(o, i) in scenario.options" :key="o" :class="{ primary: choice === i && i === scenario.answer, danger: choice === i && i !== scenario.answer }" style="text-align: left" @click="answer(i)">{{ o }}</button>
          </div>
          <p v-if="choice !== null" :class="choice === scenario.answer ? 'ok-text' : 'error-text'">{{ choice === scenario.answer ? '✔ 正确' : '✘ 再想想' }}</p>
        </template>
        <button class="small" @click="showFix = !showFix">{{ t('lab.showSolution') }}</button>
        <div v-if="showFix" class="callout info small">
          <p><strong>原因：</strong>{{ scenario.cause }}</p>
          <p><strong>修复：</strong>{{ scenario.fix }}</p>
          <p><strong>总结：</strong>{{ scenario.summary }}</p>
        </div>
      </div>
    </div>
  </div>
  <div v-else class="page"><p>Unknown scenario.</p></div>
</template>
