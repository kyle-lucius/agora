import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  root: 'apps/web',
  base: '/agora/',
  define: { __AGORA_VERSION__: JSON.stringify(version.split('.', 2).join('.')) },
  build: {
    outDir: '../../dist',
    emptyOutDir: true,
    assetsDir: 'web-assets',
    rollupOptions: {
      input: ['apps/web/index.html', 'apps/web/host/index.html'].map(file => resolve(file)),
    },
  },
});
