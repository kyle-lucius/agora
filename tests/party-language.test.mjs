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
