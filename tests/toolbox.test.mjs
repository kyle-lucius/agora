import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tabsReducer, toastFor } from '../apps/web/src/toolbox/model.ts';
import { appendUnread } from '../apps/web/src/messages.ts';
import { allMentionID } from '../apps/web/src/protocol.ts';
import { calculate, initial, clockText } from '../apps/web/src/toolbox/calculation.ts';

const open = id => ({ type: 'open', tab: { id, tool: 'countdown' } });
test('duplicate tools have independent names, positions and active state', () => {
  let state = ['a','b','c'].map(open).reduce(tabsReducer, { items: [] });
  const first = state.items[0];
  state = tabsReducer(state, { type: 'move', id: 'a', to: 'c' });
  assert.deepEqual(state.items.map(tab => tab.id), ['b','c','a']);
  assert.equal(state.active, 'c');
  state = tabsReducer(state, { type: 'rename', id: 'b', title: '  Tea  ' });
  assert.equal(state.items[0].title, 'Tea');
  assert.equal(state.items[2], first);
  state = tabsReducer(state, { type: 'close', id: 'c' });
  assert.equal(state.active, 'a');
  state = tabsReducer(state, { type: 'close', id: 'a' });
  assert.equal(state.active, 'b');
  assert.equal(tabsReducer(state, { type: 'close', id: 'b' }).active, undefined);
});

test('Toolbox caps the Dock at nine tabs and resets it on disconnect', () => {
  const state = Array.from({length: 10}, (_, i) => open(String(i))).reduce(tabsReducer, { items: [] });
  assert.equal(state.items.length, 9);
  assert.equal(state.active, '8');
  const only = tabsReducer(state, { type: 'only', id: '1' });
  assert.deepEqual(only, { items: [state.items[1]], active: '1' });
  assert.deepEqual(tabsReducer(only, { type: 'reset' }), { items: [] });
});

const sender = { id: 'other', name: 'Mira' };
const self = { id: 'self', name: 'Lin' };
const state = { self: self.id, channel: 'hub', channels: [{ id: 'hub' }, { id: 'dm', direct_peer: sender }] };
const message = { type: 'message', id: '42', channel: 'hub', sender, text: 'hi' };
const direct = { ...message, channel: 'dm' };
const mentions = [{ id: self.id }];
test('Toolbox shows a single direct reply notice and preserves mention unread state', () => {
  const reply = { ...direct, mentions, reply_to: '41', text: '  hi\n  there  ' };
  assert.equal(toastFor(reply, state).kind, 'direct');
  assert.equal(toastFor(reply, state).excerpt, 'hi there');
  assert.deepEqual(appendUnread(new Map(), reply, state, false).get('dm'), {count: 1, mentioned: true});
  assert.equal(toastFor({ ...direct, attachment: { name: 'notes.pdf' }, text: '' }, state).excerpt, 'notes.pdf');
  assert.equal(toastFor({ ...direct, text: '👩‍💻'.repeat(49) }, state).excerpt, '👩‍💻'.repeat(48) + '…');
  assert.equal(toastFor({ ...direct, sender: self }, state), undefined);
});

test('Toolbox channel notifications respect mentions, pokes, and event privacy', () => {
  assert.equal(toastFor(message, state), undefined);
  assert.equal(appendUnread(new Map(), message, state, false).get('hub').count, 1);
  assert.equal(toastFor({ ...message, channel: 'gone', mentions }, state), undefined);
  for (const id of [self.id, allMentionID]) {
    const notice = toastFor({ ...message, mentions: [{ id }] }, state);
    assert.equal(notice.kind, 'mention');
    assert.notEqual(notice.id, toastFor(direct, state).id);
  }
  const poke = { ...message, type: 'pat', target: self };
  assert.equal(toastFor(poke, state).kind, 'pat');
  assert.equal(toastFor({ ...poke, target: sender }, state), undefined);
  const prank = toastFor({ type: 'prank', sender, text: 'private', stickers: [{}] }, state);
  assert.deepEqual(prank, { id: prank.id, sender, kind: 'prank' });
});

test('calculator handles decimals, chained operations, reset and division by zero', () => {
  const input = keys => Array.from(keys).reduce(calculate, initial);
  assert.equal(input('0.1+0.2=').value, '0.3');
  assert.equal(input('6×7−2=').value, '40');
  assert.equal(input('1..5±×2=').value, '-3');
  assert.equal(input('50%').value, '0.5');
  assert.equal(input('40×25%=').value, '10');
  assert.equal(input('9÷0=').value, 'Error');
  assert.equal(input('9÷0=3+1=').value, '4');
  assert.equal(input('4+×3=').value, '12');
  assert.equal(input('13⌫2=').value, '12');
  assert.deepEqual(calculate(input('123+'), 'AC'), initial);
});

test('clocks pad fields, clamp overdue timers and roll over hours', () => {
  assert.equal(clockText(-1), '00:00:00');
  assert.equal(clockText(59999), '00:00:59');
  assert.equal(clockText(3600000), '01:00:00');
  assert.equal(clockText(25 * 3600000 + 61000), '25:01:01');
});
