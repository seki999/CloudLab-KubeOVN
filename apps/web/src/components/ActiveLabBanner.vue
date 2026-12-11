<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { useTopologyStore } from '@/stores/topology';

const { t, locale } = useI18n();
const store = useTopologyStore();
const route = useRoute();
const lab = computed(() => store.activeLab);
const title = computed(() => (lab.value ? lab.value.title[locale.value as 'zh' | 'en' | 'ja'] ?? lab.value.title.zh : ''));
const scenario = computed(() => store.active.scenarioId);
</script>

<template>
  <div v-if="store.active.kind === 'lab'" class="banner" role="status">
    <span class="badge sim">SIMULATION</span>
    <strong>{{ t('lab.active') }}:</strong>
    <span>{{ scenario ? store.topology.name : title }}</span>
    <span class="spacer" />
    <RouterLink v-if="lab && route.name !== 'lab'" :to="`/labs/${lab.id}`" class="btn small primary">{{ t('lab.verify') }}</RouterLink>
    <RouterLink v-if="scenario && route.name !== 'scenario'" :to="`/troubleshooting/${scenario}`" class="btn small primary">{{ t('lab.verify') }}</RouterLink>
    <button class="small" @click="store.exitLab()">{{ t('lab.exit') }}</button>
  </div>
</template>

<style scoped>
.banner {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 20px;
  background: var(--sim-bg);
  border-bottom: 1px solid var(--sim);
  flex-wrap: wrap;
}
</style>
