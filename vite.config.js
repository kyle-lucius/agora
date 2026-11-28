import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  root: 'apps/web',
  base: '/agora/',
  build: {
    outDir: '../../dist',
    emptyOutDir: true,
    assetsDir: 'web-assets',
    rollupOptions: {
      input: ['apps/web/index.html', 'apps/web/host/index.html'].map(file => resolve(file)),
    },
  },
});
