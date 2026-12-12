<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { generateKubeOvnManifests } from '@cloudlab/terraform-generator';
import { LiveApiError, liveApi, refString } from '@/lib/liveApi';
import type { AuditEntry, Execution, LabManifest, LiveState, Plan, PlanRequest } from '@/lib/liveApi';
import LiveProbePanel from '@/components/LiveProbePanel.vue';
import LiveVerifyPanel from '@/components/LiveVerifyPanel.vue';
import LiveFaultPanel from '@/components/LiveFaultPanel.vue';
import { useLiveStore } from '@/stores/live';
import { useTopologyStore } from '@/stores/topology';

const { t } = useI18n();
const route = useRoute();
const live = useLiveStore();
const topo = useTopologyStore();

const state = ref<LiveState | null>(null);
const lessons = ref<LabManifest[]>([]);
const executions = ref<Execution[]>([]);
const audit = ref<AuditEntry[]>([]);
const loading = ref(false);
const loadError = ref('');

type Source = 'lesson' | 'studio' | 'yaml';
const source = ref<Source>(route.query.source === 'studio' ? 'studio' : 'lesson');
const lessonId = ref('');
const labLabel = ref('');
const yaml = ref('');
const destroyLab = ref('');

const plan = ref<Plan | null>(null);
const planError = ref('');
const planDetails = ref<string[]>([]);
const busy = ref(false);
const confirm = ref('');
const result = ref<Execution | null>(null);
const execError = ref('');
const expanded = ref<Record<number, boolean>>({});

const studioLab = computed(() => (topo.active.id === 'console' ? 'console' : topo.active.id.replace(/[^a-z0-9-]/g, '-')).slice(0, 63));
const selectedLesson = computed(() => lessons.value.find((l) => l.id === lessonId.value));
const canExecute = computed(() => !!plan.value && plan.value.executable && plan.value.status === 'pending' && confirm.value.trim() === plan.value.confirmCode && !busy.value);

