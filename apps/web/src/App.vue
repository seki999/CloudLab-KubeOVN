<script setup lang="ts">
import { watch } from 'vue';
import { useI18n } from 'vue-i18n';
import AppSidebar from './components/AppSidebar.vue';
import AppTopbar from './components/AppTopbar.vue';
import ActiveLabBanner from './components/ActiveLabBanner.vue';
import { useSettingsStore } from './stores/settings';

const settings = useSettingsStore();
const { locale } = useI18n();
watch(
  () => settings.locale,
  (l) => {
    locale.value = l;
    document.documentElement.lang = l === 'zh' ? 'zh-CN' : l;
  },
  { immediate: true },
);
</script>

<template>
  <div class="shell" :class="{ collapsed: settings.sidebarCollapsed }">
    <AppSidebar />
    <div class="main">
      <AppTopbar />
      <ActiveLabBanner />
      <main class="content">
        <RouterView />
      </main>
    </div>
  </div>
</template>

<style scoped>
.shell {
  display: grid;
  grid-template-columns: 248px 1fr;
  height: 100%;
}
.shell.collapsed {
  grid-template-columns: 56px 1fr;
}
.main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  height: 100%;
}
.content {
  flex: 1;
  overflow: auto;
}
@media (max-width: 760px) {
  .shell,
  .shell.collapsed {
    grid-template-columns: 1fr;
  }
}
</style>
