import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { draftFits, utf8, type Member, type Mention, type MessageRequest } from './protocol';
import { updateMentions, wireMentions, type Quote, type ReplyTarget, type CachedMessage } from './messages';
import type { Locale, MessageKey } from './locales';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

function QuoteText({ quote }: { quote: Quote }) {
  return <><strong>{quote.author}</strong><span>{quote.text}</span></>;
}

function messageText(message: CachedMessage, self: string): ReactNode {
  if (!message.mentions?.some(mention => mention.id === self)) return message.text;
  const bytes = utf8.encode(message.text);
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  const parts: ReactNode[] = [];
  let offset = 0;
  for (const mention of message.mentions) {
    if (mention.id !== self) continue;
    parts.push(decoder.decode(bytes.subarray(offset, mention.start)));
    parts.push(<mark key={mention.start}>{decoder.decode(bytes.subarray(mention.start, mention.end))}</mark>);
    offset = mention.end;
  }
  parts.push(decoder.decode(bytes.subarray(offset)));
  return parts;
}

export function MessageBubble({ message, self, locale, t, onReply, onJump }: {
  message: CachedMessage; self: string; locale: Locale; t: Translate;
  onReply?: () => void; onJump?: () => void;
}) {
  const replyLabel = t('replyTo', { name: message.sender.name });
  return <article id={message.id ? `message-${message.id}` : undefined}
    tabIndex={message.id ? -1 : undefined} className={`bubble ${message.sender.id === self ? 'own' : ''}`}>
    <div className="bubble-header">
      <div className="sender"><span className="copyable">{message.sender.name}</span>{' '}<small className="copyable">{message.sender.word}</small></div>
      {onReply && <button type="button" className="bubble-reply" aria-label={replyLabel} title={replyLabel} onClick={onReply}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m9 5-5 5 5 5m-5-5h10a6 6 0 0 1 6 6v3" />
        </svg>
      </button>}
    </div>
    {message.reply_to && (onJump && message.quote ?
      <button type="button" className="message-quote" onClick={onJump}><QuoteText quote={message.quote} /></button> :
      <div className="message-quote">{message.quote ? <QuoteText quote={message.quote} /> : t('originalUnavailable')}</div>)}
    <p className="copyable">{messageText(message, self)}</p>
    <time dateTime={message.time}><span className="copyable">{new Date(message.time).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}</span></time>
  </article>;
}

function mentionName(member: Member) {
  return member.name.replace(/[\r\n]/g, '');
}

export function Composer({ channel, members, features, requestID, reply, cancelReply, busy, t, send }: {
  channel: string; members: Member[]; features: boolean; requestID: number; reply: ReplyTarget | null;
  cancelReply(): void; busy: boolean; t: Translate; send(message: MessageRequest, accepted: () => void): void;
}) {
  const [text, setText] = useState('');
  const [mentions, setMentions] = useState<Mention[]>([]);
  const [caret, setCaret] = useState<number | null>(null);
  const [choice, setChoice] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const nextCaret = useRef<number | null>(null);
  const optionsId = useId();

  useEffect(() => {
    if (reply) input.current?.focus();
  }, [reply]);

  useEffect(() => {
    if (nextCaret.current !== null) {
      input.current?.setSelectionRange(nextCaret.current, nextCaret.current);
      nextCaret.current = null;
    }
  }, [text]);

  const at = features && caret !== null ? text.lastIndexOf('@', caret - 1) : -1;
  const query = text.slice(at + 1, caret ?? 0).toLowerCase();
  const candidates = !busy && caret !== null && caret > at && at >= 0 &&
    !mentions.some(mention => mention.start <= at && at < mention.end)
    ? members.filter(member => mentionName(member).toLowerCase().includes(query) || member.word.toLowerCase().includes(query))
    : [];
  const selected = Math.min(choice, candidates.length - 1);
  const request: MessageRequest = { type: 'message', channel, text };
  if (features && reply) request.reply_to = reply.id;
  if (features && mentions.length) request.mentions = wireMentions(text, mentions);
  const validDraft = draftFits(request, features ? requestID : undefined);

  function select(member: Member) {
    if (caret === null) return;
    const label = '@' + mentionName(member);
    const replacement = label + ' ';
    const before = text.slice(0, at);
    const after = text.slice(caret);
    const shift = replacement.length - (caret - at);
    const bound = mentions.flatMap(mention => {
      if (mention.end <= at) return [mention];
      if (mention.start >= caret) return [{ ...mention, start: mention.start + shift, end: mention.end + shift }];
      return [];
    });
    bound.push({ id: member.id, start: at, end: at + label.length });
    setMentions(bound.sort((left, right) => left.start - right.start));
    nextCaret.current = at + replacement.length;
    setText(before + replacement + after);
    setCaret(null);
    input.current?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !text.trim() || !validDraft) return;
    send(request, () => {
      setText('');
      setMentions([]);
      setCaret(null);
      cancelReply();
    });
  }

  return <>
    <form className="composer" onSubmit={submit}>
      {reply && <div className="composer-quote">
        <div className="message-quote"><QuoteText quote={reply.quote} /></div>
        <button type="button" className="dialog-close" disabled={busy}
          aria-label={t('cancelReply')} title={t('cancelReply')} onClick={cancelReply}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="m6 6 12 12M6 18 18 6" />
          </svg>
        </button>
      </div>}
      <div className="composer-input">
        <input ref={input} aria-label={t('message')} placeholder={t('writeMessage')} autoComplete="off"
          value={text} readOnly={busy} role={features ? 'combobox' : undefined}
          aria-autocomplete={features ? 'list' : undefined} aria-expanded={features ? candidates.length > 0 : undefined}
          aria-controls={candidates.length ? optionsId : undefined}
          aria-activedescendant={selected >= 0 ? `${optionsId}-${selected}` : undefined}
          onBlur={() => setCaret(null)}
          onSelect={event => {
            const field = event.currentTarget;
            if (field.selectionStart !== field.selectionEnd) setCaret(null);
            else setCaret(previous => previous === null && candidates.length === 0 ? null : field.selectionStart);
          }}
          onChange={event => {
            const field = event.currentTarget;
            const position = field.selectionEnd ?? field.value.length;
            setMentions(updateMentions(text, field.value, mentions, position));
            setText(field.value);
            setCaret(position);
            setChoice(0);
          }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (selected < 0) return;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              const direction = event.key === 'ArrowDown' ? 1 : -1;
              setChoice((selected + direction + candidates.length) % candidates.length);
            } else if (event.key === 'Enter') {
              event.preventDefault();
              select(candidates[selected]);
            } else if (event.key === 'Escape') {
              setCaret(null);
            }
          }} />
        {candidates.length > 0 && <ul id={optionsId} className="mention-options" role="listbox" aria-label={t('mentionMembers')}>
          {candidates.map((member, index) => <li key={member.id} id={`${optionsId}-${index}`} role="option"
            aria-selected={index === selected}
            ref={index === selected ? element => element?.scrollIntoView({ block: 'nearest' }) : undefined}
            onMouseDown={event => event.preventDefault()} onClick={() => select(member)}>
            <strong>{member.name}</strong><small>{member.word}</small>
          </li>)}
        </ul>}
      </div>
      <button type="submit" className="primary square-action" aria-label={t('sendMessage')} title={t('sendMessage')}
        disabled={busy || !text.trim() || !validDraft}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13" />
        </svg>
      </button>
    </form>
    {!validDraft && <small className="chat-error error" role="status">{t('messageTooLong')}</small>}
  </>;
}
