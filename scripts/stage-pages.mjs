import { copyFile, cp, mkdir } from 'node:fs/promises';

const fontLicenses = 'dist/web-assets/font-licenses';
await mkdir(fontLicenses, { recursive: true });
for (const font of ['noto-sans', 'noto-sans-sc', 'noto-sans-hk', 'noto-sans-mono']) {
  await copyFile(`node_modules/@fontsource-variable/${font}/LICENSE`, `${fontLicenses}/${font}.txt`);
}
await copyFile('apps/web/src/fonts/Cglish-OFL.txt', `${fontLicenses}/Cglish.txt`);
await copyFile('node_modules/katex/LICENSE', `${fontLicenses}/KaTeX.txt`);

// The existing Pages source is the repository root.
await mkdir('host', { recursive: true });
await copyFile('dist/index.html', 'index.html');
await copyFile('dist/host/index.html', 'host/index.html');
await cp('dist/web-assets', 'web-assets', { recursive: true });
await cp('dist/crypto', 'crypto', { recursive: true });
await cp('dist/icons', 'icons', { recursive: true });
await cp('party', 'dist/party', { recursive: true });
await cp('downloads', 'dist/downloads', { recursive: true });
