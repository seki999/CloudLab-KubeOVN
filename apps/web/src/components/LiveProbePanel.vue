<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { liveApi, LiveApiError } from '@/lib/liveApi';
import type { LiveState, ProbeResult, ProbeType } from '@/lib/liveApi';
import { useLiveStore } from '@/stores/live';

/**
 * Real diagnostics through the LIVE LAB API. Nothing here is simulated: without a
 * backend the panel says so and shows no results.
 */
const props = defineProps<{ state?: LiveState | null }>();
const { t } = useI18n();
const live = useLiveStore();

const own = ref<LiveState | null>(null);
const st = computed(() => props.state ?? own.value);
const pods = computed(() =>
  (st.value?.labNamespaces ?? []).flatMap((ns) => ns.pods).filter((p) => p.phase === 'Running' && p.ip && !p.name.startsWith('cl-probe-')),
);
const source = ref('');
const type = ref<ProbeType>('ping');
const target = ref('');
const port = ref<number | undefined>(80);
const busy = ref(false);
const error = ref('');
const result = ref<ProbeResult | null>(null);
const history = ref<ProbeResult[]>([]);

async function load() {
  if (live.status !== 'connected') return;
  try {
    if (!props.state) own.value = await liveApi.state();
    history.value = await liveApi.probes();
  } catch (e) {
    error.value = (e as Error).message;
  }
}
onMounted(async () => {
  if (live.status === 'checking') await live.check();
  await load();
});
watch(() => live.status, load);
watch(pods, (list) => {
  if (!list.some((p) => `${p.namespace}/${p.name}` === source.value)) source.value = list[0] ? `${list[0].namespace}/${list[0].name}` : '';
});

async function run() {
  const [namespace, pod] = source.value.split('/');
  if (!namespace || !pod) return;
  busy.value = true;
  error.value = '';
  result.value = null;
  try {
    result.value = await liveApi.probe({ namespace, pod, type: type.value, target: target.value.trim(), port: type.value === 'tcp' ? Number(port.value) : undefined });
    history.value = await liveApi.probes();
  } catch (e) {
    error.value = e instanceof LiveApiError ? `${e.status}: ${e.message}` : (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="card" data-testid="live-probe">
    <h3>{{ t('live.probe.title') }} <span class="badge live">LIVE LAB</span></h3>
    <p class="muted small">{{ t('live.probe.intro') }}</p>
    <p v-if="live.status !== 'connected'" class="muted" data-testid="live-probe-offline">{{ t('live.probe.offline') }}</p>
    <template v-else>
      <p v-if="!pods.length" class="muted">{{ t('live.probe.noPods') }}</p>
      <form v-else class="row wrap" style="gap: 8px; align-items: end" @submit.prevent="run">
        <label class="field">
          <span class="small">{{ t('live.probe.source') }}</span>
          <select v-model="source" data-testid="probe-source">
            <option v-for="p in pods" :key="p.namespace + p.name" :value="`${p.namespace}/${p.name}`">{{ p.namespace }}/{{ p.name }} ({{ p.ip }})</option>
          </select>
        </label>
        <label class="field">
          <span class="small">{{ t('live.probe.type') }}</span>
          <select v-model="type" data-testid="probe-type">
            <option value="ping">ping</option>
            <option value="tcp">TCP</option>
            <option value="traceroute">traceroute</option>
          </select>
        </label>
        <label class="field">
          <span class="small">{{ t('live.probe.target') }}</span>
          <input v-model="target" list="probe-targets" class="mono" placeholder="10.10.2.2" required data-testid="probe-target" />
          <datalist id="probe-targets">
            <option v-for="p in pods" :key="'t' + p.namespace + p.name" :value="p.ip">{{ p.namespace }}/{{ p.name }}</option>
          </datalist>
        </label>
        <label v-if="type === 'tcp'" class="field">
          <span class="small">{{ t('live.probe.port') }}</span>
          <input v-model.number="port" type="number" min="1" max="65535" style="width: 90px" required />
        </label>
        <button class="primary" type="submit" :disabled="busy || !target" data-testid="probe-run">{{ t('live.probe.run') }}</button>
      </form>
      <p v-if="busy" class="muted small">{{ t('live.probe.running') }}</p>
      <p v-if="error" class="callout err small">{{ error }}</p>
      <div v-if="result" data-testid="probe-result" style="margin-top: 10px">
        <p>
          <span class="badge" :class="result.ok ? 'ok' : 'err'">{{ result.ok ? t('live.probe.reachable') : t('live.probe.unreachable') }}</span>
          <code class="small">{{ result.command }}</code>
          <span class="small muted"> · exit {{ result.exitCode }}</span>
        </p>
        <p class="small muted">
          {{ result.source }} ({{ result.sourceIP }}) · {{ t('live.probe.probeIp') }} {{ result.probeIP || '—' }} · {{ t('live.probe.placement') }}
          {{ result.subnet || '—' }} / {{ result.securityGroups || '—' }}
        </p>
        <p v-if="result.note" class="callout warn small">{{ result.note }}</p>
        <pre class="mono small">{{ result.output }}</pre>
      </div>
      <details v-if="history.length" style="margin-top: 8px">
        <summary class="small">{{ t('live.probe.history') }} ({{ history.length }})</summary>
        <table>
          <tbody>
            <tr v-for="h in history" :key="h.id">
              <td class="small">{{ new Date(h.finishedAt).toLocaleTimeString() }}</td>
              <td><span class="badge" :class="h.ok ? 'ok' : 'err'">{{ h.ok ? 'OK' : 'FAIL' }}</span></td>
              <td class="mono small">{{ h.source }} → {{ h.target }}{{ h.port ? ':' + h.port : '' }}</td>
              <td class="mono small">{{ h.type }}</td>
            </tr>
          </tbody>
        </table>
      </details>
    </template>
  </div>
</template>
