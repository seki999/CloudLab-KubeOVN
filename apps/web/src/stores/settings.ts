import { defineStore } from 'pinia';
import { ref, watch } from 'vue';

export type Locale = 'zh' | 'en' | 'ja';
export type Theme = 'dark' | 'light';

const KEY = 'cloudlab.settings.v1';

interface Persisted {
  theme: Theme;
  locale: Locale;
  sidebarCollapsed: boolean;
  /** Phase 5: optional AI tutor endpoint (Ollama / OpenAI-compatible). API keys are NEVER persisted. */
  aiEndpoint: string;
  aiModel: string;
}

function read(): Persisted {
  const def: Persisted = { theme: 'dark', locale: 'zh', sidebarCollapsed: false, aiEndpoint: 'http://127.0.0.1:11434', aiModel: '' };
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (!raw) return def;
    const { theme, locale, sidebarCollapsed, aiEndpoint, aiModel } = { ...def, ...(JSON.parse(raw) as Partial<Persisted>) };
    return { theme, locale, sidebarCollapsed, aiEndpoint, aiModel };
  } catch {
    return def;
  }
}

export function isLoopbackUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) && ['http:', 'https:'].includes(u.protocol);
  } catch {
    return false;
  }
}

export const useSettingsStore = defineStore('settings', () => {
  const s = read();
  const theme = ref<Theme>(s.theme);
  const locale = ref<Locale>(s.locale);
  const sidebarCollapsed = ref(s.sidebarCollapsed);
  const aiEndpoint = ref(s.aiEndpoint);
  const aiModel = ref(s.aiModel);

  watch([theme, locale, sidebarCollapsed, aiEndpoint, aiModel], () => {
    const data: Persisted = {
      theme: theme.value,
      locale: locale.value,
      sidebarCollapsed: sidebarCollapsed.value,
      aiEndpoint: aiEndpoint.value,
      aiModel: aiModel.value,
    };
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch {
      /* ignore */
    }
  });

  watch(
    theme,
    (t) => {
      if (typeof document !== 'undefined') document.documentElement.dataset.theme = t;
    },
    { immediate: true },
  );

  return { theme, locale, sidebarCollapsed, aiEndpoint, aiModel };
});
