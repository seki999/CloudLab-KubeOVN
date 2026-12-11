<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useSettingsStore } from '@/stores/settings';
import type { Locale } from '@/stores/settings';
import ModeBadge from './ModeBadge.vue';

const { t } = useI18n();
const settings = useSettingsStore();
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
    <span class="badge neutral" :title="t('mode.liveHint')">{{ t('mode.live') }}: {{ t('common.notImplemented') }}</span>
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
