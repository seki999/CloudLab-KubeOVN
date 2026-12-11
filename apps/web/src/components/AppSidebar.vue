<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { useSettingsStore } from '@/stores/settings';
import { NAV } from './nav';

const { t } = useI18n();
const settings = useSettingsStore();
const route = useRoute();
const q = ref('');

const groups = computed(() => {
  const s = q.value.trim().toLowerCase();
  return NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => !s || t(`nav.${i.key}`).toLowerCase().includes(s) || i.key.toLowerCase().includes(s)),
  })).filter((g) => g.items.length);
});

function isActive(to: string) {
  if (to === '/') return route.path === '/';
  if (to === '/console') return route.path === '/console';
  return route.path === to || route.path.startsWith(to + '/');
}
</script>

<template>
  <aside class="sidebar" :class="{ collapsed: settings.sidebarCollapsed }" aria-label="Main navigation">
    <div class="brand">
      <RouterLink to="/" class="logo" :title="t('app.name')">☁</RouterLink>
      <div v-if="!settings.sidebarCollapsed" class="brand-text">
        <strong>CloudLab</strong><span>Kube-OVN</span>
      </div>
      <button class="ghost collapse" :title="settings.sidebarCollapsed ? 'Expand' : 'Collapse'" @click="settings.sidebarCollapsed = !settings.sidebarCollapsed">
        {{ settings.sidebarCollapsed ? '»' : '«' }}
      </button>
    </div>
    <input v-if="!settings.sidebarCollapsed" v-model="q" class="search" type="search" :placeholder="t('nav.search')" :aria-label="t('nav.search')" />
    <nav>
      <div v-for="g in groups" :key="g.key" class="group">
        <div v-if="!settings.sidebarCollapsed" class="group-title">{{ t(`nav.groups.${g.key}`) }}</div>
        <RouterLink v-for="i in g.items" :key="i.key" :to="i.to" class="item" :class="{ active: isActive(i.to) }" :title="t(`nav.${i.key}`)">
          <span class="icon">{{ i.icon }}</span>
          <span v-if="!settings.sidebarCollapsed" class="label">{{ t(`nav.${i.key}`) }}</span>
        </RouterLink>
      </div>
    </nav>
  </aside>
</template>

<style scoped>
.sidebar {
  background: var(--bg-elev);
  border-right: 1px solid var(--border);
  overflow-y: auto;
  padding: 10px 8px 24px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 4px 6px;
}
.logo {
  font-size: 22px;
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  background: var(--accent-strong);
  color: #fff;
  border-radius: 8px;
  text-decoration: none;
}
.brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.1;
}
.brand-text span {
  font-size: 11px;
  color: var(--text-dim);
}
.collapse {
  margin-left: auto;
  padding: 2px 6px;
}
.search {
  width: 100%;
}
.group {
  margin-top: 6px;
}
.group-title {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-faint);
  padding: 4px 8px;
}
.item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  border-radius: 6px;
  color: var(--text-dim);
  text-decoration: none;
}
.item:hover {
  background: var(--bg-hover);
  color: var(--text);
  text-decoration: none;
}
.item.active {
  background: var(--accent-bg);
  color: var(--accent);
}
.icon {
  width: 18px;
  text-align: center;
  flex-shrink: 0;
}
.label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.collapsed .item {
  justify-content: center;
}
@media (max-width: 760px) {
  .sidebar {
    max-height: 40vh;
  }
}
</style>
