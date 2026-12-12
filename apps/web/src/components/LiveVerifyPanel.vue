<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { liveApi, LiveApiError } from '@/lib/liveApi';
import type { LabManifest, VerifyReport } from '@/lib/liveApi';
import { useLiveStore } from '@/stores/live';

/** Runs a lesson's API checks on the real cluster. Shown only with a connected backend. */
const { t } = useI18n();
const live = useLiveStore();
const labs = ref<LabManifest[]>([]);
const checkable = computed(() => labs.value.filter((l) => l.verify));
const lesson = ref('');
const busy = ref(false);
const error = ref('');
const report = ref<VerifyReport | null>(null);

async function load() {
  if (live.status !== 'connected') return;
  try {
    labs.value = await liveApi.labs();
    if (!lesson.value && checkable.value[0]) lesson.value = checkable.value[0].id;
  } catch (e) {
    error.value = (e as Error).message;
  }
}
onMounted(load);
watch(() => live.status, load);

async function run() {
  busy.value = true;
  error.value = '';
  report.value = null;
  try {
    report.value = await liveApi.verifyLab(lesson.value);
  } catch (e) {
    error.value = e instanceof LiveApiError ? `${e.status}: ${e.message}` : (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div v-if="live.status === 'connected'" class="card" data-testid="live-verify">
    <h3>{{ t('live.verify.title') }} <span class="badge live">LIVE LAB</span></h3>
    <p class="muted small">{{ t('live.verify.intro') }}</p>
    <p v-if="!checkable.length" class="muted">{{ t('live.verify.none') }}</p>
    <form v-else class="row wrap" style="gap: 8px; align-items: end" @submit.prevent="run">
      <label class="field">
        <span class="small">{{ t('live.verify.lesson') }}</span>
        <select v-model="lesson" data-testid="verify-lesson">
          <option v-for="l in checkable" :key="l.id" :value="l.id">{{ l.slug }} ({{ l.verify }})</option>
        </select>
      </label>
      <button class="primary" type="submit" :disabled="busy || !lesson" data-testid="verify-run">{{ t('live.verify.run') }}</button>
    </form>
    <p v-if="busy" class="muted small">{{ t('live.verify.running') }}</p>
    <p v-if="error" class="callout err small">{{ error }}</p>
    <div v-if="report" data-testid="verify-report" style="margin-top: 10px">
      <p>
        <span class="badge" :class="report.passed ? 'ok' : 'err'">{{ report.passed ? t('live.verify.pass') : t('live.verify.fail') }}</span>
        <span class="small"> {{ report.lab }} · {{ report.coverage === 'full' ? t('live.verify.full') : t('live.verify.partial') }}</span>
      </p>
      <ul v-if="report.notCovered?.length" class="small">
        <li v-for="n in report.notCovered" :key="n">{{ n }}</li>
      </ul>
      <table>
        <tbody>
          <tr v-for="(c, i) in report.checks" :key="i">
            <td>{{ c.ok ? '✔' : '✘' }}</td>
            <td class="small">{{ c.name }}</td>
            <td class="mono small">{{ c.kind }}</td>
            <td class="small">{{ c.detail }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
