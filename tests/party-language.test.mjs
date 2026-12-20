import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';

test('Party localizes each client without replacing the session or trusting server language events', async () => {
  const window = {}, parent = {}, port = {}, document = {documentElement:{}};
  let init;
  runInNewContext(readFileSync('apps/web/src/party-client.js','utf8'), {
    window, parent, document, addEventListener: (_, fn) => { init = fn }, removeEventListener() {}
  });
  init({source:parent,ports:[port],data:'agora-party'});
  const client = window.AgoraParty.client;
  const send = data => port.onmessage({data});
  const messages = {en:{ready:'Ready {n}'},'zh-CN':{only:'可用'},de:{ready:'Bereit {n}'}};
  const updates=[];
  const off=client.on('languagechange', language=>updates.push(language));
  send({language:'zh-HK'});
  send({room:{players:[{id:'a'}]},self:'a'});
  await client.ready();
  assert.equal(client.language,'zh-HK');
  assert.equal(client.t(messages,'ready',{n:2}),'Ready 2');
  assert.equal(client.t(messages,'only'),'可用');
  assert.equal(client.t(messages,'unknown'),'unknown');
  send({language:'de'});
  send({language:'de'});
  send({now:Date.now(),packets:[{event:'languagechange',data:'en'}]});
  assert.equal(document.documentElement.lang,'de');
  assert.equal(client.t(messages,'ready',{n:0}),'Bereit 0');
  assert.equal(client.self.id,'a');
  off();
  send({language:'en'});
  assert.deepEqual(updates,['de']);
});

test('Party spectators follow a player without host permissions or stale view packets', async () => {
  const window = {}, parent = {}, sent = [], port = { postMessage: msg => sent.push(msg) };
  let init;
  runInNewContext(readFileSync('apps/web/src/party-client.js', 'utf8'), {
    window, parent, addEventListener: (_, fn) => { init = fn }, removeEventListener() {}
  });
  init({ source: parent, ports: [port], data: 'agora-party' });
  const client = window.AgoraParty.client;
  const room = { players: [{ id: 'a' }, { id: 'b' }] };
  const updates = [];
  client.on('viewchange', p => updates.push(p.id));
  client.on('hand', value => updates.push(value));
  const send = data => port.onmessage({ data });
  send({ room, self: 'viewer', watching: 'a' });
  await client.ready();
  assert.equal(client.self.id, 'a');
  assert.equal(client.isSpectator, true);
  assert.equal(client.isHost, false);
  client.send('play', 1);
  assert.equal(sent.length, 0);
  send({ room, self: 'viewer', watching: 'b' });
  send({ now: Date.now(), packets: [
    { event: 'hand', target: 'a', view: true, data: 'old' },
    { event: 'hand', target: 'b', view: true, data: 'new' },
    { event: 'viewchange', data: { id: 'a' } },
  ] });
  assert.equal(client.self.id, 'b');
  assert.deepEqual(updates, ['b', 'new']);
});

test('Party switches theme locally without replacing the room or accepting forged theme events', async () => {
  const window = {}, parent = {}, port = {}, root = { dataset: {} };
  let init, sheet;
  const document = {
    documentElement: root,
    createElement: () => ({}),
    head: { prepend(node) { sheet = node; } },
  };
  runInNewContext(readFileSync('apps/web/src/party-client.js', 'utf8'), {
    window, parent, document, addEventListener: (_, fn) => { init = fn }, removeEventListener() {}
  });
  init({ source: parent, ports: [port], data: 'agora-party' });
  const client = window.AgoraParty.client;
  const send = data => port.onmessage({ data });
  const change = (mode, accent) => send({ theme: { mode, accent }, palette: { ink: mode === 'dark' ? 'white' : 'black' } });
  const events = [];
  client.on('themechange', next => events.push([next.mode, next.accent, root.dataset.theme, root.dataset.accent]));
  change('dark', 'blue');
  const room = { players: [{ id: 'a' }] };
  send({ room, self: 'a' });
  await client.ready();
  const initial = sheet;
  assert.equal(client.theme.mode, 'dark');
  assert.ok(Object.isFrozen(client.theme));
  assert.match(sheet.textContent, /color-scheme:dark;--ink:white/);
  change('dark', 'blue');
  change('light', 'blue');
  change('light', 'teal');
  send({ now: Date.now(), packets: [{ event: 'themechange', data: { mode: 'dark' } }] });
  assert.deepEqual(events, [['light', 'blue', 'light', 'blue'], ['light', 'teal', 'light', 'teal']]);
  assert.equal(sheet, initial);
  assert.match(sheet.textContent, /color-scheme:light;--ink:black/);
  assert.equal(client.theme.accent, 'teal');
  assert.equal(client.room, room);
});
