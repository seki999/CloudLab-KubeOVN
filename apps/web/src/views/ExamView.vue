<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import QuizBox from '@/components/QuizBox.vue';
import { LESSONS } from '@/content/lessons';
import type { QuizQuestion } from '@/content/lessons';
import { useLearningStore } from '@/stores/learning';

const { t } = useI18n();
const learning = useLearningStore();
const count = ref(10);
const stage = ref(0);
const questions = ref<QuizQuestion[] | null>(null);
const startedAt = ref(0);
const examKey = ref(0);

const pool = computed(() => LESSONS.filter((l) => !stage.value || l.stage === stage.value).flatMap((l) => l.quiz));

function start() {
  const shuffled = [...pool.value].sort(() => Math.random() - 0.5);
  questions.value = shuffled.slice(0, Math.min(count.value, shuffled.length));
  startedAt.value = Date.now();
  examKey.value++;
}
function onScored(score: number, total: number) {
  learning.addExam({ id: `exam-${Date.now()}`, at: new Date().toISOString(), total, correct: score, seconds: Math.round((Date.now() - startedAt.value) / 1000) });
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>{{ t('nav.exam') }}</h1>
        <p>从 {{ pool.length }} 道课程题目中随机组卷。错题会自动进入<RouterLink to="/progress">错题本</RouterLink>。</p>
      </div>
    </div>
    <div class="card row">
      <label class="field">题量<select v-model.number="count"><option :value="5">5</option><option :value="10">10</option><option :value="20">20</option><option :value="40">40</option></select></label>
      <label class="field">阶段<select v-model.number="stage"><option :value="0">{{ t('common.all') }}</option><option v-for="n in 6" :key="n" :value="n">Stage {{ n }}</option></select></label>
      <button class="primary" data-testid="exam-start" :disabled="!pool.length" @click="start">开始考试</button>
    </div>
    <div v-if="questions" class="card" style="margin-top: 12px">
      <QuizBox :key="examKey" :questions="questions" source="exam" @scored="onScored" />
    </div>
    <div class="card" style="margin-top: 12px">
      <h3>考试记录</h3>
      <table>
        <thead><tr><th>Time</th><th>Score</th><th>Duration</th></tr></thead>
        <tbody>
          <tr v-for="e in learning.state.exams" :key="e.id"><td>{{ new Date(e.at).toLocaleString() }}</td><td>{{ e.correct }}/{{ e.total }}</td><td>{{ e.seconds }}s</td></tr>
          <tr v-if="!learning.state.exams.length"><td colspan="3" class="muted">{{ t('common.empty') }}</td></tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
