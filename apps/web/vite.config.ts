import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

// GitHub Pages serves the site under /<repo>/ — CI sets VITE_BASE=/CloudLab-KubeOVN/
export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  plugins: [vue()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    host: '127.0.0.1',
    fs: { allow: [repoRoot] },
    // dev only: forward /api to a locally running cloudlab-api (loopback)
    proxy: { '/api': { target: process.env.CLOUDLAB_API ?? 'http://127.0.0.1:8787', changeOrigin: false } },
  },
  preview: { host: '127.0.0.1' },
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: {
          vue: ['vue', 'vue-router', 'pinia', 'vue-i18n'],
          flow: ['@vue-flow/core', '@vue-flow/background', '@vue-flow/controls', '@vue-flow/minimap'],
        },
      },
    },
  },
});
