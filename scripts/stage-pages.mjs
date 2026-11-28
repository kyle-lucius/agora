import { copyFile, cp, mkdir } from 'node:fs/promises';

// The existing Pages source is the repository root.
await mkdir('host', { recursive: true });
await copyFile('dist/index.html', 'index.html');
await copyFile('dist/host/index.html', 'host/index.html');
await cp('dist/web-assets', 'web-assets', { recursive: true });
await cp('dist/crypto', 'crypto', { recursive: true });
await cp('downloads', 'dist/downloads', { recursive: true });
