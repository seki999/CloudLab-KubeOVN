<script setup lang="ts">
import { computed, reactive } from 'vue';
import { useI18n } from 'vue-i18n';
import { LESSONS } from '@/content/lessons';
import { today, useLearningStore } from '@/stores/learning';
import type { PlanItem } from '@/stores/learning';
import { useTopologyStore } from '@/stores/topology';

const { t } = useI18n();
const learning = useLearningStore();
const topo = useTopologyStore();
const day = today();

const last14 = computed(() => {
  const out: { d: string; min: number }[] = [];
  for (let i = 13; i >= 0; i--) {
    const dt = new Date(Date.now() - i * 86400000);
    const d = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    out.push({ d, min: Math.round((learning.state.studySeconds[d] ?? 0) / 60) });
  }
  return out;
});
const maxMin = computed(() => Math.max(10, ...last14.value.map((x) => x.min)));

// mastery: per stage, average of quiz best scores (only lessons with a quiz attempt count)
const mastery = computed(() =>
  [1, 2, 3, 4, 5, 6].map((s) => {
    const ls = LESSONS.filter((l) => l.stage === s);
    const scores = ls.map((l) => learning.state.lessons[l.id]?.quizBest).filter((x): x is number => x !== undefined);
    return { s, attempted: scores.length, total: ls.length, avg: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null };
  }),
);

const plan = computed(() => learning.planFor(day));
const form = reactive({ label: '' });
function suggest() {
  const nextLesson = LESSONS.find((l) => !learning.state.lessons[l.id]?.completed);
  const nextLab = topo.labs.find((l) => !learning.state.labs[l.id]);
  const items: PlanItem[] = [];
  if (nextLesson) items.push({ id: `l${nextLesson.id}`, label: `Lesson ${nextLesson.id}: ${nextLesson.title}`, route: `/learn/${nextLesson.id}`, done: false });
  if (nextLab) items.push({ id: `lab-${nextLab.id}`, label: `Lab: ${nextLab.title.zh}`, route: `/labs/${nextLab.id}`, done: false });
  if (learning.state.wrongBook.length) items.push({ id: 'wrong', label: `复习错题 (${learning.state.wrongBook.length})`, route: '/progress', done: false });
  learning.setPlan(day, [...plan.value, ...items.filter((i) => !plan.value.some((p) => p.id === i.id))]);
}
function addItem() {
  if (!form.label.trim()) return;
  learning.setPlan(day, [...plan.value, { id: `c${Date.now()}`, label: form.label.trim(), done: false }]);
  form.label = '';
}
function toggle(id: string) {
  learning.setPlan(day, plan.value.map((p) => (p.id === id ? { ...p, done: !p.done } : p)));
}
function remove(id: string) {
  learning.setPlan(day, plan.value.filter((p) => p.id !== id));
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>{{ t('nav.progress') }}</h1>
        <p>所有学习记录保存在本浏览器的 IndexedDB 中，可在 <RouterLink to="/settings">Settings</RouterLink> 中导入 / 导出 JSON。</p>
      </div>
    </div>
    <div class="grid cols-4">
      <div class="card stat"><span class="value">{{ learning.completedLessons.length }}/{{ LESSONS.length }}</span><span class="label">课程完成</span></div>
      <div class="card stat"><span class="value">{{ learning.completedLabs.length }}/{{ topo.labs.length }}</span><span class="label">浏览器实验通过</span></div>
      <div class="card stat"><span class="value">{{ Object.keys(learning.state.troubleshooting).length }}</span><span class="label">故障排查完成</span></div>
      <div class="card stat"><span class="value">{{ Math.round(learning.totalSeconds / 60) }}</span><span class="label">累计学习分钟</span></div>
    </div>
    <div class="grid cols-2" style="margin-top: 14px">
      <div class="card">
        <h3>每日学习计划 · {{ day }}</h3>
        <ul class="plan">
          <li v-for="p in plan" :key="p.id" class="row">
            <input type="checkbox" :checked="p.done" @change="toggle(p.id)" />
            <RouterLink v-if="p.route" :to="p.route" :class="{ done: p.done }">{{ p.label }}</RouterLink>
            <span v-else :class="{ done: p.done }">{{ p.label }}</span>
            <span class="spacer" /><button class="ghost small" @click="remove(p.id)">✕</button>
          </li>
        </ul>
        <div class="row"><input v-model="form.label" placeholder="自定义任务" @keydown.enter="addItem" /><button class="small" @click="addItem">{{ t('common.add') }}</button><button class="small primary" @click="suggest">按进度推荐</button></div>
      </div>
      <div class="card">
        <h3>最近 14 天学习时间（分钟，课程页面停留时间）</h3>
        <div class="bars">
          <div v-for="x in last14" :key="x.d" class="bar" :title="`${x.d}: ${x.min} min`">
            <div class="fill" :style="{ height: `${(x.min / maxMin) * 100}%` }" />
            <span class="tiny">{{ x.d.slice(8) }}</span>
          </div>
        </div>
      </div>
      <div class="card">
        <h3>知识掌握度（按阶段测验最高分平均）</h3>
        <table>
          <thead><tr><th>Stage</th><th>已测验</th><th>平均分</th></tr></thead>
          <tbody>
            <tr v-for="m in mastery" :key="m.s"><td>{{ m.s }}</td><td>{{ m.attempted }}/{{ m.total }}</td><td>{{ m.avg === null ? '—' : `${m.avg}%` }}</td></tr>
          </tbody>
        </table>
      </div>
      <div class="card">
        <h3>错题本 ({{ learning.state.wrongBook.length }})</h3>
        <p v-if="!learning.state.wrongBook.length" class="muted">{{ t('common.empty') }}</p>
        <div v-for="w in learning.state.wrongBook.slice(0, 30)" :key="w.key" class="wrong">
          <div class="small"><span class="badge neutral">{{ w.source }}</span> {{ w.question }}</div>
          <button class="ghost small" @click="learning.removeWrong(w.key)">已掌握 ✓</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.plan {
  list-style: none;
  padding: 0;
  display: grid;
  gap: 4px;
}
.done {
  text-decoration: line-through;
  color: var(--text-faint);
}
.bars {
  display: flex;
  gap: 4px;
  align-items: flex-end;
  height: 140px;
}
.bar {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  height: 100%;
}
.fill {
  width: 100%;
  background: var(--accent);
  border-radius: 3px 3px 0 0;
  min-height: 1px;
}
.tiny {
  font-size: 10px;
  color: var(--text-faint);
}
.wrong {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 0;
  border-bottom: 1px solid var(--border);
}
</style>
