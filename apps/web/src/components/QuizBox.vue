<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { QuizQuestion } from '@/content/lessons';
import { useLearningStore } from '@/stores/learning';

const props = defineProps<{ questions: QuizQuestion[]; source: string }>();
const emit = defineEmits<{ scored: [score: number, total: number] }>();
const { t } = useI18n();
const learning = useLearningStore();
const answers = ref<(number | null)[]>(props.questions.map(() => null));
const submitted = ref(false);
const score = computed(() => props.questions.reduce((s, q, i) => s + (answers.value[i] === q.answer ? 1 : 0), 0));

function submit() {
  submitted.value = true;
  props.questions.forEach((q, i) => {
    const key = `${props.source}:${i}`;
    if (answers.value[i] !== q.answer) learning.addWrong({ key, source: props.source, question: q.q, chosen: answers.value[i] ?? -1, correct: q.answer });
    else learning.removeWrong(key);
  });
  emit('scored', score.value, props.questions.length);
}
function retry() {
  answers.value = props.questions.map(() => null);
  submitted.value = false;
}
</script>

<template>
  <div class="stack quiz" data-testid="quiz">
    <div v-for="(q, i) in questions" :key="i" class="q">
      <p><strong>{{ i + 1 }}. {{ q.q }}</strong></p>
      <label v-for="(o, j) in q.options" :key="j" class="opt" :class="{ right: submitted && j === q.answer, wrong: submitted && answers[i] === j && j !== q.answer }">
        <input v-model="answers[i]" type="radio" :name="`${source}-${i}`" :value="j" :disabled="submitted" /> {{ o }}
      </label>
      <p v-if="submitted" class="small muted">💡 {{ q.explain }}</p>
    </div>
    <div class="row">
      <button v-if="!submitted" class="primary" data-testid="quiz-submit" :disabled="answers.some((a) => a === null)" @click="submit">{{ t('learn.submit') }}</button>
      <template v-else>
        <span class="badge" :class="score === questions.length ? 'ok' : 'warn'" data-testid="quiz-score">{{ t('learn.score', { score, total: questions.length }) }}</span>
        <button class="small" @click="retry">{{ t('lab.restart') }}</button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.opt {
  display: flex;
  gap: 8px;
  padding: 4px 8px;
  border-radius: 6px;
  cursor: pointer;
}
.opt.right {
  background: var(--ok-bg);
}
.opt.wrong {
  background: var(--err-bg);
}
</style>
