<script setup lang="ts">
import { useI18n } from 'vue-i18n';
defineProps<{ mode: 'simulation' | 'live' }>();
const { t } = useI18n();
</script>

<template>
  <span v-if="mode === 'simulation'" class="badge sim" data-testid="sim-badge" :title="t('mode.simulationHint')">● {{ t('mode.simulation') }}</span>
  <span v-else class="badge live" :title="t('mode.liveHint')">● {{ t('mode.live') }}</span>
</template>