async function refresh() {
  loading.value = true;
  loadError.value = '';
  try {
    const [s, l, x, a] = await Promise.all([liveApi.state(), liveApi.labs(), liveApi.executions(), liveApi.audit(30)]);
    state.value = s;
    lessons.value = l;
    executions.value = x;
    audit.value = a;
    if (!lessonId.value && l.length) lessonId.value = l[0].id;
    if (!destroyLab.value && s.labs.length) destroyLab.value = s.labs[0];
  } catch (e) {
    loadError.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
}

async function planFault(req: PlanRequest) {
  await makePlan(req);
  document.querySelector('[data-testid=live-plan-result], [data-testid=live-plan]')?.scrollIntoView({ behavior: 'smooth' });
}

async function makePlan(req: PlanRequest) {
  busy.value = true;
  plan.value = null;
  result.value = null;
  planError.value = '';
  planDetails.value = [];
  execError.value = '';
  confirm.value = '';
  expanded.value = {};
  try {
    plan.value = await liveApi.plan(req);
  } catch (e) {
    planError.value = (e as Error).message;
    if (e instanceof LiveApiError) planDetails.value = e.details;
  } finally {
    busy.value = false;
  }
}

function planApply() {
  if (source.value === 'lesson') return makePlan({ action: 'apply', labId: lessonId.value, ...(labLabel.value ? { lab: labLabel.value } : {}) });
  if (source.value === 'studio') {
    const lab = labLabel.value || studioLab.value;
    return makePlan({ action: 'apply', manifest: generateKubeOvnManifests(topo.topology, { lab }), lab });
  }
  return makePlan({ action: 'apply', manifest: yaml.value, lab: labLabel.value });
}

async function execute() {
  if (!plan.value) return;
  busy.value = true;
  execError.value = '';
  try {
    result.value = await liveApi.execute(plan.value.id, confirm.value.trim());
    plan.value = { ...plan.value, status: result.value.status === 'succeeded' ? 'executed' : 'failed' };
  } catch (e) {
    execError.value = (e as Error).message;
  } finally {
    busy.value = false;
    await refresh();
  }
}

async function retry() {
  if ((await live.check()) === 'connected') await refresh();
}

const opClass = (op: string, err?: string) => (err ? 'err' : op === 'create' ? 'ok' : op === 'delete' ? 'err' : op === 'update' ? 'warn' : 'neutral');
const fmt = (s?: string) => (s ? new Date(s).toLocaleString() : '');

onMounted(async () => {
  if ((await live.check()) === 'connected') await refresh();
});
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>{{ t('live.title') }} <span class="badge live" data-testid="live-badge">● LIVE LAB</span></h1>
        <p>{{ t('live.intro') }}</p>
      </div>
      <div class="row">
        <button :disabled="loading || live.status !== 'connected'" @click="refresh">{{ t('live.refresh') }}</button>
      </div>
    </div>

    <div v-if="live.status === 'checking'" class="card">{{ t('live.checking') }}</div>
    <div v-else-if="live.status !== 'connected'" class="card stack" data-testid="live-offline">
      <h3>{{ live.status === 'cluster-down' ? t('live.clusterDown') : t('live.offline') }}</h3>
      <p>{{ t('live.offlineHint') }}</p>
      <p class="small faint mono">{{ live.reason }}</p>
      <p class="small">{{ t('live.noFakeData') }}</p>
      <div class="row"><button @click="retry">{{ t('live.retry') }}</button></div>
    </div>

    <template v-else>
      <p v-if="loadError" class="error-text">{{ loadError }}</p>
      <div v-if="state" class="stack">
        <p class="small muted">
          {{ t('live.generatedAt') }}: {{ fmt(state.generatedAt) }} · Kubernetes {{ state.kubernetesVersion || 'N/A' }} · Kube-OVN {{ state.kubeOvnVersion || 'N/A' }} ·
          {{ live.health?.target }} · API {{ live.health?.version }}
        </p>
        <p v-for="w in state.warnings ?? []" :key="w" class="small error-text">⚠ {{ w }}</p>

        <div class="grid cols-2">
          <div class="card stack">
            <h3>{{ t('live.nodes') }}</h3>
            <table>
              <thead><tr><th>Name</th><th>Ready</th><th>kubelet</th><th>IP</th></tr></thead>
              <tbody><tr v-for="n in state.nodes" :key="n.name"><td class="mono">{{ n.name }}</td><td>{{ n.ready ? '✔' : '✘' }}</td><td>{{ n.kubeletVersion }}</td><td class="mono">{{ n.internalIP }}</td></tr></tbody>
            </table>
          </div>
          <div class="card stack">
            <h3>{{ t('live.vpcs') }}</h3>
            <table>
              <thead><tr><th>Name</th><th>lab</th><th>Subnets</th><th>Routes / Peering</th></tr></thead>
              <tbody>
                <tr v-for="v in state.vpcs" :key="v.name">
                  <td class="mono">{{ v.name }}</td><td>{{ v.lab || '—' }}</td><td class="small">{{ v.subnets.join(', ') || '—' }}</td>
                  <td class="small mono">{{ [...v.staticRoutes, ...v.peerings].join('; ') || '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="card stack">
          <h3>{{ t('live.subnets') }}</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>VPC</th><th>CIDR</th><th>Gateway</th><th>{{ t('live.ipUsage') }}</th><th>Ready</th><th>lab</th></tr></thead>
              <tbody>
                <tr v-for="s in state.subnets" :key="s.name" data-testid="live-subnet">
                  <td class="mono">{{ s.name }}</td><td>{{ s.vpc }}</td><td class="mono">{{ s.cidr }}</td><td class="mono">{{ s.gateway }}</td>
                  <td>{{ s.usingIPs }} / {{ s.usingIPs + s.availableIPs }}</td><td>{{ s.ready ? '✔' : '✘' }}</td><td>{{ s.lab || '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="grid cols-2">
          <div class="card stack">
            <h3>{{ t('live.labNamespaces') }}</h3>
            <p v-if="!state.labNamespaces.length" class="muted small">{{ t('live.noLabResources') }}</p>
            <div v-for="ns in state.labNamespaces" :key="ns.name">
              <strong class="mono">{{ ns.name }}</strong> <span class="badge neutral">{{ ns.lab }}</span>
              <table v-if="ns.pods.length">
                <tbody><tr v-for="p in ns.pods" :key="p.name"><td class="mono">{{ p.name }}</td><td>{{ p.phase }}{{ p.ready ? ' ✔' : '' }}</td><td class="mono">{{ p.ip || '—' }}</td><td class="small">{{ p.subnet }}</td></tr></tbody>
              </table>
            </div>
          </div>
          <div class="card stack">
            <h3>{{ t('live.sgs') }}</h3>
            <p v-if="!state.securityGroups.length" class="muted small">—</p>
            <table v-else>
              <thead><tr><th>Name</th><th>Ingress</th><th>Egress</th><th>lab</th></tr></thead>
              <tbody><tr v-for="g in state.securityGroups" :key="g.name"><td class="mono">{{ g.name }}</td><td>{{ g.ingressRules }}</td><td>{{ g.egressRules }}</td><td>{{ g.lab || '—' }}</td></tr></tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="grid cols-2" style="margin-top: 16px">
        <div class="card stack">
          <h3>{{ t('live.planTitle') }}</h3>
          <div class="row">
            <label><input v-model="source" type="radio" value="lesson" /> {{ t('live.srcLesson') }}</label>
            <label><input v-model="source" type="radio" value="studio" /> {{ t('live.srcStudio') }}</label>
            <label><input v-model="source" type="radio" value="yaml" /> {{ t('live.srcYaml') }}</label>
          </div>
          <label v-if="source === 'lesson'" class="field">
            {{ t('live.srcLesson') }}
            <select v-model="lessonId" data-testid="live-lesson"><option v-for="l in lessons" :key="l.id" :value="l.id">{{ l.slug }}</option></select>
          </label>
          <p v-if="source === 'studio'" class="small muted">{{ t('live.studioHint', { name: topo.active.id }) }}</p>
          <label v-if="source === 'yaml'" class="field">YAML<textarea v-model="yaml" rows="8" class="mono" spellcheck="false" /></label>
          <label class="field">
            {{ t('live.labLabel') }}
            <input v-model="labLabel" :placeholder="source === 'lesson' ? selectedLesson?.label : source === 'studio' ? studioLab : 'lesson99'" />
          </label>
          <div class="row"><button class="primary" data-testid="live-plan" :disabled="busy || (source === 'yaml' && (!yaml || !labLabel))" @click="planApply">{{ t('live.makePlan') }}</button></div>
          <p v-if="source === 'lesson' && selectedLesson?.setup" class="small faint">{{ t('live.setupNote', { cmd: selectedLesson.setup }) }}</p>
          <p class="small faint">{{ t('live.verifyNote') }}</p>
        </div>
        <div class="card stack">
          <h3>{{ t('live.destroyTitle') }}</h3>
          <p class="small muted">{{ t('live.destroyHint') }}</p>
          <label class="field">
            cloudlab.io/lab
            <select v-model="destroyLab"><option v-for="l in state?.labs ?? []" :key="l" :value="l">{{ l }}</option></select>
          </label>
          <div class="row"><button class="danger" :disabled="busy || !destroyLab" @click="makePlan({ action: 'destroy', lab: destroyLab })">{{ t('live.planDestroy') }}</button></div>
        </div>
      </div>

      <div v-if="planError" class="card stack" style="margin-top: 16px">
        <p class="error-text">{{ planError }}</p>
        <ul v-if="planDetails.length" class="small"><li v-for="d in planDetails" :key="d" class="mono">{{ d }}</li></ul>
      </div>

      <div v-if="plan" class="card stack" style="margin-top: 16px" data-testid="live-plan-result">
        <h3>
          {{ t('live.planFor') }} · {{ plan.action }} <span class="badge neutral">{{ plan.lab }}</span>
          <span class="badge ok">+{{ plan.summary.create }}</span> <span class="badge warn">~{{ plan.summary.update }}</span>
          <span class="badge err">-{{ plan.summary.delete }}</span> <span v-if="plan.summary.errors" class="badge err">✘ {{ plan.summary.errors }}</span>
        </h3>
        <p class="small muted">{{ plan.source }} · {{ t('live.expires') }} {{ fmt(plan.expiresAt) }} · id {{ plan.id }}</p>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Op</th><th>Object</th><th>Details</th></tr></thead>
            <tbody>
              <tr v-for="(c, i) in plan.changes" :key="i">
                <td><span class="badge" :class="opClass(c.op, c.error)">{{ c.error ? 'error' : c.op }}</span></td>
                <td class="mono small">{{ refString(c.ref) }}</td>
                <td class="small">
                  <div v-if="c.error" class="error-text">{{ c.error }}</div>
                  <div v-if="c.note" class="faint">{{ c.note }}</div>
                  <template v-if="c.fields?.length">
                    <button class="ghost small" @click="expanded[i] = !expanded[i]">{{ expanded[i] ? '▾' : '▸' }} {{ c.fields.length }} fields</button>
                    <table v-if="expanded[i]" class="diff">
                      <tbody>
                        <tr v-for="f in c.fields" :key="f.path"><td class="mono">{{ f.path }}</td><td class="mono del">{{ f.old }}</td><td class="mono add">{{ f.new }}</td></tr>
                      </tbody>
                    </table>
                  </template>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="!plan.executable && plan.summary.errors" class="error-text">{{ t('live.blocked') }}</p>
        <p v-else-if="!plan.executable" class="muted">{{ t('live.nothing') }}</p>
        <div v-else-if="plan.status === 'pending'" class="stack">
          <p>{{ t('live.confirmPrompt', { code: plan.confirmCode }) }}</p>
          <div class="row">
            <input v-model="confirm" class="mono" data-testid="live-confirm" :placeholder="plan.confirmCode" style="max-width: 140px" />
            <button :class="plan.action === 'apply' ? 'primary' : 'danger'" data-testid="live-execute" :disabled="!canExecute" @click="execute">
              {{ busy ? t('live.executing') : t('live.execute') }}
            </button>
          </div>
        </div>
        <p v-if="execError" class="error-text">{{ execError }}</p>
      </div>

      <div v-if="result" class="card stack" style="margin-top: 16px" data-testid="live-exec-result">
        <h3>{{ t('live.result') }} <span class="badge" :class="result.status === 'succeeded' ? 'ok' : 'err'">{{ result.status }}</span></h3>
        <p v-if="result.error" class="error-text">{{ result.error }}</p>
        <table>
          <tbody><tr v-for="(it, i) in result.items" :key="i"><td><span class="badge" :class="opClass(it.op, it.error)">{{ it.op }}</span></td><td class="mono small">{{ refString(it.ref) }}</td><td class="small error-text">{{ it.error }}</td></tr></tbody>
        </table>
        <template v-if="result.checks?.length">
          <h4>{{ t('live.checks') }}</h4>
          <table>
            <tbody><tr v-for="(c, i) in result.checks" :key="i"><td>{{ c.ok ? '✔' : '✘' }}</td><td class="mono small">{{ refString(c.ref) }}</td><td class="small">{{ c.detail }}</td></tr></tbody>
          </table>
        </template>
      </div>

      <div style="margin-top: 16px"><LiveVerifyPanel /></div>
      <div style="margin-top: 16px"><LiveFaultPanel @plan="planFault" /></div>
      <div style="margin-top: 16px"><LiveProbePanel :state="state" /></div>

      <div class="grid cols-2" style="margin-top: 16px">
        <div class="card stack">
          <h3>{{ t('live.history') }}</h3>
          <p v-if="!executions.length" class="muted small">—</p>
          <table v-else>
            <tbody>
              <tr v-for="x in executions" :key="x.id">
                <td class="small">{{ fmt(x.startedAt) }}</td><td>{{ x.action }}</td><td>{{ x.lab }}</td>
                <td><span class="badge" :class="x.status === 'succeeded' ? 'ok' : 'err'">{{ x.status }}</span></td>
                <td>
                  <span v-if="x.rolledBackBy" class="small faint">{{ t('live.rolledBack') }}</span>
                  <button v-else class="ghost small" :disabled="busy" @click="makePlan({ action: 'rollback', executionId: x.id })">{{ t('live.rollback') }}</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="card stack">
          <h3>{{ t('live.audit') }}</h3>
          <table>
            <tbody>
              <tr v-for="(a, i) in audit" :key="i">
                <td class="small">{{ fmt(a.time) }}</td><td class="small">{{ a.action }}</td><td class="small">{{ a.lab }}</td>
                <td><span class="badge" :class="a.result === 'ok' ? 'ok' : 'err'">{{ a.result }}</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.diff td {
  padding: 2px 6px;
  vertical-align: top;
  word-break: break-all;
}
.diff .del {
  color: var(--err);
}
.diff .add {
  color: var(--ok);
}
textarea {
  width: 100%;
  font-size: 12px;
}
</style>
