import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import App from './App.vue';
import { router } from './router';
import { messages } from './i18n/messages';
import { useSettingsStore } from './stores/settings';
import { useTopologyStore } from './stores/topology';
import { useLearningStore } from './stores/learning';
import './styles/main.css';
import '@vue-flow/core/dist/style.css';
import '@vue-flow/core/dist/theme-default.css';
import '@vue-flow/controls/dist/style.css';
import '@vue-flow/minimap/dist/style.css';

const app = createApp(App);
const pinia = createPinia();
app.use(pinia);

const settings = useSettingsStore();
const i18n = createI18n({ legacy: false, locale: settings.locale, fallbackLocale: 'zh', messages });
app.use(i18n);
app.use(router);

void Promise.all([useTopologyStore().load(), useLearningStore().load()]).finally(() => app.mount('#app'));
