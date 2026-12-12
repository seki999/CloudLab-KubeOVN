import { defineStore } from 'pinia';
import { ref } from 'vue';
import { liveApi, LiveUnavailableError } from '@/lib/liveApi';
import type { Health } from '@/lib/liveApi';

export type LiveStatus = 'checking' | 'connected' | 'cluster-down' | 'unavailable';

/**
 * Whether the LIVE LAB API is reachable. Kept in memory only; LIVE data is never
 * written to the SIMULATION topology store or to browser storage.
 */
export const useLiveStore = defineStore('live', () => {
  const status = ref<LiveStatus>('checking');
  const health = ref<Health | null>(null);
  const reason = ref('');

  async function check(): Promise<LiveStatus> {
    status.value = 'checking';
    try {
      const h = await liveApi.health();
      health.value = h;
      status.value = h.cluster === 'ok' ? 'connected' : 'cluster-down';
      reason.value = h.error ?? '';
    } catch (e) {
      health.value = null;
      status.value = 'unavailable';
      reason.value = e instanceof LiveUnavailableError ? e.message : String(e);
    }
    return status.value;
  }

  return { status, health, reason, check };
});
