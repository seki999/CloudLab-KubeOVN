<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { APP_PROTOCOLS, INTERNET_CLIENT_IP } from '@cloudlab/network-simulator';
import type { AppProtocol, PacketResult } from '@cloudlab/network-simulator';
import ModeBadge from '@/components/ModeBadge.vue';
import PacketPlayer from '@/components/PacketPlayer.vue';
import { vpcName } from '@/lib/topo-helpers';
import { useTopologyStore } from '@/stores/topology';

const { t } = useI18n();
const store = useTopologyStore();
const route = useRoute();
const INTERNET = '__internet__';

const prev = store.lastRequest;
const form = reactive({
  src: prev?.srcInstanceId ?? (prev?.srcIp ? INTERNET : store.topology.instances.find((i) => i.kind === 'pod')?.id ?? INTERNET),
  internetIp: prev?.srcIp ?? INTERNET_CLIENT_IP,
  srcVpc: '',
  dstVpc: '',
  dst: (route.query.dst as string) ?? prev?.dstIp ?? '',
  protocol: (prev?.protocol ?? 'icmp') as AppProtocol,
  srcPort: '',
  dstPort: '',
  size: 1400,
  df: true,
});
const result = ref<PacketResult | null>(store.lastPacket);

const subnetVpc = (subnetId: string) => store.topology.subnets.find((s) => s.id === subnetId)?.vpcId ?? '';
const sources = computed(() => store.topology.instances.filter((i) => !form.srcVpc || subnetVpc(i.subnetId) === form.srcVpc));
const destinations = computed(() => {
  const out: { label: string; ip: string }[] = [];
  for (const i of store.topology.instances) {
    if (form.dstVpc && subnetVpc(i.subnetId) !== form.dstVpc) continue;
    out.push({ label: `${i.name} (${i.ip})`, ip: i.ip });
    if (i.publicIp) out.push({ label: `${i.name} public (${i.publicIp})`, ip: i.publicIp });
  }
  for (const g of store.topology.gateways) if (g.publicIp) out.push({ label: `${g.name} EIP (${g.publicIp})`, ip: g.publicIp });
  out.push({ label: 'External web 192.0.2.200', ip: '192.0.2.200' });
  return out;
});
const l4 = computed(() => APP_PROTOCOLS[form.protocol].l4);

