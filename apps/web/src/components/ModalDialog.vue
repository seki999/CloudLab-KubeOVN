<script setup lang="ts">
import { onMounted, onBeforeUnmount } from 'vue';
defineProps<{ title: string; wide?: boolean }>();
const emit = defineEmits<{ close: [] }>();
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close');
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <div class="backdrop" @click.self="emit('close')">
    <div class="dialog card" :class="{ wide }" role="dialog" aria-modal="true" :aria-label="title">
      <div class="row head">
        <h3>{{ title }}</h3>
        <span class="spacer" />
        <button class="ghost" aria-label="close" @click="emit('close')">✕</button>
      </div>
      <slot />
      <div class="row foot"><slot name="footer" /></div>
    </div>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  display: grid;
  place-items: center;
  z-index: 100;
  padding: 16px;
}
.dialog {
  width: min(560px, 100%);
  max-height: 90vh;
  overflow: auto;
  box-shadow: var(--shadow);
}
.dialog.wide {
  width: min(900px, 100%);
}
.head h3 {
  margin: 0;
}
.foot {
  justify-content: flex-end;
  margin-top: 14px;
}
</style>
