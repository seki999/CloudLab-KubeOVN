<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { LESSONS, STAGES, lessonTitle } from '@/content/lessons';
import { useLearningStore } from '@/stores/learning';

const { t, locale } = useI18n();
const learning = useLearningStore();
const q = ref('');
const onlyFav = ref(false);
const layer = ref(0);

const filtered = computed(() =>
  LESSONS.filter((l) => (!onlyFav.value || learning.state.favorites.includes(l.id)) && (!layer.value || l.osi.includes(layer.value)) && (!q.value || `${l.title} ${l.titleEn} ${l.titleJa}`.toLowerCase().includes(q.value.toLowerCase()))),
);
const stageTitle = (s: (typeof STAGES)[number]) => (locale.value === 'en' ? s.titleEn : locale.value === 'ja' ? s.titleJa : s.title);
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>{{ t('nav.learning') }}</h1>
        <p>{{ LESSONS.length }} 节课程 · {{ learning.completedLessons.length }} {{ t('learn.completed') }} · 每节 30–60 分钟</p>
      </div>
      <div class="row">
        <input v-model="q" type="search" :placeholder="t('common.search')" />
        <select v-model.number="layer" aria-label="OSI"><option :value="0">OSI: {{ t('common.all') }}</option><option v-for="n in 7" :key="n" :value="n">L{{ n }}</option></select>
        <label class="row small"><input v-model="onlyFav" type="checkbox" /> ★ {{ t('learn.favorite') }}</label>
        <RouterLink to="/osi" class="btn">OSI 七层 →</RouterLink>
      </div>
    </div>
    <section v-for="s in STAGES" :key="s.n" class="stage">
      <template v-if="filtered.some((l) => l.stage === s.n)">
        <h2>{{ t('learn.stage', { n: s.n }) }} · {{ stageTitle(s) }}</h2>
        <div class="grid cols-3">
          <RouterLink v-for="l in filtered.filter((x) => x.stage === s.n)" :key="l.id" :to="`/learn/${l.id}`" class="card clickable lesson" :data-testid="`lesson-${l.id}`">
            <div class="row">
              <span class="num">{{ String(l.id).padStart(2, '0') }}</span>
              <span v-for="o in l.osi" :key="o" class="badge neutral">L{{ o }}</span>
              <span class="spacer" />
              <span v-if="learning.state.favorites.includes(l.id)">★</span>
              <span v-if="learning.state.lessons[l.id]?.completed" class="badge ok">✔</span>
            </div>
            <h3>{{ lessonTitle(l, locale) }}</h3>
            <p class="small muted">{{ t('common.minutes', { n: l.minutes }) }}<span v-if="l.browserLab"> · <span class="badge sim">Browser lab</span></span><span v-if="l.liveLab"> · <span class="badge live">LIVE LAB</span></span></p>
          </RouterLink>
        </div>
      </template>
    </section>
  </div>
</template>

<style scoped>
.stage {
  margin-bottom: 18px;
}
.lesson {
  color: inherit;
  text-decoration: none;
}
.num {
  font-weight: 700;
  color: var(--accent);
}
</style>
