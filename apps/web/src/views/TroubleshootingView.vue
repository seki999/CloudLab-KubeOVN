<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { SCENARIOS } from '@/content/troubleshooting';
import { useLearningStore } from '@/stores/learning';

const { t } = useI18n();
const learning = useLearningStore();
const cat = ref('');
const cats = [...new Set(SCENARIOS.map((s) => s.category))];
const list = computed(() => SCENARIOS.filter((s) => !cat.value || s.category === cat.value));
const solved = computed(() => SCENARIOS.filter((s) => learning.state.troubleshooting[s.id]).length);
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>{{ t('nav.troubleshooting') }}</h1>
        <p>{{ SCENARIOS.length }} 个故障场景 · 已解决 {{ solved }}。<span class="badge sim">SIMULATION</span> 场景在浏览器拓扑中注入故障并由数据包引擎判定；<span class="badge neutral">DIAG</span> 场景提供<strong>示例输出（非实时数据）</strong>进行根因分析，真实故障注入计划于 LIVE LAB（Phase 3/5）。</p>
      </div>
      <select v-model="cat" aria-label="category"><option value="">{{ t('common.all') }}</option><option v-for="c in cats" :key="c">{{ c }}</option></select>
    </div>
    <div class="grid cols-3">
      <RouterLink v-for="s in list" :key="s.id" :to="`/troubleshooting/${s.id}`" class="card link-card" :data-testid="`ts-${s.id}`">
        <div class="row">
          <span class="faint small">#{{ SCENARIOS.indexOf(s) + 1 }}</span>
          <span class="badge" :class="s.kind === 'sim' ? 'sim' : 'neutral'">{{ s.kind === 'sim' ? 'SIMULATION' : 'DIAG' }}</span>
          <span class="badge info">{{ s.category }}</span>
          <span v-if="learning.state.troubleshooting[s.id]" class="badge ok">✔</span>
        </div>
        <h3>{{ s.title }}</h3>
        <p class="small muted">{{ s.symptom }}</p>
      </RouterLink>
    </div>
  </div>
</template>
