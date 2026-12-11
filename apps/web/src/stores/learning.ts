import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { debounce, idbGet, idbSet } from '@/db/idb';

export interface WrongAnswer {
  key: string; // `${source}:${questionIndex}`
  source: string; // lesson-06 / exam
  question: string;
  chosen: number;
  correct: number;
  at: string;
  reviewed?: boolean;
}

export interface ExamRecord {
  id: string;
  at: string;
  total: number;
  correct: number;
  seconds: number;
}

export interface PlanItem {
  id: string;
  label: string;
  route?: string;
  done: boolean;
}

export interface LearningState {
  schema: 'cloudlab.learning/v1';
  lessons: Record<number, { completed: boolean; completedAt?: string; quizBest?: number }>;
  labs: Record<string, { completedAt: string }>;
  favorites: number[];
  notes: Record<number, string>;
  wrongBook: WrongAnswer[];
  studySeconds: Record<string, number>; // per day yyyy-mm-dd
  lessonSeconds: Record<number, number>;
  exams: ExamRecord[];
  plans: Record<string, PlanItem[]>; // per day
  troubleshooting: Record<string, { solvedAt: string; hintsUsed: number }>;
}

const KEY = 'learning.v1';

export function emptyLearning(): LearningState {
  return {
    schema: 'cloudlab.learning/v1',
    lessons: {},
    labs: {},
    favorites: [],
    notes: {},
    wrongBook: [],
    studySeconds: {},
    lessonSeconds: {},
    exams: [],
    plans: {},
    troubleshooting: {},
  };
}

export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Validates an imported progress file; throws with a readable message. */
export function parseLearningExport(text: string): LearningState {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Not a valid JSON file.');
  }
  const d = data as Partial<LearningState> & { learning?: LearningState };
  const s = (d.learning ?? d) as Partial<LearningState>;
  if (s.schema !== 'cloudlab.learning/v1') throw new Error('Unsupported file: expected schema "cloudlab.learning/v1".');
  return { ...emptyLearning(), ...s } as LearningState;
}

export const useLearningStore = defineStore('learning', () => {
  const state = ref<LearningState>(emptyLearning());
  const loaded = ref(false);

  async function load() {
    try {
      const saved = await idbGet<LearningState>(KEY);
      if (saved?.schema === 'cloudlab.learning/v1') state.value = { ...emptyLearning(), ...saved };
    } finally {
      loaded.value = true;
    }
  }
  const persist = debounce(() => void idbSet(KEY, state.value), 400);
  watch(state, () => loaded.value && persist(), { deep: true });

  const completedLessons = computed(() => Object.entries(state.value.lessons).filter(([, v]) => v.completed).map(([k]) => Number(k)));
  const completedLabs = computed(() => Object.keys(state.value.labs));
  const totalSeconds = computed(() => Object.values(state.value.studySeconds).reduce((a, b) => a + b, 0));

  function setLessonCompleted(n: number, completed: boolean) {
    state.value.lessons[n] = { ...(state.value.lessons[n] ?? {}), completed, completedAt: completed ? new Date().toISOString() : undefined };
  }
  function recordQuiz(n: number, score: number) {
    const cur = state.value.lessons[n] ?? { completed: false };
    state.value.lessons[n] = { ...cur, quizBest: Math.max(cur.quizBest ?? 0, score) };
  }
  function toggleFavorite(n: number) {
    const f = state.value.favorites;
    state.value.favorites = f.includes(n) ? f.filter((x) => x !== n) : [...f, n].sort((a, b) => a - b);
  }
  function setNote(n: number, text: string) {
    state.value.notes[n] = text;
  }
  function addWrong(w: Omit<WrongAnswer, 'at'>) {
    state.value.wrongBook = [{ ...w, at: new Date().toISOString() }, ...state.value.wrongBook.filter((x) => x.key !== w.key)].slice(0, 500);
  }
  function removeWrong(key: string) {
    state.value.wrongBook = state.value.wrongBook.filter((x) => x.key !== key);
  }
  function markLab(id: string) {
    if (!state.value.labs[id]) state.value.labs[id] = { completedAt: new Date().toISOString() };
  }
  function markTroubleshooting(id: string, hintsUsed: number) {
    state.value.troubleshooting[id] = { solvedAt: new Date().toISOString(), hintsUsed };
  }
  function addStudyTime(seconds: number, lesson?: number) {
    if (seconds <= 0 || seconds > 3600) return;
    const d = today();
    state.value.studySeconds[d] = (state.value.studySeconds[d] ?? 0) + seconds;
    if (lesson) state.value.lessonSeconds[lesson] = (state.value.lessonSeconds[lesson] ?? 0) + seconds;
  }
  function addExam(r: ExamRecord) {
    state.value.exams = [r, ...state.value.exams].slice(0, 100);
  }
  function planFor(day: string): PlanItem[] {
    return state.value.plans[day] ?? [];
  }
  function setPlan(day: string, items: PlanItem[]) {
    state.value.plans[day] = items;
  }
  function exportJson(): string {
    return JSON.stringify({ exportedAt: new Date().toISOString(), app: 'CloudLab-KubeOVN', ...state.value }, null, 2);
  }
  function importJson(text: string) {
    state.value = parseLearningExport(text);
  }
  function reset() {
    state.value = emptyLearning();
  }

  return {
    state,
    loaded,
    load,
    completedLessons,
    completedLabs,
    totalSeconds,
    setLessonCompleted,
    recordQuiz,
    toggleFavorite,
    setNote,
    addWrong,
    removeWrong,
    markLab,
    markTroubleshooting,
    addStudyTime,
    addExam,
    planFor,
    setPlan,
    exportJson,
    importJson,
    reset,
  };
});
