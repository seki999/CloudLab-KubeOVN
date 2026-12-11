<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { getLab } from '@cloudlab/network-simulator';
import MarkdownView from '@/components/MarkdownView.vue';
import MiniTopology from '@/components/MiniTopology.vue';
import QuizBox from '@/components/QuizBox.vue';
import { LESSONS, getLesson, lessonTitle } from '@/content/lessons';
import { useLearningStore } from '@/stores/learning';

const props = defineProps<{ id: number }>();
const { t, locale } = useI18n();
const learning = useLearningStore();
const lesson = computed(() => getLesson(props.id));
const lab = computed(() => (lesson.value?.browserLab ? getLab(lesson.value.browserLab) : undefined));
const prev = computed(() => LESSONS.find((l) => l.id === props.id - 1));
const next = computed(() => LESSONS.find((l) => l.id === props.id + 1));
const note = ref('');
watch(
  () => props.id,
  (id) => (note.value = learning.state.notes[id] ?? ''),
  { immediate: true },
);

// study-time tracking: count visible seconds on this page
let started = Date.now();
let timer: ReturnType<typeof setInterval> | undefined;
function flush() {
  const s = Math.round((Date.now() - started) / 1000);
  started = Date.now();
  if (document.visibilityState === 'visible') learning.addStudyTime(s, props.id);
}
onMounted(() => (timer = setInterval(flush, 30000)));
onBeforeUnmount(() => {
  flush();
  if (timer) clearInterval(timer);
});
watch(() => props.id, flush);

function onScored(score: number, total: number) {
  learning.recordQuiz(props.id, Math.round((score / total) * 100));
}
const done = computed(() => !!learning.state.lessons[props.id]?.completed);
</script>

<template>
  <div v-if="lesson" class="page lesson">
    <div class="page-header">
      <div>
        <RouterLink to="/learn" class="small">← {{ t('nav.learning') }}</RouterLink>
        <h1>{{ String(lesson.id).padStart(2, '0') }}. {{ lessonTitle(lesson, locale) }}</h1>
        <p>
          {{ t('learn.stage', { n: lesson.stage }) }} · {{ t('learn.duration') }} {{ t('common.minutes', { n: lesson.minutes }) }} ·
          <span v-for="o in lesson.osi" :key="o" class="badge neutral">OSI L{{ o }}</span>
          <span v-if="lesson.liveLab" class="badge live">LIVE LAB manifests</span>
        </p>
      </div>
      <div class="row">
        <button :class="{ primary: !done }" data-testid="lesson-complete" @click="learning.setLessonCompleted(lesson.id, !done)">{{ done ? '✔ ' + t('learn.completed') : t('learn.markComplete') }}</button>
        <button @click="learning.toggleFavorite(lesson.id)">{{ learning.state.favorites.includes(lesson.id) ? '★' : '☆' }} {{ t('learn.favorite') }}</button>
      </div>
    </div>

    <div class="layout">
      <article class="stack">
        <div class="card">
          <h2>{{ t('learn.objectives') }}</h2>
          <ul><li v-for="o in lesson.objectives" :key="o">{{ o }}</li></ul>
          <h3>{{ t('learn.prerequisites') }}</h3>
          <ul><li v-for="p in lesson.prerequisites" :key="p">{{ p }}</li></ul>
        </div>
        <div v-if="lesson.diagram" class="card">
          <h2>{{ t('learn.diagram') }} <span class="badge sim">SIMULATION</span></h2>
          <MiniTopology :preset="lesson.diagram" />
          <p class="small faint">拖动 / 缩放查看。完整编辑请进入 <RouterLink to="/topology">Topology</RouterLink>。</p>
        </div>
        <div v-for="s in lesson.sections" :key="s.title" class="card">
          <h2>{{ s.title }}</h2>
          <MarkdownView :source="s.body" />
        </div>
        <div class="card">
          <h2>{{ t('learn.quiz') }}</h2>
          <QuizBox :key="lesson.id" :questions="lesson.quiz" :source="`lesson-${lesson.id}`" @scored="onScored" />
        </div>
        <div class="card">
          <h2>{{ t('learn.references') }}</h2>
          <ul><li v-for="r in lesson.references" :key="r.url"><a :href="r.url" target="_blank" rel="noopener noreferrer">{{ r.title }}</a></li></ul>
        </div>
        <div class="row">
          <RouterLink v-if="prev" :to="`/learn/${prev.id}`" class="btn">← {{ prev.title }}</RouterLink>
          <span class="spacer" />
          <RouterLink v-if="next" :to="`/learn/${next.id}`" class="btn">{{ next.title }} →</RouterLink>
        </div>
      </article>
      <aside class="side stack">
        <div v-if="lab" class="card">
          <h3>{{ t('learn.relatedLab') }}</h3>
          <p class="small">{{ lab.title.zh }}</p>
          <RouterLink :to="`/labs/${lab.id}`" class="btn primary small">{{ t('lab.start') }} →</RouterLink>
        </div>
        <div class="card">
          <h3>{{ t('learn.glossary') }}</h3>
          <table class="small">
            <tbody>
              <tr v-for="g in lesson.glossary" :key="g.en"><td>{{ g.zh }}</td><td>{{ g.en }}</td><td>{{ g.ja }}</td></tr>
            </tbody>
          </table>
        </div>
        <div class="card">
          <h3>{{ t('learn.notes') }}</h3>
          <textarea v-model="note" data-testid="lesson-note" @change="learning.setNote(lesson.id, note)" />
          <p class="small faint">IndexedDB</p>
        </div>
      </aside>
    </div>
  </div>
  <div v-else class="page"><p>Lesson not found.</p></div>
</template>

<style scoped>
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  gap: 16px;
  align-items: start;
}
.side {
  position: sticky;
  top: 12px;
}
@media (max-width: 1100px) {
  .layout {
    grid-template-columns: 1fr;
  }
  .side {
    position: static;
  }
}
</style>
