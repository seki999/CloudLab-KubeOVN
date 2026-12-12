<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { downloadText } from '@/lib/clipboard';
import { useLearningStore } from '@/stores/learning';
import { isLoopbackUrl, useSettingsStore } from '@/stores/settings';
import { useLiveStore } from '@/stores/live';
import { useTopologyStore } from '@/stores/topology';

const { t } = useI18n();
const settings = useSettingsStore();
const learning = useLearningStore();
const topo = useTopologyStore();
const msg = ref('');
const fileInput = ref<HTMLInputElement | null>(null);
const live = useLiveStore();
const aiOk = computed(() => isLoopbackUrl(settings.aiEndpoint) || settings.aiEndpoint.startsWith('https://'));

function exportProgress() {
  downloadText(`cloudlab-learning-${new Date().toISOString().slice(0, 10)}.json`, learning.exportJson(), 'application/json');
}
async function importProgress(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (!f) return;
  try {
    learning.importJson(await f.text());
    msg.value = t('settings.imported');
  } catch (err) {
    msg.value = (err as Error).message;
  } finally {
    (e.target as HTMLInputElement).value = '';
  }
}
function resetProgress() {
  if (confirm(t('settings.resetConfirm'))) learning.reset();
}
</script>

<template>
  <div class="page">
    <h1>{{ t('nav.settings') }}</h1>
    <div class="grid cols-2">
      <div class="card stack">
        <h3>{{ t('settings.theme') }} / {{ t('settings.language') }}</h3>
        <div class="row">
          <select v-model="settings.theme" :aria-label="t('settings.theme')"><option value="dark">{{ t('settings.dark') }}</option><option value="light">{{ t('settings.light') }}</option></select>
          <select v-model="settings.locale" :aria-label="t('settings.language')"><option value="zh">简体中文</option><option value="en">English</option><option value="ja">日本語</option></select>
        </div>
      </div>
      <div class="card stack">
        <h3>{{ t('settings.data') }}</h3>
        <div class="row">
          <button data-testid="export-progress" @click="exportProgress">{{ t('settings.exportProgress') }}</button>
          <button @click="fileInput?.click()">{{ t('settings.importProgress') }}</button>
          <input ref="fileInput" type="file" accept=".json,application/json" hidden data-testid="import-progress" @change="importProgress" />
          <button class="danger" @click="resetProgress">{{ t('settings.resetProgress') }}</button>
        </div>
        <button @click="topo.resetConsole()">{{ t('settings.resetTopology') }}</button>
        <p v-if="msg" class="small">{{ msg }}</p>
        <p class="small faint">学习进度同步 API（统一后台）为预留接口，第一版不需要任何外部登录服务。</p>
      </div>
      <div class="card stack">
        <h3>{{ t('settings.backend') }} <span class="badge live">LIVE LAB</span></h3>
        <p class="small">
          <span class="badge" :class="live.status === 'connected' ? 'ok' : 'neutral'">{{ live.status }}</span>
          <span v-if="live.health" class="mono"> {{ live.health.target }} · API {{ live.health.version }}</span>
        </p>
        <div class="row"><button @click="live.check()">{{ t('live.retry') }}</button><RouterLink to="/live">{{ t('nav.live') }} →</RouterLink></div>
        <p class="small faint">{{ t('settings.backendHint') }}</p>
      </div>
      <div class="card stack">
        <h3>{{ t('settings.ai') }} <span class="badge neutral">{{ t('common.planned') }}</span></h3>
        <label class="field">Endpoint (Ollama / OpenAI-compatible)<input v-model="settings.aiEndpoint" /></label>
        <label class="field">Model<input v-model="settings.aiModel" placeholder="e.g. qwen2.5:7b" /></label>
        <p class="small" :class="aiOk ? 'muted' : 'error-text'">{{ aiOk ? '✔' : '✘ use a loopback or https endpoint' }}</p>
        <p class="small faint">{{ t('settings.aiHint') }}</p>
      </div>
    </div>
  </div>
</template>
