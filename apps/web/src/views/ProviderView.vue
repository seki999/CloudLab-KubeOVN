<script setup lang="ts">
import { computed } from 'vue';
import { PROVIDER_TERMS } from '@cloudlab/network-simulator';
import type { CloudProvider } from '@cloudlab/network-simulator';
import ModeBadge from '@/components/ModeBadge.vue';
import { SERVICES } from '@/content/services';
import { useTopologyStore } from '@/stores/topology';

const props = defineProps<{ provider: string }>();
const store = useTopologyStore();
const p = computed(() => props.provider as CloudProvider);
const terms = computed(() => PROVIDER_TERMS[p.value] ?? PROVIDER_TERMS.onprem);
const vpcs = computed(() => store.topology.vpcs.filter((v) => v.provider === p.value));
const vpcIds = computed(() => new Set(vpcs.value.map((v) => v.id)));
const subnets = computed(() => store.topology.subnets.filter((s) => vpcIds.value.has(s.vpcId)));
const instances = computed(() => store.topology.instances.filter((i) => subnets.value.some((s) => s.id === i.subnetId)));
const gateways = computed(() => store.topology.gateways.filter((g) => g.provider === p.value || g.vpcIds.some((v) => vpcIds.value.has(v))));
const col = computed(() => (p.value === 'aws' ? 'aws' : p.value === 'oci' ? 'oci' : p.value === 'azure' ? 'azure' : 'gcp') as 'aws' | 'oci' | 'azure' | 'gcp');
const regionCidr: Record<string, string> = { aws: '10.10.0.0/16', oci: '10.20.0.0/16', azure: '10.30.0.0/16', gcp: '10.40.0.0/16' };
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1><span class="prov" :class="p" /> {{ terms.label }} <ModeBadge mode="simulation" /></h1>
        <p>
          课程规划的 {{ terms.network }} CIDR：<code>{{ regionCidr[p] }}</code>。以下资源是浏览器中的模拟对象，与 {{ p.toUpperCase() }} 真实账号无关。
        </p>
      </div>
    </div>
    <div class="grid cols-4">
      <div class="card stat"><span class="value">{{ vpcs.length }}</span><span class="label">{{ terms.network }}</span></div>
      <div class="card stat"><span class="value">{{ subnets.length }}</span><span class="label">Subnets</span></div>
      <div class="card stat"><span class="value">{{ instances.length }}</span><span class="label">Instances</span></div>
      <div class="card stat"><span class="value">{{ gateways.length }}</span><span class="label">Gateways</span></div>
    </div>
    <div class="grid cols-2" style="margin-top: 14px">
      <div class="card">
        <h3>{{ terms.network }}</h3>
        <p v-if="!vpcs.length" class="muted">—</p>
        <div v-for="v in vpcs" :key="v.id" class="stack">
          <div><strong>{{ v.name }}</strong> <code>{{ v.cidr }}</code> <span class="badge neutral">{{ v.region }}</span></div>
          <table>
            <thead><tr><th>Subnet</th><th>CIDR</th><th>Tier</th><th>AZ</th></tr></thead>
            <tbody>
              <tr v-for="s in subnets.filter((x) => x.vpcId === v.id)" :key="s.id">
                <td>{{ s.name }}</td><td class="mono">{{ s.cidr }}</td><td>{{ s.tier }}</td><td>{{ s.az }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="row" style="margin-top: 10px">
          <RouterLink class="btn small" to="/console/vpcs">Virtual Networks →</RouterLink>
          <RouterLink class="btn small" to="/topology">Topology →</RouterLink>
        </div>
      </div>
      <div class="card">
        <h3>{{ p.toUpperCase() }} 服务 ↔ 本地实现</h3>
        <table>
          <thead><tr><th>{{ p.toUpperCase() }}</th><th>CloudLab</th></tr></thead>
          <tbody>
            <tr v-for="s in SERVICES" :key="s.key">
              <td>{{ s[col] }}</td>
              <td>
                {{ s.local }}
                <span class="badge" :class="s.availability === 'browser' ? 'sim' : 'neutral'">{{ s.availability === 'browser' ? 'SIMULATION' : `LIVE · Phase ${s.phase}` }}</span>
              </td>
            </tr>
          </tbody>
        </table>
        <RouterLink class="btn small" to="/mapping" style="margin-top: 10px">Cloud Service Mapping →</RouterLink>
      </div>
    </div>
  </div>
</template>
