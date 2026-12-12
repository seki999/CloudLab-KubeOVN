<script setup lang="ts">
import { onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { useLiveStore } from '@/stores/live';
import { useSettingsStore } from '@/stores/settings';
import type { Locale } from '@/stores/settings';
import ModeBadge from './ModeBadge.vue';

const { t } = useI18n();
const settings = useSettingsStore();
const live = useLiveStore();
onMounted(() => void live.check());
const locales: { v: Locale; label: string }[] = [
  { v: 'zh', label: '简体中文' },
  { v: 'en', label: 'English' },
  { v: 'ja', label: '日本語' },
];
</script>

<template>
  <header class="topbar">
    <div class="title">{{ t('app.tagline') }}</div>
    <div class="spacer" />
    <ModeBadge mode="simulation" />
    <RouterLink v-if="live.status === 'connected'" to="/live" class="badge live" data-testid="live-status" :title="t('mode.liveHint')">● {{ t('mode.live') }}</RouterLink>
    <RouterLink v-else to="/live" class="badge neutral" data-testid="live-status" :title="live.reason || t('mode.liveHint')">○ {{ t('mode.live') }}: {{ t('mode.liveOff') }}</RouterLink>
    <select v-model="settings.locale" :aria-label="t('settings.language')">
      <option v-for="l in locales" :key="l.v" :value="l.v">{{ l.label }}</option>
    </select>
    <button class="ghost" :title="t('settings.theme')" @click="settings.theme = settings.theme === 'dark' ? 'light' : 'dark'">
      {{ settings.theme === 'dark' ? '☾' : '☀' }}
    </button>
  </header>
</template>

<style scoped>
.topbar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 20px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-elev);
  min-height: 50px;
  flex-wrap: wrap;
}
.title {
  font-weight: 600;
  color: var(--text-dim);
}
</style>