function run() {
  const common = {
    dstIp: form.dst.trim(),
    protocol: form.protocol,
    srcPort: form.srcPort ? Number(form.srcPort) : undefined,
    dstPort: form.dstPort ? Number(form.dstPort) : undefined,
    size: Number(form.size) || 1400,
    dontFragment: form.df,
  };
  result.value = store.runPacket(form.src === INTERNET ? { srcIp: form.internetIp.trim(), ...common } : { srcInstanceId: form.src, ...common });
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>{{ t('packet.title') }} <ModeBadge mode="simulation" /></h1>
        <p>Source Pod → Subnet → ACL → Router → Gateway → WAN → Destination Gateway → Route Table → Security Group → Destination Pod</p>
      </div>
      <RouterLink to="/topology" class="btn">{{ t('topo.highlightPath') }} →</RouterLink>
    </div>
    <div class="callout sim small">{{ t('packet.simNotice') }}</div>

    <div class="card" style="margin-top: 12px">
      <div class="form-grid">
        <label class="field">Source VPC
          <select v-model="form.srcVpc"><option value="">{{ t('common.all') }}</option><option v-for="v in store.topology.vpcs" :key="v.id" :value="v.id">{{ v.name }}</option></select>
        </label>
        <label class="field">{{ t('packet.source') }}
          <select v-model="form.src" data-testid="pj-src">
            <option :value="INTERNET">{{ t('packet.internet') }}</option>
            <option v-for="i in sources" :key="i.id" :value="i.id">{{ i.name }} ({{ i.ip }})</option>
          </select>
        </label>
        <label v-if="form.src === INTERNET" class="field">Source IP<input v-model="form.internetIp" data-testid="pj-src-ip" /></label>
        <label class="field">Destination VPC
          <select v-model="form.dstVpc"><option value="">{{ t('common.all') }}</option><option v-for="v in store.topology.vpcs" :key="v.id" :value="v.id">{{ vpcName(store.topology, v.id) }}</option></select>
        </label>
        <label class="field">{{ t('packet.destination') }}
          <input v-model="form.dst" list="pj-dst-list" placeholder="10.20.2.10" data-testid="pj-dst" />
          <datalist id="pj-dst-list"><option v-for="d in destinations" :key="d.label" :value="d.ip">{{ d.label }}</option></datalist>
        </label>
        <label class="field">{{ t('packet.protocol') }}
          <select v-model="form.protocol" data-testid="pj-proto"><option v-for="(p, k) in APP_PROTOCOLS" :key="k" :value="k">{{ p.label }}{{ p.port ? ` (${p.l4}/${p.port})` : '' }}</option></select>
        </label>
        <label class="field">{{ t('packet.srcPort') }}<input v-model="form.srcPort" type="number" :disabled="l4 === 'icmp'" placeholder="49152" /></label>
        <label class="field">{{ t('packet.dstPort') }}<input v-model="form.dstPort" type="number" :disabled="l4 === 'icmp'" :placeholder="String(APP_PROTOCOLS[form.protocol].port ?? 80)" data-testid="pj-dport" /></label>
        <label class="field">{{ t('packet.size') }}<input v-model.number="form.size" type="number" min="64" max="9001" /></label>
        <label class="field row"><input v-model="form.df" type="checkbox" /> {{ t('packet.df') }}</label>
        <button class="primary" data-testid="pj-run" :disabled="!form.dst" @click="run">➜ {{ t('packet.run') }}</button>
      </div>
    </div>

    <div v-if="result" class="card stack" style="margin-top: 12px" data-testid="pj-result">
      <div class="row">
        <span class="badge sim">SIMULATION</span>
        <span class="badge" :class="result.delivered ? 'ok' : 'err'">{{ result.delivered ? t('packet.delivered') : t('packet.dropped') }}</span>
        <span v-if="result.delivered" class="badge" :class="result.success ? 'ok' : 'err'" data-testid="pj-outcome">{{ result.success ? t('packet.success') : (result.returnCode ?? 'RETURN_PATH') }}</span>
        <span v-if="!result.delivered" class="badge err" data-testid="pj-outcome">{{ result.dropCode }}</span>
        <span v-if="result.oneWay" class="badge neutral">{{ t('packet.oneWay') }}</span>
        <span class="faint small">~{{ result.latencyMs }} ms (teaching estimate)</span>
      </div>
      <div v-if="result.dropReason" class="callout err">{{ result.dropReason }}</div>
      <PacketPlayer :result="result" />
      <details>
        <summary>{{ t('common.details') }} ({{ result.hops.length + result.returnHops.length }} hops)</summary>
        <div class="table-wrap" style="margin-top: 8px">
          <table>
            <thead><tr><th>#</th><th>{{ t('packet.stage') }}</th><th>{{ t('packet.device') }}</th><th>Src → Dst</th><th>TTL</th><th>{{ t('packet.decision') }}</th><th>Detail</th></tr></thead>
            <tbody>
              <tr v-for="h in result.hops" :key="`f${h.index}`">
                <td>{{ h.index }}</td><td>{{ h.stage }}</td><td>{{ h.device }}</td><td class="mono small">{{ h.srcIp }} → {{ h.dstIp }}</td><td>{{ h.ttl }}</td>
                <td><span class="badge" :class="h.decision === 'drop' ? 'err' : h.decision === 'pass' ? 'ok' : 'neutral'">{{ h.decision }}</span></td><td class="small">{{ h.detail }}</td>
              </tr>
              <tr v-if="result.returnHops.length"><td colspan="7"><strong>{{ t('packet.return') }}</strong></td></tr>
              <tr v-for="h in result.returnHops" :key="`r${h.index}`">
                <td>{{ h.index }}</td><td>{{ h.stage }}</td><td>{{ h.device }}</td><td class="mono small">{{ h.srcIp }} → {{ h.dstIp }}</td><td>{{ h.ttl }}</td>
                <td><span class="badge" :class="h.decision === 'drop' ? 'err' : h.decision === 'pass' ? 'ok' : 'neutral'">{{ h.decision }}</span></td><td class="small">{{ h.detail }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </div>

    <div class="card" style="margin-top: 12px">
      <h3>LIVE LAB diagnostics <span class="badge live">LIVE LAB</span></h3>
      <p class="muted small">真实模式（Phase 2）将在这里展示后端执行的 ping / traceroute / curl / tcpdump 结果（只允许预定义的诊断命令，不提供任意 Shell）。当前未连接后端，因此不显示任何真实诊断数据。</p>
      <pre class="mono small faint">kubectl --context cloudlab -n cl-aws-private-1a exec aws-app-1 -- ping -c 3 10.20.2.10
kubectl --context cloudlab ko trace cl-aws-private-1a/aws-app-1 10.20.2.10 icmp</pre>
    </div>
  </div>
</template>
