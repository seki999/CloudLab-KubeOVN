<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { LESSONS } from '@/content/lessons';
import { useLearningStore } from '@/stores/learning';
import { useTopologyStore } from '@/stores/topology';

const { t, locale } = useI18n();
const store = useTopologyStore();
const learning = useLearningStore();
const title = (x: { zh: string; en: string; ja: string }) => x[locale.value as 'zh' | 'en' | 'ja'] ?? x.zh;
const liveLessons = LESSONS.filter((l) => l.liveLab);
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>{{ t('nav.labs') }}</h1>
        <p>浏览器实验会加载一个<strong>独立的实验工作区</strong>（不影响控制台拓扑）。在控制台各页面修改配置后点击“自动验证”，由数据包引擎判定结果。</p>
      </div>
    </div>
    <h2>{{ t('lab.browserLabs') }} <span class="badge sim">SIMULATION</span></h2>
    <div class="grid cols-3">
      <RouterLink v-for="lab in store.labs" :key="lab.id" :to="`/labs/${lab.id}`" class="card clickable" style="color: inherit; text-decoration: none" :data-testid="`lab-card-${lab.id}`">
        <div class="row">
          <span class="badge neutral">Lesson {{ lab.lesson }}</span>
          <span class="badge neutral">{{ '★'.repeat(lab.difficulty) }}</span>
          <span class="badge neutral">{{ t('common.minutes', { n: lab.minutes }) }}</span>
          <span v-if="learning.state.labs[lab.id]" class="badge ok">✔ {{ t('lab.passed') }}</span>
        </div>
        <h3 style="margin-top: 8px">{{ title(lab.title) }}</h3>
        <p class="muted small">{{ lab.scenario }}</p>
      </RouterLink>
    </div>
    <h2 style="margin-top: 24px">{{ t('lab.liveLabs') }} <span class="badge live">LIVE LAB</span></h2>
    <div class="callout warn small">
      下列课程在 <code>labs/NN-*/manifests</code> 中提供 Kube-OVN 实验清单，通过 <code>./cloudlab lab start NN</code> 在专用实验集群中执行。
      这些清单已通过静态检查，但<strong>尚未在真实集群上自动化验证</strong>（见 IMPLEMENTATION_STATUS.md）。
    </div>
    <div class="table-wrap" style="margin-top: 10px">
      <table>
        <thead><tr><th>#</th><th>Lesson</th><th>CLI</th></tr></thead>
        <tbody>
          <tr v-for="l in liveLessons" :key="l.id">
            <td>{{ l.id }}</td>
            <td><RouterLink :to="`/learn/${l.id}`">{{ l.title }}</RouterLink></td>
            <td class="mono small">./cloudlab lab start {{ String(l.id).padStart(2, '0') }} &amp;&amp; ./cloudlab lab verify {{ String(l.id).padStart(2, '0') }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
