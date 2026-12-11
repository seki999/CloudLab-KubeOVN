<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  generateAwsReference,
  generateAzureReference,
  generateGcpReference,
  generateKubeOvnManifests,
  generateLocalLabTerraform,
  generateOciReference,
  providersInUse,
} from '@cloudlab/terraform-generator';
import CodeBlock from '@/components/CodeBlock.vue';
import { useTopologyStore } from '@/stores/topology';

const { t } = useI18n();
const store = useTopologyStore();
const tab = ref('local');
const errors = computed(() => store.issues.filter((i) => i.severity === 'error'));
const providers = computed(() => providersInUse(store.topology));
const labName = computed(() => (store.active.id === 'console' ? 'console' : store.active.id.replace(/[^a-z0-9-]/g, '-')));

const tabs = computed(() => [
  { key: 'local', label: 'local-lab/main.tf', lang: 'hcl', file: 'main.tf', code: generateLocalLabTerraform() },
  { key: 'yaml', label: 'cloudlab-kubeovn.yaml', lang: 'yaml', file: 'cloudlab-kubeovn.yaml', code: generateKubeOvnManifests(store.topology, { lab: labName.value }) },
  ...(providers.value.includes('aws') ? [{ key: 'aws', label: 'reference/aws', lang: 'hcl', file: 'aws-main.tf', code: generateAwsReference(store.topology) }] : []),
  ...(providers.value.includes('oci') ? [{ key: 'oci', label: 'reference/oci', lang: 'hcl', file: 'oci-main.tf', code: generateOciReference(store.topology) }] : []),
  ...(providers.value.includes('azure') ? [{ key: 'azure', label: 'reference/azure', lang: 'hcl', file: 'azure-main.tf', code: generateAzureReference(store.topology) }] : []),
  ...(providers.value.includes('gcp') ? [{ key: 'gcp', label: 'reference/gcp', lang: 'hcl', file: 'gcp-main.tf', code: generateGcpReference(store.topology) }] : []),
]);
const current = computed(() => tabs.value.find((x) => x.key === tab.value) ?? tabs.value[0]);

const workflow = [
  { step: 'terraform init', where: 'LIVE', note: '下载 provider（需要网络）' },
  { step: 'terraform fmt / validate', where: 'LIVE / CI', note: '生成的代码已通过 terraform fmt -check 与 validate（见 CI）' },
  { step: 'terraform plan -out=tfplan', where: 'LIVE', note: '必须先生成并展示 Plan' },
  { step: 'terraform apply tfplan', where: 'LIVE', note: '仅在用户明确确认 Plan 后执行' },
  { step: 'verify', where: 'LIVE', note: 'kubectl get vpc,subnet -l cloudlab.io/managed=true' },
  { step: 'terraform destroy', where: 'LIVE', note: '同样先展示 destroy plan 并确认' },
];
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>{{ t('nav.terraform') }} <span class="badge sim">SIMULATION</span></h1>
        <p>根据当前工作区拓扑（<strong>{{ store.topology.name }}</strong>）生成 Kube-OVN 清单与 Terraform 代码。浏览器只<strong>生成</strong>代码，不执行任何 Terraform 命令。</p>
      </div>
    </div>
    <div v-if="errors.length" class="callout err small">拓扑存在 {{ errors.length }} 个校验错误（{{ errors.map((e) => e.code).join(', ') }}），生成结果可能无法应用。</div>
    <div class="callout warn small">
      <strong>reference/*</strong> 是对照真实云厂商的参考代码，<strong>从未在真实云账号上 apply</strong>，本项目不需要也不使用云账号。
      <strong>local-lab</strong> 通过 kubernetes provider 把清单应用到专用 CloudLab 集群（kube context 必须以 <code>cloudlab</code> 开头）。
    </div>
    <div class="tabs" role="tablist">
      <button v-for="x in tabs" :key="x.key" role="tab" :aria-selected="tab === x.key" :class="{ active: tab === x.key }" :data-testid="`tf-tab-${x.key}`" @click="tab = x.key">{{ x.label }}</button>
    </div>
    <CodeBlock :code="current.code" :lang="current.lang" :filename="current.file" max-height="520px" />

    <div class="grid cols-2" style="margin-top: 16px">
      <div class="card stack">
        <h3>Plan / Apply 流程 <span class="badge live">LIVE LAB</span> <span class="badge neutral">{{ t('common.phase', { n: 2 }) }} · {{ t('common.notImplemented') }}</span></h3>
        <table>
          <thead><tr><th>Step</th><th>Where</th><th>Note</th></tr></thead>
          <tbody><tr v-for="w in workflow" :key="w.step"><td class="mono">{{ w.step }}</td><td>{{ w.where }}</td><td>{{ w.note }}</td></tr></tbody>
        </table>
        <div class="row">
          <button disabled title="Requires the LIVE LAB backend (Phase 2)">Plan</button>
          <button disabled title="Requires the LIVE LAB backend (Phase 2)">Apply</button>
          <button disabled title="Requires the LIVE LAB backend (Phase 2)">Destroy</button>
        </div>
        <p class="small faint">后端实现后：Apply / Destroy 只接受已展示给用户的 plan 文件，并要求二次确认；不推荐把 <code>-target</code> 作为常规部署方式。</p>
      </div>
      <div class="card stack">
        <h3>多人协作冲突实验（概念）</h3>
        <ol class="small">
          <li>两名学员共用同一个 backend（本地实验使用 <code>kubernetes</code> backend 或 <code>pg</code> backend），state 带锁。</li>
          <li>A 执行 <code>terraform plan</code> 后，B 先 apply 修改了同一 Subnet。</li>
          <li>A 再 apply 旧 plan → Terraform 报 <em>Saved plan is stale</em>，必须重新 plan。</li>
          <li>A、B 同时 apply → 后者遇到 <em>Error acquiring the state lock</em>；不要随意 <code>force-unlock</code>。</li>
          <li>有人用 kubectl 手工修改资源 → 下一次 plan 显示 drift，讨论 <code>-refresh-only</code> 与回到 IaC 的流程。</li>
        </ol>
        <p class="small faint">该实验需要 LIVE LAB 集群，步骤见 Lesson 13（Terraform 基础）与 Lesson 14（Terraform 模块与状态）。</p>
      </div>
    </div>
  </div>
</template>
