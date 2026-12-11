<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { buildGlossary } from '@/content/glossary';

const { t } = useI18n();
const all = buildGlossary();
const q = ref('');
const lang = ref<'all' | 'zh' | 'en' | 'ja'>('all');
const stageLesson = ref(0);
const list = computed(() => {
  const s = q.value.trim().toLowerCase();
  return all.filter((g) => {
    if (stageLesson.value && !g.lessons.includes(stageLesson.value)) return false;
    if (!s) return true;
    const fields = lang.value === 'all' ? [g.zh, g.en, g.ja, g.desc ?? ''] : [g[lang.value]];
    return fields.some((f) => f.toLowerCase().includes(s));
  });
});
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>{{ t('nav.glossary') }}</h1>
        <p>{{ all.length }} 个术语 · 简体中文 / English / 日本語。重要术语保留英文原文。</p>
      </div>
      <div class="row">
        <input v-model="q" type="search" :placeholder="t('common.search')" data-testid="glossary-search" />
        <select v-model="lang" aria-label="language"><option value="all">{{ t('common.all') }}</option><option value="zh">中文</option><option value="en">English</option><option value="ja">日本語</option></select>
        <select v-model.number="stageLesson" aria-label="lesson"><option :value="0">Lesson: {{ t('common.all') }}</option><option v-for="n in 30" :key="n" :value="n">Lesson {{ n }}</option></select>
      </div>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>简体中文</th><th>English</th><th>日本語</th><th>说明</th><th>Lessons</th></tr></thead>
        <tbody>
          <tr v-for="g in list" :key="g.en">
            <td>{{ g.zh }}</td><td><strong>{{ g.en }}</strong></td><td>{{ g.ja }}</td><td class="small muted">{{ g.desc }}</td>
            <td class="small"><RouterLink v-for="l in g.lessons" :key="l" :to="`/learn/${l}`" style="margin-right: 4px">{{ l }}</RouterLink></td>
          </tr>
          <tr v-if="!list.length"><td colspan="5" class="muted">{{ t('common.empty') }}</td></tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
