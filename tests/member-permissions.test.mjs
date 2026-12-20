import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memberPermissions } from '../apps/web/src/member-permissions.ts';

const members = [
  { id: 'owner' }, { id: 'admin', admin: true }, { id: 'staff', admin: true },
  { id: 'user' }, { id: 'muted', muted: true },
];

function actions(self, target, channel = { id: 'group', owner: 'owner' }) {
  const allowed = memberPermissions({ self, channel: channel.id, channels: [channel], members }, target);
  return Object.keys(allowed).filter(key => allowed[key]);
}

test('the owner can manage other members but only set a title for themselves', () => {
  assert.deepEqual(actions('owner', 'owner'), ['edit_title']);
  assert.deepEqual(actions('owner', 'admin'), ['edit_title', 'revoke_admin', 'transfer_owner', 'mute', 'kick', 'ban']);
  assert.deepEqual(actions('owner', 'muted'), ['edit_title', 'grant_admin', 'transfer_owner', 'unmute', 'kick', 'ban']);
  assert.deepEqual(actions('owner', 'departed'), []);
});

test('admins cannot moderate each other or change the owner', () => {
  assert.deepEqual(actions('admin', 'admin'), ['edit_title']);
  assert.deepEqual(actions('admin', 'staff'), ['edit_title']);
  assert.deepEqual(actions('admin', 'user'), ['edit_title', 'mute', 'kick']);
  assert.deepEqual(actions('admin', 'owner'), []);
  assert.deepEqual(actions('user', 'admin'), []);
});

test('Skirmish permits titles and kicking others, while Hub and DMs have no moderation', () => {
  assert.deepEqual(actions('user', 'user', { id: 'skirmish' }), ['edit_title']);
  assert.deepEqual(actions('user', 'owner', { id: 'skirmish' }), ['edit_title', 'kick']);
  assert.deepEqual(actions('user', 'owner', { id: 'lobby' }), []);
  assert.deepEqual(actions('user', 'owner', { id: 'dm', direct_peer: members[0] }), []);
});
