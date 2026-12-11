<script setup lang="ts">
import { computed } from 'vue';
import { renderMarkdown } from '@/lib/markdown';
import { copyText } from '@/lib/clipboard';

const props = defineProps<{ source: string }>();
const html = computed(() => renderMarkdown(props.source));

async function onClick(e: MouseEvent) {
  const btn = (e.target as HTMLElement).closest('[data-copy]') as HTMLButtonElement | null;
  if (!btn) return;
  const code = btn.closest('.code-block')?.querySelector('code')?.textContent ?? '';
  if (await copyText(code)) {
    btn.textContent = '✓';
    setTimeout(() => (btn.textContent = 'Copy'), 1200);
  }
}
</script>

<template>
  <!-- markdown-it runs with html:false, so author content cannot inject raw HTML -->
  <!-- eslint-disable-next-line vue/no-v-html -->
  <div class="md" @click="onClick" v-html="html" />
</template>
