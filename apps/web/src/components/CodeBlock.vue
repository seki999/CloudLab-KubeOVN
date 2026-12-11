<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { copyText, downloadText } from '@/lib/clipboard';

const props = defineProps<{ code: string; lang?: string; filename?: string; maxHeight?: string }>();
const { t } = useI18n();
const copied = ref(false);
async function copy() {
  copied.value = await copyText(props.code);
  setTimeout(() => (copied.value = false), 1200);
}
</script>

<template>
  <div class="code-block">
    <div class="code-head">
      <span>{{ filename ?? lang ?? 'text' }}</span>
      <span class="row">
        <button v-if="filename" type="button" class="copy-btn small" @click="downloadText(filename, code)">{{ t('common.download') }}</button>
        <button type="button" class="copy-btn small" data-testid="copy" @click="copy">{{ copied ? t('common.copied') : t('common.copy') }}</button>
      </span>
    </div>
    <pre :style="{ maxHeight: maxHeight ?? '520px' }"><code>{{ code }}</code></pre>
  </div>
</template>
