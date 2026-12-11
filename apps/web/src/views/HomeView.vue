<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { LESSONS } from '@/content/lessons';
import { useLearningStore } from '@/stores/learning';
import { useTopologyStore } from '@/stores/topology';

const { t } = useI18n();
const router = useRouter();
const learning = useLearningStore();
const topo = useTopologyStore();

const entries = [
  { key: 'startLearning', to: '/learn', icon: '✎', testid: 'entry-learn' },
  { key: 'createLab', to: '/labs', icon: '⚗', testid: 'entry-lab' },
  { key: 'openConsole', to: '/console', icon: '▦', testid: 'entry-console' },
];
</script>

<template>
  <div class="page">
    <section class="hero">
      <span class="badge sim">SIMULATION · GitHub Pages</span>
      <h1>{{ t('home.title') }}</h1>
      <p class="muted">{{ t('home.subtitle') }}</p>
    </section>

    <div class="grid cols-3">
      <div v-for="e in entries" :key="e.key" class="card clickable entry" :data-testid="e.testid" role="link" tabindex="0" @click="router.push(e.to)" @keydown.enter="router.push(e.to)">
        <div class="entry-icon">{{ e.icon }}</div>
        <h2>{{ t(`home.${e.key}`) }}</h2>
        <p class="muted">{{ t(`home.${e.key}Desc`) }}</p>
      </div>
    </div>

    <div class="grid cols-4" style="margin-top: 16px">
      <div class="card stat"><span class="value">{{ LESSONS.length }}</span><span class="label">{{ t('learn.lessons') }}</span></div>
      <div class="card stat"><span class="value">{{ learning.completedLessons.length }}/{{ LESSONS.length }}</span><span class="label">{{ t('learn.completed') }}</span></div>
      <div class="card stat"><span class="value">{{ topo.labs.length }}</span><span class="label">{{ t('lab.browserLabs') }}</span></div>
      <div class="card stat"><span class="value">{{ learning.completedLabs.length }}</span><span class="label">{{ t('lab.passed') }}</span></div>
    </div>

    <div class="card" style="margin-top: 16px">
      <h3>{{ t('home.modesTitle') }}</h3>
      <ul class="modes">
        <li><span class="badge ok">✔</span> {{ t('home.modeA') }}</li>
        <li><span class="badge warn">…</span> {{ t('home.modeB') }}</li>
        <li><span class="badge warn">…</span> {{ t('home.modeC') }}</li>
      </ul>
      <p class="small faint">
        AWS、OCI、Azure、GCP 为各公司的商标。本项目与这些公司无关联，仅以文字名称作对照教学；本地实现是功能对应的开源组件或教学抽象模型，不兼容其真实 API。
      </p>
    </div>
  </div>
</template>

<style scoped>
.hero {
  padding: 18px 0 22px;
  max-width: 860px;
}
.hero h1 {
  font-size: 2rem;
  margin-top: 10px;
}
.entry {
  padding: 22px;
}
.entry-icon {
  font-size: 30px;
  color: var(--accent);
}
.modes {
  list-style: none;
  padding: 0;
  margin: 0 0 10px;
  display: grid;
  gap: 6px;
}
</style>
