import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { test } from 'node:test';

const utf8 = new TextEncoder();
const decode = new TextDecoder('utf-8', { fatal: true });
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

test('browser WASM interoperates with Agora Host v2', { timeout: 20_000 }, async t => {
  await import('../apps/web/public/crypto/wasm_exec.js');
  const bytes = await readFile(new URL('../apps/web/public/crypto/agora.wasm', import.meta.url));
  async function engine() {
    const go = new globalThis.Go();
    const { instance } = await WebAssembly.instantiate(bytes, go.importObject);
    void go.run(instance);
    const dispatch = globalThis.agoraCrypto;
    return (...args) => {
      const { value, error } = dispatch(...args);
      if (error) throw new Error(error);
      return value;
    };
  }

  const binary = process.env.AGORA_HOST_BINARY ?? `./downloads/agora-host-${version.split('.', 2).join('.')}-linux-amd64`;
  const host = spawn(binary, ['--listen', '127.0.0.1:0']);
  const signal = AbortSignal.timeout(15_000);
  const exited = once(host, 'exit');
  t.after(async () => {
    if (host.exitCode === null && host.signalCode === null && host.pid) host.kill('SIGINT');
    if (host.pid) await exited;
  });
  const lines = createInterface({ input: host.stdout });
  const terminal = createInterface({ input: host.stderr });
  const channelLog = once(terminal, 'line', { signal });
  // Handle early test failure without leaving a pending rejection.
  void channelLog.catch(() => {});
  let address, fingerprint;
  for await (const line of lines) {
    address ??= /^(?:Encrypted chat|Local only): (ws:\/\/.*\/chat)$/.exec(line)?.[1];
    fingerprint ??= /^Host fingerprint: (.*)$/.exec(line)?.[1];
    if (address && fingerprint) break;
  }
  assert.ok(address && fingerprint, 'Host must print its address and fingerprint');
  assert.match(fingerprint, /^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  const pin = fingerprint.replaceAll('-', '');

  async function connect(name, rejectWrongPin = false) {
    const crypto = await engine();
    const socket = new WebSocket(address);
    socket.binaryType = 'arraybuffer';
    t.after(() => socket.close());
    const queue = [];
    const wake = new EventTarget();
    socket.addEventListener('message', ({ data }) => { queue.push(new Uint8Array(data)); wake.dispatchEvent(new Event('data')); });
    async function frame() {
      while (!queue.length) await once(wake, 'data', { signal });
      return queue.shift();
    }
    const key = await frame();
    const wrongPin = (pin[0] === '2' ? '3' : '2') + pin.slice(1);
    if (rejectWrongPin) assert.throws(() => crypto('start', key, wrongPin), /fingerprint_mismatch/);
    socket.send(crypto('start', key, pin));
    crypto('finish', await frame());
    crypto('derive', name, utf8.encode('local test passcode only'));
    const send = value => socket.send(crypto('encrypt', utf8.encode(JSON.stringify(value))));
    const read = async () => JSON.parse(decode.decode(crypto('decrypt', await frame())));
    send({ type: 'hello', ...crypto('proof', '') });
    return { crypto, socket, send, read };
  }

  const nova = await connect('Nova', true);
  const first = await nova.read();
  assert.equal(first.channel, 'lobby');
  assert.match(first.members[0].word, /^[A-Z2-7]{4}-[A-Z2-7]{4}$/);
  const lin = await connect('Lin');
  assert.equal((await nova.read()).members.length, 2);
  assert.equal((await lin.read()).members.length, 2);
  nova.send({ type: 'create', name: '小组', description: 'x'.repeat(161), password: 'test-room' });
  assert.equal((await nova.read()).code, 'invalid_channel_description');
  nova.send({ type: 'create', name: '小组', description: '  项目讨论  ', password: 'test-room' });
  const group = await nova.read();
  const groupListing = (await lin.read()).channels.find(channel => channel.id === group.channel);
  assert.equal(groupListing.description, '项目讨论');
  assert.equal(groupListing.locked, true);
  assert.equal('password' in groupListing, false);
  assert.match((await channelLog)[0], /Created channel "小组" \(channel-\d+\), password: "test-room"/);
  assert.notEqual(group.channel, 'lobby');
  lin.send({ type: 'join', channel: group.channel, password: 'wrong' });
  assert.equal((await lin.read()).code, 'wrong_password');
  lin.send({ type: 'join', channel: group.channel, password: 'test-room' });
  assert.equal((await nova.read()).members.length, 2);
  assert.equal((await lin.read()).channel, group.channel);
  lin.send({ type: 'message', text: '你好，Nova！' });
  assert.equal((await nova.read()).text, '你好，Nova！');
  assert.equal((await lin.read()).text, '你好，Nova！');
  const replacement = await connect('Nova');
  const { code, challenge } = await replacement.read();
  assert.equal(code, 'identity_in_use');
  const oldClosed = once(nova.socket, 'close', { signal });
  replacement.send({ type: 'takeover', challenge, ...replacement.crypto('proof', challenge) });
  const after = await replacement.read();
  assert.equal(after.self, first.self);
  assert.equal(after.channel, 'lobby');
  await oldClosed;
});
