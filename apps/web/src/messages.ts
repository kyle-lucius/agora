import { utf8, type Mention, type Message, type Reaction, type ReactionEmoji, type ReactionEvent, type State } from './protocol.ts';

export type Quote = { author: string; text: string };
export type ReplyTarget = { id: string; quote: Quote };
export type CachedMessage = Message & { quote?: Quote; reactions?: Partial<Record<ReactionEmoji, Reaction>> };
export type Unread = { count: number; mentioned: boolean };

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function quoteMessage(message: Message): Quote {
  const line = message.text.replace(/[\p{White_Space}\uFEFF]+/gu, ' ').trim();
  let count = 0;
  for (const { index } of segmenter.segment(line)) {
    if (count++ === 48) return { author: message.sender.name, text: line.slice(0, index) + '…' };
  }
  return { author: message.sender.name, text: line };
}

export function appendMessage(messages: CachedMessage[], message: Message): CachedMessage[] {
  const original = message.reply_to ? messages.find(item => item.id === message.reply_to) : undefined;
  return [...messages.slice(-299), original ? { ...message, quote: quoteMessage(original) } : message];
}

export function updateReactions(messages: CachedMessage[], event: ReactionEvent): CachedMessage[] {
  const index = messages.findIndex(message => message.id === event.id);
  if (index === -1) return messages;
  const message = messages[index];
  const reactions = { ...message.reactions };
  const { emoji, count } = event.reaction;
  if (count > 0) reactions[emoji] = event.reaction;
  else delete reactions[emoji];
  const updated = messages.slice();
  updated[index] = { ...message, reactions };
  return updated;
}

export function appendUnread(unread: Map<string, Unread>, message: Message, state: State, foreground: boolean) {
  if (message.sender.id === state.self || (foreground && message.channel === state.channel)) return unread;
  const previous = unread.get(message.channel);
  return new Map(unread).set(message.channel, {
    count: (previous?.count ?? 0) + 1,
    mentioned: Boolean(previous?.mentioned || message.mentions?.some(mention => mention.id === state.self)),
  });
}

// Draft offsets follow the input's UTF-16 selection. The wire uses UTF-8 bytes.
export function wireMentions(text: string, mentions: Mention[]): Mention[] {
  return mentions.map(({ id, start, end }) => ({
    id, start: utf8.encode(text.slice(0, start)).length, end: utf8.encode(text.slice(0, end)).length,
  }));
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
