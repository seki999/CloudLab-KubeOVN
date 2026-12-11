<script setup lang="ts">
import { computed } from 'vue';
import ModeBadge from '@/components/ModeBadge.vue';
import { useTopologyStore } from '@/stores/topology';

const store = useTopologyStore();
const regions = computed(() =>
  (['tokyo', 'osaka'] as const).map((r) => ({
    id: r,
    vpcs: store.topology.vpcs.filter((v) => v.region === r),
    gateways: store.topology.gateways.filter((g) => g.region === r),
    azs: [...new Set(store.topology.subnets.filter((s) => store.topology.vpcs.find((v) => v.id === s.vpcId)?.region === r).map((s) => s.az))],
  })),
);
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>Regions <ModeBadge mode="simulation" /></h1>
        <p>东京 (tokyo) 与大阪 (osaka) 是课程中的两个<strong>逻辑</strong> Region，用于学习多区域冗余。它们运行在同一台电脑上，不具备真实的地理隔离。</p>
      </div>
    </div>
    <div class="grid cols-2">
      <div v-for="r in regions" :key="r.id" class="card">
        <h2>{{ r.id === 'tokyo' ? '東京 Tokyo' : '大阪 Osaka' }}</h2>
        <p class="muted small">Availability Zones (logical): {{ r.azs.join(', ') || '—' }}</p>
        <h3>Networks</h3>
        <ul>
          <li v-for="v in r.vpcs" :key="v.id"><span class="prov" :class="v.provider" /> {{ v.name }} <code>{{ v.cidr }}</code></li>
        </ul>
        <h3>Gateways / lines</h3>
        <ul>
          <li v-for="g in r.gateways" :key="g.id">
            {{ g.type.toUpperCase() }} {{ g.name }} <span class="badge" :class="g.state === 'up' ? 'ok' : 'err'">{{ g.state }}</span>
          </li>
        </ul>
      </div>
    </div>
    <div class="callout" style="margin-top: 14px">
      多区域冗余实验：Lab 20（课程）与浏览器实验 <RouterLink to="/labs/dual-region-failover">dual-region-failover</RouterLink>。在 Gateways 页面把 dx-tokyo-primary 设为 down，用 Packet Journey 观察 BGP 撤销后流量切换到大阪线路。
    </div>
  </div>
</template>
