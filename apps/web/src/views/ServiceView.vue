<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import CodeBlock from '@/components/CodeBlock.vue';
import ModeBadge from '@/components/ModeBadge.vue';
import { CONSOLE_SERVICE_KEYS, SERVICES } from '@/content/services';
import { useTopologyStore } from '@/stores/topology';

const props = defineProps<{ service: string }>();
const { t } = useI18n();
const store = useTopologyStore();
const svc = computed(() => SERVICES.find((s) => s.key === CONSOLE_SERVICE_KEYS[props.service]));
const kindMap: Record<string, string[]> = { kubernetes: ['pod'], serverless: ['function'], apiGateway: ['apigateway'], database: ['database'], objectStorage: [], iam: [], monitoring: ['device'] };
const related = computed(() => store.topology.instances.filter((i) => (kindMap[props.service] ?? []).includes(i.kind)));
</script>

<template>
  <div v-if="svc" class="page">
    <div class="page-header">
      <div>
        <h1>{{ t(`nav.${props.service}`) }} <ModeBadge mode="simulation" /></h1>
        <p>{{ svc.aws }} · {{ svc.oci }} · {{ svc.azure }} · {{ svc.gcp }} → <strong>{{ svc.local }}</strong></p>
      </div>
      <span class="badge neutral">LIVE LAB: {{ t('common.phase', { n: svc.phase }) }} · {{ t('common.notImplemented') }}</span>
    </div>
    <div class="callout warn small">
      该服务的真实实验环境计划在 Phase {{ svc.phase }} 提供（按需安装，不默认部署）。当前页面提供概念、对应关系与可执行配置示例；下方列出的是浏览器拓扑中的<strong>模拟</strong>工作负载。
    </div>
    <div class="grid cols-2" style="margin-top: 12px">
      <div class="card stack">
        <h3>定义</h3><p>{{ svc.definition }}</p>
        <h3>与真实服务的差异</h3><ul><li v-for="g in svc.gaps" :key="g">{{ g }}</li></ul>
        <h3>实验步骤</h3><ol><li v-for="s in svc.steps" :key="s">{{ s }}</li></ol>
        <h3>官方文档</h3><ul><li v-for="d in svc.docs" :key="d.url"><a :href="d.url" target="_blank" rel="noopener noreferrer">{{ d.title }}</a></li></ul>
      </div>
      <div class="card stack">
        <h3>示例配置</h3>
        <CodeBlock :code="svc.example.code" :lang="svc.example.lang" />
        <h3>拓扑中的模拟资源 ({{ related.length }})</h3>
        <table>
          <thead><tr><th>Name</th><th>Kind</th><th>IP</th></tr></thead>
          <tbody>
            <tr v-for="i in related" :key="i.id"><td>{{ i.name }}</td><td>{{ i.kind }}</td><td class="mono">{{ i.ip }}</td></tr>
            <tr v-if="!related.length"><td colspan="3" class="muted">—</td></tr>
          </tbody>
        </table>
        <RouterLink to="/mapping" class="btn small">Cloud Service Mapping →</RouterLink>
      </div>
    </div>
  </div>
  <div v-else class="page"><p>Unknown service.</p></div>
</template>
