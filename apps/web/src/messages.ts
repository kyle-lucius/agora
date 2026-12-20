import { allMentionID, utf8, type Mention, type Message, type Pat, type Reaction, type ReactionEmoji, type ReactionEvent, type State } from './protocol.ts';
import { findMessageLinks } from './message-links.ts';

export type Quote = { author: string; text: string };
export type ReplyTarget = { id: string; quote: Quote };
export type CachedMessage = Message & { quote?: Quote; reactions?: Partial<Record<ReactionEmoji, Reaction>> };
export type ChatEntry = CachedMessage | Pat;
export type Unread = { count: number; mentioned: boolean };

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

// Only collapse the byline when both messages have the same visible identity.
export function continuesGroup(previous: ChatEntry | undefined, message: Message): boolean {
  if (previous?.type !== 'message' || previous.sender.id !== message.sender.id ||
      previous.sender_role !== message.sender_role || previous.sender_title?.text !== message.sender_title?.text ||
      previous.sender_title?.color !== message.sender_title?.color || previous.channel !== message.channel ||
      message.queued || message.reply_to || message.mentions?.some(mention => mention.id === allMentionID)) return false;
  const elapsed = Date.parse(message.time) - Date.parse(previous.time);
  return elapsed >= 0 && elapsed < 5 * 60_000;
}

export function quoteMessage(message: Message): Quote {
  const line = message.text?.replace(/[\p{White_Space}\uFEFF]+/gu, ' ').trim() || message.attachment?.name || message.shared_channel?.name || '';
  let count = 0;
  for (const { index } of segmenter.segment(line)) {
    if (count++ === 48) return { author: message.sender.name, text: line.slice(0, index) + '…' };
  }
  return { author: message.sender.name, text: line };
}

export function appendMessage(messages: ChatEntry[], message: Message | Pat): ChatEntry[] {
  const recent = messages.slice(-299);
  if (message.type === 'message' && message.reply_to) {
    const original = messages.find(item => item.type === 'message' && item.id === message.reply_to);
    if (original?.type === 'message') return [...recent, { ...message, quote: quoteMessage(original) }];
  }
  return [...recent, message];
}

const attachmentCacheLimit = 32 * 1024 * 1024;

export function cacheMessage(cache: Map<string, ChatEntry[]>, message: Message | Pat) {
  const next = new Map(cache).set(message.channel, appendMessage(cache.get(message.channel) ?? [], message));
  if (message.type !== 'message' || !message.attachment?.blob) return next;
  let remaining = attachmentCacheLimit;
  const files = [...next.values()].flat().filter((item): item is CachedMessage => item.type === 'message' && Boolean(item.attachment?.blob))
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  const evicted = new Set<string>();
  for (const item of files) {
    const size = item.attachment!.size;
    if (size <= remaining) remaining -= size;
    else {
      remaining = 0;
      evicted.add(item.id);
    }
  }
  for (const [channel, messages] of next) {
    if (messages.some(item => evicted.has(item.id))) {
      next.set(channel, messages.map(item => item.type === 'message' && evicted.has(item.id)
        ? { ...item, attachment: { ...item.attachment!, blob: undefined } } : item));
    }
  }
  return next;
}

export function updateReactions(messages: ChatEntry[], event: ReactionEvent): ChatEntry[] {
  const index = messages.findIndex(message => message.id === event.id);
  if (index === -1) return messages;
  const message = messages[index];
  if (message.type !== 'message') return messages;
  const reactions = { ...message.reactions };
  const { emoji, count } = event.reaction;
  if (count > 0) reactions[emoji] = event.reaction;
  else delete reactions[emoji];
  const updated = messages.slice();
  updated[index] = { ...message, reactions };
  return updated;
}

export function appendUnread(unread: Map<string, Unread>, message: Message | Pat, state: State, foreground: boolean) {
  if (message.sender.id === state.self) return unread;
  if (foreground && message.channel === state.channel) return unread;
  if (message.type === 'pat' && message.target.id !== state.self) return unread;
  const previous = unread.get(message.channel);
  return new Map(unread).set(message.channel, {
    count: (previous?.count ?? 0) + 1,
    mentioned: message.type === 'pat' || Boolean(previous?.mentioned ||
      message.mentions?.some(mention => mention.id === state.self || mention.id === allMentionID)),
  });
}

// Draft offsets follow the input's UTF-16 selection. The wire uses UTF-8 bytes.
export function wireMentions(text: string, mentions: Mention[]): Mention[] {
  return mentions.map(({ id, start, end }) => ({
    id, start: utf8.encode(text.slice(0, start)).length, end: utf8.encode(text.slice(0, end)).length,
  }));
}

export function textMentions(text: string, mentions: Mention[]): Mention[] {
  const bytes = utf8.encode(text);
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  let textEnd = 0;
  let byteEnd = 0;
  return mentions.map(mention => {
    const start = textEnd + decoder.decode(bytes.subarray(byteEnd, mention.start)).length;
    textEnd = start + decoder.decode(bytes.subarray(mention.start, mention.end)).length;
    byteEnd = mention.end;
    return { id: mention.id, start, end: textEnd };
  });
}

export function withAllMentions(text: string, mentions: Mention[]): Mention[] {
  if (!text.includes('@All')) return mentions;
  const reserved = [...mentions, ...findMessageLinks(text)];
  const everyone: Mention[] = [];
  for (const { index: start } of text.matchAll(/(?<![\p{Script=Latin}\p{N}\p{M}_@＠])@All(?![\p{Script=Latin}\p{N}\p{M}_])/gu)) {
    const end = start + '@All'.length;
    if (!reserved.some(range => range.start < end && range.end > start)) {
      everyone.push({ id: allMentionID, start, end });
    }
  }
  return [...mentions, ...everyone].sort((a, b) => a.start - b.start);
}

export function updateMentions(before: string, after: string, mentions: Mention[], caret: number): Mention[] {
  if (before === after || !mentions.length) return mentions;
  // Anchor the unchanged suffix at the new caret so repeated text around
  // the edit doesn't move a mention onto a different occurrence.
  let oldEnd = before.length;
  let newEnd = after.length;
  while (oldEnd > 0 && newEnd > caret && before[oldEnd - 1] === after[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  let start = 0;
  while (start < oldEnd && start < newEnd && before[start] === after[start]) start++;
  const shift = after.length - before.length;
  return mentions.flatMap(mention => {
    if (mention.end <= start) return [mention];
    if (mention.start >= oldEnd) return [{ ...mention, start: mention.start + shift, end: mention.end + shift }];
    return [];
  });
}
