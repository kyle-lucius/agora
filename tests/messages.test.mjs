import assert from 'node:assert/strict';
import { test } from 'node:test';
import { continuesGroup, appendMessage, appendUnread, quoteMessage, updateMentions, wireMentions, withAllMentions } from '../apps/web/src/messages.ts';
import { findMessageLinks } from '../apps/web/src/message-links.ts';
import { formatMarkdown } from '../apps/web/src/markdown-editing.ts';
import { isHostOutdated } from '../apps/web/src/protocol.ts';

function message(id, text, fields = {}) {
  return { type: 'message', channel: 'group', sender: { id: 'author', name: 'Ada', word: 'ABCD-EFGH' }, id, text, ...fields };
}

test('the minimum Host version compares major and minor numbers independently', () => {
  assert.equal(isHostOutdated('1.1', '1.2'), true);
  assert.equal(isHostOutdated('1.2', '1.2'), false);
  assert.equal(isHostOutdated('1.10', '1.2'), false);
  assert.equal(isHostOutdated('1.99', '2.0'), true);
  assert.equal(isHostOutdated('2.0', '1.99'), false);
  assert.throws(() => isHostOutdated(undefined, '1.2'), { message: 'protocolError' });
});

test('a message group ends when sender, role, title or context changes', () => {
  const first = message('1', 'One', { time: '2026-01-01T11:00:00Z' });
  const second = message('2', 'Two', { time: '2026-01-01T11:01:00Z' });
  assert.equal(continuesGroup(first, second), true);
  for (const change of [{ sender: { id: 'different' } }, { sender_role: 'owner' }, { sender_title: { text: 'new' } },
    { reply_to: '1' }, { time: '2026-01-01T11:05:00Z' }, { queued: true }, { mentions: [{ id: '@all' }] }]) {
    assert.equal(continuesGroup(first, { ...second, ...change }), false);
  }
  assert.equal(continuesGroup(undefined, second), false);
  assert.equal(continuesGroup({ type: 'pat' }, second), false);
});

test('reply excerpts collapse whitespace and truncate by visible characters', () => {
  assert.deepEqual(quoteMessage(message('1', '  今天\n\n 开会\t 好吗  ')), { author: 'Ada', text: '今天 开会 好吗' });
  const prefix = '中'.repeat(46) + '👨‍👩‍👧‍👦' + 'e\u0301';
  assert.equal(quoteMessage(message('1', prefix)).text, prefix);
  assert.equal(quoteMessage(message('1', prefix + '结束')).text, prefix + '…');
});

test('cached replies keep their excerpt through eviction without providing it to late joiners', () => {
  const original = message('1', '原文');
  const reply = message('2', '回复', { reply_to: '1' });
  assert.equal(appendMessage([], reply)[0].quote, undefined);
  let cache = appendMessage([original], reply);
  for (let id = 3; id <= 301; id++) cache = appendMessage(cache, message(String(id), 'new'));
  assert.equal(cache.length, 300);
  assert.equal(cache[0].id, reply.id);
  assert.equal(cache[0].quote.text, original.text);
  assert.equal(cache.some(item => item.id === original.id), false);
});

test('editing a mention detaches its identity and unrelated edits preserve its byte range', () => {
  const bound = [{ id: 'member-2', start: 0, end: 3 }];
  const moved = updateMentions('@同名 @同名', '@同名 @同名 @同名', bound, 4);
  assert.deepEqual(moved, [{ id: 'member-2', start: 4, end: 7 }]);
  assert.deepEqual(wireMentions('@同名 @同名 @同名', moved), [{ id: 'member-2', start: 8, end: 15 }]);
  assert.deepEqual(updateMentions('@同名', '@别名', bound, 2), []);
});

test('unread mentions count only for the addressed identity and off-screen messages', () => {
  const empty = new Map();
  const state = { self: 'member-2', channel: 'group' };
  const called = message('1', '@同名', { mentions: [{ id: 'member-2', start: 0, end: 7 }] });
  assert.equal(appendUnread(empty, called, state, true), empty);
  assert.deepEqual(appendUnread(empty, called, state, false).get('group'), { count: 1, mentioned: true });
  const own = { ...called, sender: { id: state.self } };
  assert.equal(appendUnread(empty, own, state, false), empty);
  assert.deepEqual(appendUnread(empty, called, { self: 'member-1', channel: 'lobby' }, true).get('group'),
    { count: 1, mentioned: false });
});

test('pats mark the addressed channel unread only when the recipient is not viewing it in the foreground', () => {
  const empty = new Map();
  const state = { self: 'member-2', channel: 'group' };
  const pat = { type: 'pat', channel: 'group', sender: { id: 'author' }, target: { id: state.self } };
  assert.equal(appendUnread(empty, pat, state, true), empty);
  assert.deepEqual(appendUnread(empty, pat, state, false).get('group'), { count: 1, mentioned: true });
  assert.deepEqual(appendUnread(empty, pat, { ...state, channel: 'lobby' }, true).get('group'), { count: 1, mentioned: true });
  assert.equal(appendUnread(empty, pat, { ...state, self: 'member-3' }, false), empty);
  assert.equal(appendUnread(empty, pat, { ...state, self: 'author' }, false), empty);
});

test('message links preserve their text and leave enclosing punctuation outside the anchor', () => {
  const text = '🙂 看这里：https://例子.测试/说明。\n然后 (https://example.com/wiki/Agora_(project)?a=1&b=2#intro), 或 www.example.org。';
  assert.deepEqual(findMessageLinks(text).map(({ start, end, href }) => [text.slice(start, end), href]), [
    ['https://例子.测试/说明', 'https://xn--fsqu00a.xn--0zwm56d/%E8%AF%B4%E6%98%8E'],
    ['https://example.com/wiki/Agora_(project)?a=1&b=2#intro', 'https://example.com/wiki/Agora_(project)?a=1&b=2#intro'],
    ['www.example.org', 'https://www.example.org/'],
  ]);
  assert.deepEqual(findMessageLinks('[HTTP://[::1]:6766/]'), [{ start: 1, end: 19, href: 'http://[::1]:6766/' }]);
});

test('message links skip malformed URLs, credentials, other protocols, and email domains', () => {
  const text = 'https:// https:///path https://%invalid https://example.com:99999 https://example.com@other.test '
    + 'www. name@www.example.com javascript:alert(1) data:text/html ftp://www.example.com';
  assert.deepEqual(findMessageLinks(text), []);
});

test('an @All in a URL path does not become a channel-wide mention', () => {
  const text = '资料：https://example.com/@All @All 请查看。';
  const start = text.lastIndexOf('@All');
  assert.deepEqual(withAllMentions(text, []), [{ id: '@all', start, end: start + 4 }]);
});

test('Markdown editor formatting preserves selected mentions and positions the selection', () => {
  const mention = { id: 'recipient', start: 0, end: 3 };
  assert.deepEqual(formatMarkdown('@小林', [mention], 0, 3, 'bold'), {
    text: '**@小林**', mentions: [{ ...mention, start: 2, end: 5 }], selection: [2, 5],
  });
  assert.equal(formatMarkdown('一\n二', [], 0, 3, 'ordered').text, '1. 一\n2. 二');
  const { text, selection } = formatMarkdown('Agora', [], 0, 5, 'link');
  assert.equal(text, '[Agora](https://)');
  assert.equal(text.slice(...selection), 'https://');
});
