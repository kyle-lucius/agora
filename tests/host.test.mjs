import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { promisify } from 'node:util';

import { attachmentChunkLimit, attachmentLimit, channelProtocol } from '../apps/web/src/protocol.ts';

const utf8 = new TextEncoder();
const decode = new TextDecoder('utf-8', { fatal: true });
const run = promisify(execFile);
const webVersion = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  .version.split('.').slice(0, 2).join('.');

test('browser WASM interoperates with Agora Host channel protocol', { timeout: 60_000 }, async t => {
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

  let binary = process.env.AGORA_HOST_BINARY;
  let buildDirectory;
  let host;
  let exited;
  const terminal = [];
  t.after(async () => {
    if (host?.pid) {
      if (host.exitCode === null && host.signalCode === null) host.kill();
      await exited;
    }
    if (buildDirectory) await rm(buildDirectory, { recursive: true, force: true });
  });
  if (!binary) {
    buildDirectory = await mkdtemp(join(tmpdir(), 'agora-host-test-'));
    binary = join(buildDirectory, process.platform === 'win32' ? 'agora-host.exe' : 'agora-host');
    await run('go', ['build', '-o', binary, './cmd/agora-host'], {
      cwd: new URL('../../agora-host/', import.meta.url), timeout: 40_000,
    });
  }
  host = spawn(binary, ['--listen', '127.0.0.1:0']);
  const signal = AbortSignal.timeout(15_000);
  exited = once(host, 'close');
  void exited.catch(() => {});
  host.stdout.setEncoding('utf8').on('data', chunk => terminal.push(chunk));
  host.stderr.setEncoding('utf8').on('data', chunk => terminal.push(chunk));
  const lines = createInterface({ input: host.stdout });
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
    const send = value => socket.send(crypto('encrypt', utf8.encode(JSON.stringify(value))));
    const read = async () => JSON.parse(decode.decode(crypto('decrypt', await frame())));
    send({ type: 'version' });
    assert.deepEqual(await read(), { type: 'version', version: webVersion, protocol: channelProtocol });
    crypto('derive', name, utf8.encode('local test passcode only'));
    send({ type: 'hello', protocol: channelProtocol, ...crypto('proof', '') });
    return { crypto, socket, send, read };
  }

  const nova = await connect('Nova', true);
  const first = await nova.read();
  assert.equal(first.protocol, channelProtocol);
  assert.equal(first.channel, 'lobby');
  assert.match(first.members[0].word, /^[A-Z2-7]{4}-[A-Z2-7]{4}$/);
  const lin = await connect('Lin');
  assert.equal((await nova.read()).members.length, 2);
  const linState = await lin.read();
  assert.equal(linState.members.length, 2);
  // The second player keeps the same server instance after the creator leaves.
  const html = Buffer.from('<script type="application/agora-server">let n=0;server.on("ping",p=>server.broadcast("pong",++n))</script>' + ' '.repeat(47000));
  nova.send({type:'party_upload', name:'Counter', limit:2, offset:html.length});
  for(let offset=0;offset<html.length;offset+=attachmentChunkLimit){
    assert.equal((await nova.read()).party,offset);
    nova.send({type:'party_chunk', offset, data:html.subarray(offset,offset+attachmentChunkLimit).toString('base64')});
  }
  const [game] = (await nova.read()).party.mine;
  lin.send({type:'party_remove',target:game});
  assert.equal((await lin.read()).type,'party_error');
  nova.send({type:'party_open', target:game});
  const room = (await nova.read()).party.room;
  lin.send({type:'party_join', target:room.id});
  const joinedRoom=(await lin.read()).party;
  assert.equal(joinedRoom.room.players.length,2);
  assert.notEqual(joinedRoom.self,linState.self);
  assert.equal((await nova.read()).party.room.players.length,2);
  const fileParts=[];
  for(let offset=0;offset<html.length;offset+=attachmentChunkLimit){
    lin.send({type:'party_get',target:room.id,offset});
    fileParts.push(Buffer.from((await lin.read()).data,'base64'));
  }
  assert.deepEqual(Buffer.concat(fileParts),html);
  nova.send({type:'party_input',target:room.id,name:'ping',payload:true});
  for(const client of [nova,lin])assert.equal((await client.read()).party.packets[0].data,1);
  nova.send({type:'party_remove',target:game});
  assert.deepEqual((await nova.read()).party.mine,[]);
  nova.send({type:'party_leave'});
  assert.equal((await nova.read()).type,'party_left');
  assert.equal((await lin.read()).party.room.players[0].id,joinedRoom.self);
  lin.send({type:'party_input',target:room.id,name:'ping',payload:true});
  assert.equal((await lin.read()).party.packets[0].data,2);
  lin.send({type:'party_leave'});
  assert.equal((await lin.read()).type,'party_left');
  nova.send({type:'party_list'});
  assert.deepEqual((await nova.read()).party.rooms,[]);

  const upload = { type: 'attachment_start' , channel: 'lobby', request_id: 21, text: '',
    attachment: { name: 'notes.txt', size: attachmentLimit + 1 } };
  nova.send(upload);
  assert.deepEqual(await nova.read(), { type: 'error', code: 'attachment_too_large', request_id: 21 });
  nova.send({ ...upload, type: 'message' });
  assert.equal((await nova.read()).code, 'invalid_attachment');
  const bytesToSend = Buffer.alloc(attachmentChunkLimit + 7, 0x61);
  const file = { name: 'notes.txt', size: bytesToSend.length };
  nova.send({ ...upload, attachment: file });
  assert.deepEqual(await nova.read(), { type: 'attachment_ready', request_id: 21 });
  nova.send({ type: 'attachment_commit', request_id: 21 });
  assert.deepEqual(await nova.read(), { type: 'error', code: 'invalid_attachment', request_id: 21 });
  nova.send({ ...upload, attachment: file, text: '**附件**', markdown: true });
  assert.deepEqual(await nova.read(), { type: 'error', code: 'invalid_attachment', request_id: 21 });
  nova.send({ ...upload, attachment: file, text: '附件' });
  assert.equal((await nova.read()).type, 'attachment_ready');
  for (let offset = 0; offset < bytesToSend.length; offset += attachmentChunkLimit) {
    const data = bytesToSend.subarray(offset, offset + attachmentChunkLimit).toString('base64');
    nova.send({ type: 'attachment_chunk', data, request_id: 21 });
    assert.equal((await nova.read()).type, 'attachment_ready');
  }
  nova.send({ type: 'attachment_commit', request_id: 21 });
  for (const client of [nova, lin]) {
    const chunks = [await client.read(), await client.read()];
    assert.ok(chunks.every(part => part.type === 'attachment_chunk'));
    assert.deepEqual(Buffer.concat(chunks.map(part => Buffer.from(part.data, 'base64'))), bytesToSend);
    const delivery = await client.read();
    assert.equal(delivery.type, 'message');
    assert.equal(delivery.markdown, undefined);
    assert.equal(delivery.text, '附件');
    assert.deepEqual(delivery.attachment, file);
    assert.equal(delivery.request_id, client === nova ? 21 : undefined);
  }
  nova.send({ type: 'create', name: '小组', description: 'x'.repeat(161), password: 'test-room' });
  assert.equal((await nova.read()).code, 'invalid_channel_description');
  nova.send({ type: 'create', name: '小组', description: '  项目讨论  ', password: 'test-room', request_id: 1 });
  const group = await nova.read();
  assert.equal(group.request_id, 1);
  assert.deepEqual(group.channels.map(channel => channel.id), ['lobby', 'skirmish', group.channel]);
  assert.equal(group.channels[2].owner, first.self);
  lin.send({ type: 'discover', request_id: 2 });
  const publicDiscovery = await lin.read();
  assert.equal(publicDiscovery.type, 'discovery');
  assert.equal(publicDiscovery.request_id, 2);
  assert.equal(publicDiscovery.channels, undefined);
  assert.deepEqual(publicDiscovery.users.map(user => user.id).sort(), [first.self, linState.self].sort());
  lin.send({ type: 'discover', include_private: true, request_id: 3 });
  const discovery = await lin.read();
  assert.equal(discovery.request_id, 3);
  const groupListing = discovery.channels.find(channel => channel.id === group.channel);
  assert.equal(groupListing.description, '项目讨论');
  assert.equal(groupListing.locked, true);
  assert.equal('password' in groupListing, false);
  assert.equal('owner' in groupListing, false);
  assert.notEqual(group.channel, 'lobby');
  lin.send({ type: 'subscribe', channel: group.channel, password: 'wrong', request_id: 4 });
  assert.deepEqual(await lin.read(), { type: 'error', request_id: 4, code: 'wrong_password' });
  lin.send({ type: 'subscribe', channel: group.channel, password: 'test-room' });
  assert.equal((await nova.read()).members.length, 2);
  assert.equal((await lin.read()).channel, group.channel);
  lin.send({ type: 'update_channel', channel: group.channel, name: 'Forbidden' });
  assert.equal((await lin.read()).code, 'owner_required');
  lin.send({ type: 'select', channel: 'lobby', request_id: 5 });
  assert.equal((await lin.read()).channel, 'lobby');
  nova.send({ type: 'message', channel: group.channel, text: '你好，Lin！' });
  const original = await nova.read();
  assert.equal(original.text, '你好，Lin！');
  assert.equal(original.markdown, undefined);
  assert.equal((await lin.read()).id, original.id);
  const react = { type: 'react', channel: group.channel, message_id: original.id, emoji: '👍', active: true, request_id: 15 };
  lin.send(react);
  assert.deepEqual((await nova.read()).reaction, {
    emoji: '👍', count: 1, own: false, people: [{ name: 'Lin', word: linState.members.find(member => member.id === linState.self).word }],
  });
  assert.deepEqual(await lin.read(), {
    type: 'reaction', channel: group.channel, id: original.id, request_id: 15,
    reaction: { emoji: '👍', count: 1, own: true },
  });
  lin.send(react);
  assert.equal((await lin.read()).reaction.count, 1);
  nova.send({ ...react, emoji: '🎉' });
  assert.equal((await nova.read()).reaction.own, true);
  assert.deepEqual((await lin.read()).reaction, { emoji: '🎉', count: 1, own: false });
  lin.send({ ...react, active: false });
  assert.deepEqual((await nova.read()).reaction, { emoji: '👍', count: 0, own: false });
  assert.equal((await lin.read()).reaction.own, false);
  const mention = { id: linState.self, start: utf8.encode('好，').length, end: utf8.encode('好，@Lin').length };
  const reply = { type: 'message', channel: group.channel, text: '好，@Lin', reply_to: original.id, mentions: [mention], request_id: 6, markdown: true };
  nova.send({ ...reply, reply_to: 'lobby:1' });
  assert.equal((await nova.read()).code, 'invalid_reply');
  nova.send({ ...reply, mentions: [{ ...mention, start: 1 }] });
  assert.equal((await nova.read()).code, 'invalid_mention');
  nova.send(reply);
  const acknowledgment = await nova.read();
  const delivered = await lin.read();
  assert.equal(acknowledgment.request_id, 6);
  assert.equal(delivered.request_id, undefined);
  assert.equal(delivered.id, acknowledgment.id);
  assert.notEqual(delivered.id, original.id);
  assert.equal(delivered.text, '@Nova 好，@Lin');
  assert.equal(delivered.markdown, true);
  assert.equal(delivered.reply_to, original.id);
  assert.deepEqual(delivered.mentions, [
    { id: first.self, start: 0, end: utf8.encode('@Nova').length },
    { ...mention, start: mention.start + utf8.encode('@Nova ').length, end: mention.end + utf8.encode('@Nova ').length },
  ]);
  assert.equal(delivered.quote, undefined);
  lin.send({ type: 'message', channel: group.channel, text: '收到', reply_to: original.id });
  const addressed = await nova.read();
  assert.equal(addressed.text, '@Nova 收到');
  assert.deepEqual(addressed.mentions, [{ id: first.self, start: 0, end: utf8.encode('@Nova').length }]);
  assert.equal((await lin.read()).id, addressed.id);
  nova.send({ type: 'update_channel', channel: group.channel, name: '新小组', password_change: true, password: 'new-room', reset_members: true });
  const updated = await nova.read();
  assert.equal(updated.channels[2].name, '新小组');
  assert.equal(updated.notices, undefined);
  const reset = await lin.read();
  assert.deepEqual(reset.channels.map(channel => channel.id), ['lobby', 'skirmish']);
  const notice = code => [{ channel: group.channel, name: '新小组', code }];
  assert.deepEqual(reset.notices, notice('password_reset'));
  lin.send(react);
  assert.equal((await lin.read()).code, 'not_subscribed');
  lin.send({ type: 'subscribe', channel: group.channel, password: 'new-room' });
  assert.equal((await nova.read()).members.length, 2);
  const subscribed = await lin.read();
  assert.equal(subscribed.channel, group.channel);
  assert.equal(subscribed.notices, undefined);
  lin.send(react);
  assert.equal((await lin.read()).code, 'reaction_unavailable');
  lin.send(reply);
  assert.equal((await lin.read()).code, 'reply_unavailable');
  const third = await connect('Sam');
  await third.read();
  await nova.read();
  await lin.read();
  third.send({ type: 'subscribe', channel: group.channel, password: 'new-room' });
  assert.equal((await nova.read()).members.length, 3);
  assert.equal((await lin.read()).members.length, 3);
  assert.equal((await third.read()).members.length, 3);
  lin.send({ type: 'select', channel: 'lobby' });
  assert.equal((await lin.read()).channel, 'lobby');
  const stickers = [{ glyph: 9, x: 50, y: 50, angle: 0, size: 55 }, { glyph: 19, x: 65, y: 28, angle: 15, size: 30 }];
  const prank = { type: 'prank', request_id: 75, channel: group.channel, target: linState.self, stickers, text: 'Surprise!' };
  nova.send(prank);
  assert.deepEqual(await nova.read(), { type: 'prank_sent', request_id: 75 });
  const overlay = await lin.read();
  assert.equal(overlay.type, 'prank');
  assert.equal(overlay.sender.id, first.self);
  assert.deepEqual(overlay.stickers, stickers);
  assert.equal(overlay.text, prank.text);
  nova.send(prank);
  assert.equal((await nova.read()).code, 'prank_rate_limited');
  const pat = { type: 'pat', channel: group.channel, target: linState.self, request_id: 22 };
  nova.send(pat);
  const sentPat = await nova.read();
  const switchedByPat = await lin.read();
  assert.equal(switchedByPat.type, 'state');
  assert.equal(switchedByPat.channel, group.channel);
  assert.equal(switchedByPat.members.length, 3);
  const receivedPat = await lin.read();
  assert.equal(sentPat.type, 'pat');
  assert.equal(sentPat.sender.id, first.self);
  assert.equal(sentPat.target.id, linState.self);
  assert.equal(sentPat.channel, group.channel);
  const { request_id: requestID, ...patForRecipient } = sentPat;
  assert.equal(requestID, 22);
  assert.deepEqual(receivedPat, patForRecipient);
  nova.send(pat);
  assert.equal((await nova.read()).code, 'pat_rate_limited');
  third.send({ type: 'discover', request_id: 23 });
  assert.equal((await third.read()).type, 'discovery');
  nova.send({ type: 'ban', channel: group.channel, target: linState.self });
  const banned = await lin.read();
  assert.equal(banned.channel, 'lobby');
  assert.deepEqual(banned.notices, notice('banned'));
  assert.equal((await nova.read()).notices, undefined);
  assert.equal((await third.read()).notices, undefined);
  nova.send(reply);
  assert.deepEqual(await nova.read(), { type: 'error', code: 'mention_unavailable', request_id: 6 });
  nova.send({ type: 'unban', channel: group.channel, target: linState.self });
  assert.equal((await nova.read()).notices, undefined);
  assert.deepEqual((await lin.read()).notices, notice('unbanned'));
  lin.send({ type: 'subscribe', channel: group.channel, password: 'new-room' });
  await nova.read();
  await third.read();
  assert.equal((await lin.read()).channel, group.channel);
  nova.send({ type: 'kick', channel: group.channel, target: linState.self });
  assert.equal((await nova.read()).notices, undefined);
  assert.equal((await third.read()).notices, undefined);
  assert.deepEqual((await lin.read()).notices, notice('kicked'));
  third.send({ type: 'leave', channel: group.channel });
  assert.equal((await third.read()).notices, undefined);
  const closed = await nova.read();
  assert.equal(closed.channel, 'lobby');
  assert.deepEqual(closed.notices, notice('channel_closed'));
  const replacement = await connect('Nova');
  const { code, protocol, challenge } = await replacement.read();
  assert.equal(code, 'identity_in_use');
  assert.equal(protocol, channelProtocol);
  const oldClosed = once(nova.socket, 'close', { signal });
  replacement.send({ type: 'takeover', challenge, ...replacement.crypto('proof', challenge) });
  const after = await replacement.read();
  assert.equal(after.self, first.self);
  assert.equal(after.channel, 'lobby');
  await oldClosed;
  host.kill();
  await exited;
  assert.doesNotMatch(terminal.join(''), /Created channel|小组|test-room|new-room/);
});
