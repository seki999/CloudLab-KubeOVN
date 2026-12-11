<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useTopologyStore } from '@/stores/topology';

const { t } = useI18n();
const store = useTopologyStore();
const downGateways = computed(() => store.topology.gateways.filter((g) => g.state === 'down'));
</script>

<template>
  <div class="card">
    <h3>{{ t('overview.alerts') }}</h3>
    <p v-if="!store.issues.length && !downGateways.length" class="muted">✔ {{ t('overview.noAlerts') }}</p>
    <ul class="alerts">
      <li v-for="g in downGateways" :key="g.id"><span class="badge err">DOWN</span> {{ g.type.toUpperCase() }} {{ g.name }}</li>
      <li v-for="(i, n) in store.issues" :key="n">
        <span class="badge" :class="i.severity === 'error' ? 'err' : 'warn'">{{ i.code }}</span> {{ i.message }}
      </li>
    </ul>
  </div>
</template>

<style scoped>
.alerts {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  gap: 6px;
}
</style>
