<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { OSI_LAYERS, OSI_NOTE } from '@/content/osi';
import { useTopologyStore } from '@/stores/topology';

const { t, locale } = useI18n();
const store = useTopologyStore();
const sel = ref(3);
const layer = computed(() => OSI_LAYERS.find((l) => l.n === sel.value)!);
const lname = (l: (typeof OSI_LAYERS)[number]) => (locale.value === 'en' ? l.nameEn : locale.value === 'ja' ? l.nameJa : l.name);
const packetHops = computed(() => (store.lastPacket ? [...store.lastPacket.hops, ...store.lastPacket.returnHops].filter((h) => h.osiLayer === sel.value) : []));
</script>

<template>
  <div class="page">
    <h1>{{ t('nav.osi') }}</h1>
    <div class="callout info small">{{ OSI_NOTE }}</div>
    <div class="osi-grid">
      <div class="stack">
        <button v-for="l in OSI_LAYERS" :key="l.n" class="osi-layer" :class="{ primary: sel === l.n }" :data-testid="`osi-${l.n}`" @click="sel = l.n">
          <strong>L{{ l.n }}</strong> {{ lname(l) }} <span class="faint small">· {{ l.pdu }}</span>
        </button>
      </div>
      <div class="card stack">
        <h2>Layer {{ layer.n }} — {{ lname(layer) }}</h2>
        <p><span class="badge info">PDU: {{ layer.pdu }}</span> <span class="badge neutral">{{ layer.header }}</span></p>
        <div class="row wrap"><span v-for="tp in layer.topics" :key="tp" class="badge neutral">{{ tp }}</span></div>
        <h3>原理</h3><p>{{ layer.principle }}</p>
        <h3>云中的对应</h3>
        <table><tbody><tr v-for="c in layer.cloud" :key="c.item"><td><strong>{{ c.item }}</strong></td><td>{{ c.note }}</td></tr></tbody></table>
        <h3>相关课程</h3>
        <div class="row wrap"><RouterLink v-for="n in layer.lessons" :key="n" :to="`/learn/${n}`" class="btn small">Lesson {{ n }}</RouterLink></div>
        <h3>实验步骤</h3><ol><li v-for="s in layer.labSteps" :key="s">{{ s }}</li></ol>
        <h3>排错命令</h3>
        <table><tbody><tr v-for="c in layer.troubleshooting" :key="c.cmd"><td class="mono">{{ c.cmd }}</td><td>{{ c.purpose }}</td></tr></tbody></table>
        <h3>最近一次 Packet Journey 在本层的处理 <span class="badge sim">SIMULATION</span></h3>
        <p v-if="!store.lastPacket" class="muted small">尚未运行 Packet Journey。<RouterLink to="/packet">去运行 →</RouterLink></p>
        <ul v-else>
          <li v-for="(h, i) in packetHops" :key="i"><span class="mono">{{ h.device }}</span> — {{ h.stage }}: {{ h.detail }}</li>
          <li v-if="!packetHops.length" class="muted">该层没有记录的处理步骤。</li>
        </ul>
      </div>
    </div>
  </div>
</template>

<style scoped>
.osi-grid { display: grid; grid-template-columns: 240px 1fr; gap: 16px; margin-top: 12px; }
.osi-layer { text-align: left; justify-content: flex-start; }
@media (max-width: 800px) { .osi-grid { grid-template-columns: 1fr; } }
</style>
