<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import CodeBlock from '@/components/CodeBlock.vue';
import { SERVICES } from '@/content/services';

const { t } = useI18n();
const q = ref('');
const cat = ref('');
const open = ref<string | null>(null);
const list = computed(() =>
  SERVICES.filter((s) => (!cat.value || s.category === cat.value) && (!q.value || JSON.stringify([s.name, s.aws, s.oci, s.azure, s.gcp, s.local]).toLowerCase().includes(q.value.toLowerCase()))),
);
const cats = [...new Set(SERVICES.map((s) => s.category))];
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>{{ t('nav.mapping') }}</h1>
        <p>四大云服务 ↔ 本地开源实现。本地实现均为<strong>功能对应组件或教学抽象</strong>，不兼容云厂商 API（除非特别注明，例如 S3 API 的部分兼容）。</p>
      </div>
      <div class="row">
        <input v-model="q" type="search" :placeholder="t('common.search')" data-testid="mapping-search" />
        <select v-model="cat" aria-label="category"><option value="">{{ t('common.all') }}</option><option v-for="c in cats" :key="c">{{ c }}</option></select>
      </div>
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Service</th><th>AWS</th><th>OCI</th><th>Azure</th><th>GCP</th><th>CloudLab (local)</th><th>OSI</th><th>Status</th></tr></thead>
        <tbody>
          <template v-for="s in list" :key="s.key">
            <tr :class="{ selected: open === s.key }" style="cursor: pointer" :data-testid="`svc-${s.key}`" @click="open = open === s.key ? null : s.key">
              <td><strong>{{ s.name }}</strong></td><td>{{ s.aws }}</td><td>{{ s.oci }}</td><td>{{ s.azure }}</td><td>{{ s.gcp }}</td><td>{{ s.local }}</td>
              <td>{{ s.osi.map((x) => `L${x}`).join(' ') }}</td>
              <td><span class="badge" :class="s.availability === 'browser' ? 'sim' : 'neutral'">{{ s.availability === 'browser' ? 'SIMULATION' : `LIVE · Phase ${s.phase}` }}</span></td>
            </tr>
            <tr v-if="open === s.key">
              <td colspan="8">
                <div class="grid cols-2">
                  <div class="stack">
                    <div><h4>1. 服务定义</h4><p>{{ s.definition }}</p></div>
                    <div><h4>2. 使用场景</h4><ul><li v-for="u in s.useCases" :key="u">{{ u }}</li></ul></div>
                    <div><h4>3. 四大云厂商的区别</h4><p>{{ s.providerDiff }}</p></div>
                    <div><h4>4. OSI 对应</h4><p>{{ s.osi.map((x) => `Layer ${x}`).join(', ') }}（OSI 分类为教学视角）</p></div>
                    <div><h4>5. 本地实验实现</h4><p>{{ s.localImpl }}</p><p v-if="s.license" class="small faint">License: {{ s.license }}</p></div>
                    <div><h4>6. 与真实云服务的差异</h4><ul><li v-for="g in s.gaps" :key="g">{{ g }}</li></ul></div>
                  </div>
                  <div class="stack">
                    <div><h4>7. 实验步骤</h4><ol><li v-for="st in s.steps" :key="st">{{ st }}</li></ol></div>
                    <div><h4>8. 示例</h4><CodeBlock :code="s.example.code" :lang="s.example.lang" /></div>
                    <div><h4>9. 官方文档</h4><ul><li v-for="d in s.docs" :key="d.url"><a :href="d.url" target="_blank" rel="noopener noreferrer">{{ d.title }}</a></li></ul></div>
                  </div>
                </div>
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
  </div>
</template>
