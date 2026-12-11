<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Hop, PacketResult } from '@cloudlab/network-simulator';

const props = defineProps<{ result: PacketResult }>();
const { t } = useI18n();

const hops = computed<(Hop & { dir: 'fwd' | 'ret' })[]>(() => [
  ...props.result.hops.map((h) => ({ ...h, dir: 'fwd' as const })),
  ...props.result.returnHops.map((h) => ({ ...h, dir: 'ret' as const })),
]);
const cursor = ref(0);
const playing = ref(false);
let timer: ReturnType<typeof setInterval> | undefined;

function stop() {
  playing.value = false;
  if (timer) clearInterval(timer);
}
function play() {
  if (cursor.value >= hops.value.length - 1) cursor.value = 0;
  playing.value = true;
  timer = setInterval(() => {
    if (cursor.value < hops.value.length - 1) cursor.value++;
    else stop();
  }, 900);
}
function step() {
  stop();
  if (cursor.value < hops.value.length - 1) cursor.value++;
}
function restart() {
  stop();
  cursor.value = 0;
}
watch(
  () => props.result,
  () => {
    restart();
    play();
  },
  { immediate: true },
);
onBeforeUnmount(stop);
const current = computed(() => hops.value[cursor.value]);
const stageIcon: Record<string, string> = {
  source: '◉', 'sg-egress': '⛨', 'acl-egress': '≣', 'route-lookup': '⇄', gateway: '⬡', nat: '⇆', wan: '〰', internet: '☁',
  'acl-ingress': '≣', 'sg-ingress': '⛨', service: '⚙', destination: '◎', 'return-path': '↩',
};
</script>

<template>
  <div class="player stack">
    <div class="row">
      <button v-if="!playing" class="small" data-testid="pj-play" @click="play">▶ {{ t('packet.play') }}</button>
      <button v-else class="small" @click="stop">⏸ {{ t('packet.pause') }}</button>
      <button class="small" data-testid="pj-step" @click="step">⏭ {{ t('packet.step') }}</button>
      <button class="small" @click="restart">⟲ {{ t('packet.restart') }}</button>
      <span class="faint small">{{ cursor + 1 }} / {{ hops.length }}</span>
    </div>
    <div class="strip" role="list">
      <div
        v-for="(h, i) in hops"
        :key="`${h.dir}-${h.index}`"
        role="listitem"
        class="hop"
        :class="[h.decision, h.dir, { current: i === cursor, done: i < cursor }]"
        :title="h.detail"
        @click="(stop(), (cursor = i))"
      >
        <span class="icon">{{ stageIcon[h.stage] ?? '•' }}</span>
        <span class="dev">{{ h.device }}</span>
        <span class="lyr">L{{ h.osiLayer }}</span>
        <span v-if="i === cursor" class="packet" :class="h.decision">✉</span>
      </div>
    </div>
    <div v-if="current" class="card detail" data-testid="pj-current">
      <div class="row">
        <span class="badge" :class="current.dir === 'fwd' ? 'info' : 'neutral'">{{ current.dir === 'fwd' ? t('packet.forward') : t('packet.return') }}</span>
        <strong>#{{ current.index }} {{ current.stage }}</strong> — {{ current.device }}
        <span class="badge" :class="current.decision === 'drop' ? 'err' : current.decision === 'pass' ? 'ok' : 'neutral'">{{ current.decision.toUpperCase() }}</span>
      </div>
      <div class="grid cols-4 small" style="margin-top: 8px">
        <div><span class="faint">Source IP</span><div class="mono">{{ current.srcIp }}</div></div>
        <div><span class="faint">Destination IP</span><div class="mono">{{ current.dstIp }}</div></div>
        <div><span class="faint">TTL</span><div class="mono">{{ current.ttl }}</div></div>
        <div><span class="faint">OSI</span><div class="mono">L{{ current.osiLayer }}</div></div>
      </div>
      <p style="margin: 8px 0 0">{{ current.detail }}</p>
      <p v-if="current.matched" class="small mono" style="margin: 4px 0 0">matched: {{ current.matched }}</p>
      <p v-if="current.nat" class="small" style="margin: 4px 0 0">
        <span class="badge info">{{ current.nat.kind }}</span> <span class="mono">{{ current.nat.before }} → {{ current.nat.after }}</span>
      </p>
    </div>
  </div>
</template>

<style scoped>
.strip {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 18px 2px 6px;
}
.hop {
  position: relative;
  min-width: 112px;
  max-width: 150px;
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-elev2);
  display: flex;
  flex-direction: column;
  gap: 2px;
  cursor: pointer;
  font-size: 12px;
  opacity: 0.55;
  transition: opacity 0.2s, border-color 0.2s;
}
.hop.ret {
  border-style: dashed;
}
.hop.done,
.hop.current {
  opacity: 1;
}
.hop.current {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-bg);
}
.hop.drop {
  border-color: var(--err);
}
.hop.pass.done {
  border-color: var(--ok);
}
.icon {
  font-size: 16px;
}
.dev {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lyr {
  color: var(--text-faint);
  font-size: 10px;
}
.packet {
  position: absolute;
  top: -16px;
  left: 50%;
  transform: translateX(-50%);
  animation: bounce 0.9s ease-in-out infinite;
}
.packet.drop {
  color: var(--err);
  animation: none;
}
@keyframes bounce {
  50% {
    transform: translate(-50%, -4px);
  }
}
</style>
