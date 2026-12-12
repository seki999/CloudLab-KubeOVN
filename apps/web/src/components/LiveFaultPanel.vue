<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { liveApi } from '@/lib/liveApi';
import type { FaultInfo, LocalText, PlanRequest } from '@/lib/liveApi';
import { useLiveStore } from '@/stores/live';
import { useSettingsStore } from '@/stores/settings';

/**
 * Real fault scenarios. The panel only asks for a plan; the page shows it with its diff and
 * the confirmation code, exactly like any other change.
 */
const emit = defineEmits<{ plan: [req: PlanRequest] }>();
const { t } = useI18n();
const live = useLiveStore();
const settings = useSettingsStore();
const list = ref<FaultInfo[]>([]);
const error = ref('');

const tr = (x: LocalText) => x[settings.locale as keyof LocalText] ?? x.en;

async function load() {
  if (live.status !== 'connected') return;
  try {
    list.value = await liveApi.faults();
  } catch (e) {
    error.value = (e as Error).message;
  }
}
onMounted(load);
watch(() => live.status, load);
</script>

<template>
  <div v-if="live.status === 'connected'" class="card" data-testid="live-faults">
    <h3>{{ t('live.fault.title') }} <span class="badge live">LIVE LAB</span></h3>
    <p class="muted small">{{ t('live.fault.intro') }}</p>
    <p v-if="error" class="callout err small">{{ error }}</p>
    <p v-else-if="!list.length" class="muted">{{ t('live.fault.none') }}</p>
    <table v-else>
      <tbody>
        <tr v-for="f in list" :key="f.id" :data-testid="'fault-' + f.id">
          <td class="mono small">{{ f.id }}</td>
          <td>
            <strong>{{ tr(f.title) }}</strong>
            <div class="small">{{ tr(f.symptom) }}</div>
            <div class="small muted">{{ t('live.fault.needs', { lesson: f.lesson }) }}</div>
            <details class="small">
              <summary>{{ t('live.fault.hint') }} · {{ t('live.fault.breaks') }}</summary>
              <p>{{ tr(f.hint) }}</p>
              <ul><li v-for="b in f.breaks" :key="b" class="mono">{{ b }}</li></ul>
            </details>
          </td>
          <td><button class="ghost" type="button" @click="emit('plan', { action: 'fault', faultId: f.id })">{{ t('live.fault.plan') }}</button></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
