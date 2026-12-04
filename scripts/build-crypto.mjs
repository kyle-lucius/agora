import { execFile } from 'node:child_process';
import { copyFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

const output = resolve('apps/web/public/crypto');
await mkdir(output, { recursive: true });
const { stdout } = await run('go', ['env', 'GOROOT']);
await run('go', ['build', '-trimpath', '-ldflags=-s -w', '-o', resolve(output, 'agora.wasm'), '.'], {
  cwd: 'apps/web/crypto',
  env: { ...process.env, GOOS: 'js', GOARCH: 'wasm', CGO_ENABLED: '0' },
});
await copyFile(resolve(stdout.trim(), 'lib/wasm/wasm_exec.js'), resolve(output, 'wasm_exec.js'));
