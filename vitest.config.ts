import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  test: {
    include: ['packages/**/test/**/*.test.ts', 'apps/web/src/**/*.test.ts'],
    environment: 'node',
  },
});
