import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const ip = '127.0.0.1';
const port = 5173;
const origin = `http://${ip}:${port}`;
const version = JSON.parse(readFileSync('package.json', 'utf8')).version.split('.', 2).join('.');
const platform = process.platform === 'win32' ? 'windows-amd64.exe' : 'linux-amd64';
const executable = process.env.AGORA_HOST_BINARY || fileURLToPath(
  new URL(`../downloads/agora-host-${version}-${platform}`, import.meta.url),
);
const host = spawn(executable, ['--listen', ip + ':6766', '--origin', origin], {
  env: { ...process.env, AGORA_PARTY_LOCAL_WORDS: '1' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let web;
let stopping = false;
async function stop() {
  stopping = true;
  if (host.exitCode === null && !host.killed) host.kill();
  await web?.close();
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
host.once('error', error => {
  console.error(error.message);
  process.exitCode = 1;
});
host.once('close', () => {
  if (!stopping) process.exitCode = 1;
  void stop();
});

try {
  for await (const line of createInterface({ input: host.stdout })) {
    console.log(line);
    const pin = /^Host fingerprint: (\S+)$/.exec(line)?.[1];
    if (!pin) continue;
    web = await createServer({
      server: { host: ip, port, strictPort: true, cors: false },
      define: { 'import.meta.env.VITE_PARTY_PIN': JSON.stringify(pin) },
      plugins: [{
        name: 'agora-party-files',
        configureServer(server) {
          // Use the checked-in runtime even on a fresh checkout without a Go toolchain.
          const files = {
            'crypto/wasm_exec.js': 'text/javascript',
            'crypto/agora.wasm': 'application/wasm',
            ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`party/words/${i}.json`, 'application/json'])),
            'party/counter.html': 'text/html; charset=utf-8',
            'party/agora-party.d.ts': 'text/plain; charset=utf-8',
            'party/README.md': 'text/plain; charset=utf-8',
          };
          for (const [file, type] of Object.entries(files)) {
            server.middlewares.use('/agora/' + file, (_req, res) => {
              res.setHeader('Content-Type', type);
              res.end(readFileSync(file));
            });
          }
        },
      }],
    });
    if (stopping) { await stop(); break; }
    await web.listen();
    console.log(`Play: ${origin}/agora/?play\nSketch & Guess: ${origin}/agora/?play=draw\nLibrary: ${origin}/agora/?play=library`);
  }
} catch (error) {
  await stop();
  throw error;
}
