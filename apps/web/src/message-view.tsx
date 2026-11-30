import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  allMentionID, attachmentLimit, draftFits, mentionLabel, reactionEmoji, utf8,
  type Attachment, type AttachmentStart, type Member, type Mention, type MessageRequest, type ReactionEmoji,
} from './protocol';
import { updateMentions, wireMentions, withAllMentions, type Quote, type ReplyTarget, type CachedMessage } from './messages';
import type { Locale, MessageKey } from './locales';
import type { OpenMenu, MenuAction } from './context-menu';
import { channelCrownMask, ChannelRoleIcon } from './channel-role-icon';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

function QuoteText({ quote }: { quote: Quote }) {
  return <><strong>{quote.author}</strong><span>{quote.text}</span></>;
}

function fileSize(bytes: number) {
  return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024
    ? `${Math.ceil(bytes / 1024)} KiB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

function MessageAttachment({ file, t }: { file: Attachment; t: Translate }) {
  const [urls, setURLs] = useState<{ download: string; preview?: string }>();
  const { blob, image_type: imageType } = file;
  useEffect(() => {
    if (!blob) {
      setURLs(undefined);
      return;
    }
    const download = URL.createObjectURL(blob.slice(0, blob.size, 'application/octet-stream'));
    const preview = imageType && ['image/png', 'image/jpeg', 'image/gif'].includes(imageType)
      ? URL.createObjectURL(blob.slice(0, blob.size, imageType)) : undefined;
    setURLs({ download, preview });
    return () => {
      URL.revokeObjectURL(download);
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [blob, imageType]);

  return <div className="message-attachment">
    {blob && urls?.preview && <img src={urls.preview} alt={t('attachmentPreview', { name: file.name })} loading="lazy" />}
    <div className="attachment-card">
      <div className="attachment-details">
        <strong className="copyable">{file.name}</strong>
        <small>{blob ? fileSize(file.size) : t('attachmentUnavailable')}</small>
      </div>
      {blob && urls && <a href={urls.download} download={file.name} className="attachment-download"
        aria-label={t('downloadAttachment', { name: file.name })} title={t('downloadAttachment', { name: file.name })}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3v12m-4-4 4 4 4-4M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />
        </svg>
      </a>}
    </div>
  </div>;
}

function messageText(message: CachedMessage, self: string): ReactNode {
  if (!message.mentions?.length) return message.text;
  const bytes = utf8.encode(message.text);
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  const parts: ReactNode[] = [];
  let offset = 0;
  for (const mention of message.mentions) {
    parts.push(decoder.decode(bytes.subarray(offset, mention.start)));
    const text = decoder.decode(bytes.subarray(mention.start, mention.end));
    parts.push(mention.id === self || mention.id === allMentionID
      ? <mark key={mention.start} className="mention">{text}</mark>
      : <strong key={mention.start} className="mention">{text}</strong>);
    offset = mention.end;
  }
  parts.push(decoder.decode(bytes.subarray(offset)));
  return parts;
}

function MessageReactions({ message, ownMessage, t, choose, disabled }: {
  message: CachedMessage; ownMessage: boolean; t: Translate;
  choose(emoji: ReactionEmoji, active: boolean): void; disabled: boolean;
}) {
  const tooltipId = useId();
  if (!message.reactions || Object.keys(message.reactions).length === 0) return null;
  return <div className="message-reactions">
    {reactionEmoji.map((emoji, index) => {
      const reaction = message.reactions?.[emoji];
      if (!reaction) return null;
      const people = ownMessage ? reaction.people : undefined;
      const id = `${tooltipId}-${index}`;
      return <div key={emoji} className={`reaction-pill${reaction.own ? ' selected' : ''}`}>
        <button type="button" className="reaction-toggle" disabled={disabled} aria-pressed={reaction.own}
          aria-label={t('reactionCount', { emoji, count: reaction.count })}
          aria-describedby={people ? id : undefined} onFocus={people ? positionReactionTooltip : undefined}
          onClick={() => choose(emoji, !reaction.own)}>
          <span aria-hidden="true">{emoji}</span>
          <span className="reaction-number" onMouseEnter={people ? positionReactionTooltip : undefined}>{reaction.count}</span>
        </button>
        {people && <div id={id} role="tooltip" className="reaction-people">
          <span className="reaction-people-label">{t('reactionPeople', { emoji })}</span>
          <ul>
            {people.map(({ name, word }, index) => <li key={index}>
              <strong className="copyable">{name}</strong><small className="copyable">{word}</small>
            </li>)}
          </ul>
        </div>}
      </div>;
    })}
  </div>;
}

function positionReactionTooltip(event: { currentTarget: HTMLElement }) {
  const pill = event.currentTarget.closest<HTMLElement>('.reaction-pill');
  const stream = pill?.closest('.chat-stream')?.getBoundingClientRect();
  if (!pill || !stream) return;
  const rect = pill.getBoundingClientRect();
  const above = rect.top - stream.top;
  const below = stream.bottom - rect.bottom;
  pill.classList.toggle('below', above < below);
  pill.classList.toggle('align-start', rect.right - stream.left < stream.right - rect.left);
  pill.style.setProperty('--reaction-tooltip-space', `${Math.max(above, below) - 4}px`);
}

export function MessageBubble({ message, self, locale, t, onReply, onReact, onJump, busy, reactionsDisabled, openMenu, userActions }: {
  message: CachedMessage; self: string; locale: Locale; t: Translate;
  onReply(): void; onReact(emoji: ReactionEmoji, active: boolean): void; onJump?: () => void;
  busy: boolean; reactionsDisabled: boolean;
  openMenu: OpenMenu; userActions(id: string): MenuAction[];
}) {
  const picker = useRef<HTMLDivElement>(null);
  const reactionButton = useRef<HTMLButtonElement>(null);
  const pickerId = useId();
  const replyLabel = t('replyTo', { name: message.sender.name });
  const ownMessage = message.sender.id === self;
  const disabled = busy || reactionsDisabled;
  const mentionsAll = message.mentions?.some(mention => mention.id === allMentionID);
  const role = message.sender_role;
  function choose(emoji: ReactionEmoji, active: boolean) {
    if (disabled) return;
    picker.current?.hidePopover();
    onReact(emoji, active);
  }
  return <article id={`message-${message.id}`}
    tabIndex={-1} className={`message-item ${ownMessage ? 'own' : ''}`}
    onContextMenu={event => openMenu(event, [
      { label: t('reply'), disabled: busy, run: onReply },
      { label: t('addReaction'), disabled, run: () => reactionButton.current?.click() },
    ])}>
    <div className={mentionsAll ? 'bubble mentions-all' : 'bubble'}>
      <div className="bubble-header">
        <div className={`sender${role ? ' sender-' + role : ''}`}>
          <span className="sender-label">
            {role && <ChannelRoleIcon role={role} label={t(role === 'owner' ? 'channelOwner' : 'channelAdmin')} className="sender-role-icon" />}
            {role === 'owner' && <span className="sender-crown-gradient" style={{ maskImage: channelCrownMask }} aria-hidden="true" />}
            <span className="sender-name copyable" onContextMenu={ownMessage ? undefined : event => openMenu(event, userActions(message.sender.id))}>
              {message.sender.name}</span>
          </span>{' '}<small className="copyable">{message.sender.word}</small>
        </div>
        <div className="bubble-actions">
          <button type="button" className="bubble-reply" aria-label={replyLabel} title={replyLabel} onClick={onReply} disabled={busy}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m9 5-5 5 5 5m-5-5h10a6 6 0 0 1 6 6v3" />
            </svg>
          </button>
          <button ref={reactionButton} type="button" className="bubble-reply reaction-trigger" disabled={disabled} popoverTarget={pickerId}
            aria-label={t('addReaction')} title={t('addReaction')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M8 14a4.5 4.5 0 0 0 8 0M9 9h.01M15 9h.01" />
            </svg>
          </button>
          <div ref={picker} id={pickerId} className="reaction-picker" popover="auto" role="group" aria-label={t('addReaction')}>
            {reactionEmoji.map(emoji => {
              const active = message.reactions?.[emoji]?.own === true;
              return <button key={emoji} type="button" aria-pressed={active} disabled={disabled}
                onClick={() => choose(emoji, !active)}>{emoji}</button>;
            })}
          </div>
        </div>
      </div>
      {message.reply_to && (onJump && message.quote ?
        <button type="button" className="message-quote" onClick={onJump}><QuoteText quote={message.quote} /></button> :
        <div className="message-quote">{message.quote ? <QuoteText quote={message.quote} /> : t('originalUnavailable')}</div>)}
      {message.text && <p className="copyable">{messageText(message, self)}</p>}
      {message.attachment && <MessageAttachment file={message.attachment} t={t} />}
      <div className="message-meta">
        {message.queued && <small>{t('directQueued')}</small>}
        <time dateTime={message.time}><span className="copyable">
          {new Date(message.time).toLocaleTimeString(locale === 'ccXH' ? 'zh-CN' : locale, { hour: '2-digit', minute: '2-digit' })}
        </span></time>
      </div>
    </div>
    <MessageReactions message={message} ownMessage={ownMessage} t={t} choose={choose} disabled={disabled} />
  </article>;
}

export function Composer({ channel, members, requestID, reply, cancelReply, busy, muted, canMentionAll, t, send, upload }: {
  channel: string; members: Member[]; requestID: number; reply: ReplyTarget | null;
  cancelReply(): void; busy: boolean; muted: boolean; t: Translate; send(message: MessageRequest, accepted: () => void): void;
  canMentionAll: boolean;
  upload(message: AttachmentStart, file: File, progress: (sent: number) => void, accepted: () => void, failed: () => void): void;
}) {
  const [text, setText] = useState('');
  const [mentions, setMentions] = useState<Mention[]>([]);
  const [caret, setCaret] = useState<number | null>(null);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [choice, setChoice] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [sentBytes, setSentBytes] = useState<number | null>(null);
  const [fileError, setFileError] = useState<MessageKey>();
  const pickFile = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const nextCaret = useRef<number | null>(null);
  const optionsId = useId();
  const replyMentionId = useId();
  const replyLabel = reply ? mentionLabel(reply.quote.author) : '';

  useEffect(() => {
    if (reply) input.current?.focus();
  }, [reply]);

  useEffect(() => {
    if (nextCaret.current !== null) {
      input.current?.setSelectionRange(nextCaret.current, nextCaret.current);
      nextCaret.current = null;
    }
  }, [text]);

  const at = caret !== null && caret > 0
    ? Math.max(text.lastIndexOf('@', caret - 1), text.lastIndexOf('＠', caret - 1))
    : -1;
  const query = text.slice(at + 1, caret ?? 0).toLowerCase();
  const candidates = !busy && caret !== null && caret !== dismissedAt && at >= 0 &&
    !mentions.some(mention => mention.start <= at && at < mention.end)
    ? [
      ...(canMentionAll && 'all'.startsWith(query) ? [{ id: allMentionID, name: 'All', word: t('mentionAll') }] : []),
      ...members.filter(member => member.name.toLowerCase().includes(query) || member.word.toLowerCase().includes(query)),
    ]
    : [];
  const selected = Math.min(choice, candidates.length - 1);
  const request: MessageRequest = { type: 'message', channel, text };
  if (reply) request.reply_to = reply.id;
  const outgoingMentions = canMentionAll ? withAllMentions(text, mentions) : mentions;
  if (outgoingMentions.length) request.mentions = wireMentions(text, outgoingMentions);
  const attachment: AttachmentStart | null = file && {
    ...request, type: 'attachment_start', attachment: { name: file.name, size: file.size },
  };
  const validDraft = draftFits(attachment ?? request, requestID, reply ? replyLabel + ' ' : '');
  const canSend = !busy && !muted && Boolean(file || text.trim()) && validDraft;

  function select(member: Member) {
    if (caret === null) return;
    const label = mentionLabel(member.name);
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
    if (!canSend) return;
    const accepted = () => {
      setText('');
      setMentions([]);
      setCaret(null);
      setFile(null);
      setSentBytes(null);
      setFileError(undefined);
      cancelReply();
    };
    if (file && attachment) {
      setSentBytes(0);
      upload(attachment, file, setSentBytes, accepted, () => setSentBytes(null));
    } else {
      send(request, accepted);
    }
  }

  function updateCaret(field: HTMLInputElement) {
    const position = field.selectionStart === field.selectionEnd ? field.selectionStart : null;
    setCaret(position);
    setDismissedAt(previous => previous === position ? previous : null);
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
      {file && <div className="composer-attachment">
        <div className="composer-attachment-info">
          <strong className="copyable">{file.name}</strong><small>{fileSize(file.size)}</small>
          {sentBytes !== null && <progress aria-label={t('sendingAttachment')} max={file.size || 1} value={sentBytes} />}
        </div>
        <button type="button" className="dialog-close" aria-label={t('removeAttachment')} title={t('removeAttachment')}
          disabled={busy} onClick={() => setFile(null)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="m6 6 12 12M6 18 18 6" />
          </svg>
        </button>
      </div>}
      <input ref={pickFile} type="file" hidden onChange={event => {
        const field = event.currentTarget;
        const selectedFile = field.files?.[0];
        field.value = '';
        if (!selectedFile) return;
        if (selectedFile.size > attachmentLimit) {
          setFileError('attachmentTooLarge');
        } else if (utf8.encode(selectedFile.name).length > 255) {
          setFileError('invalidAttachment');
        } else {
          setFile(selectedFile);
          setFileError(undefined);
          input.current?.focus();
        }
      }} />
      <button type="button" className="quiet square-action attachment-trigger"
        disabled={busy || muted} aria-label={t('attachFile')} title={t('attachFile')}
        onClick={() => pickFile.current?.click()}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10 13a4 4 0 0 0 5.7.3l3-3a4 4 0 0 0-5.7-5.7l-1.7 1.7m2.7 4.7a4 4 0 0 0-5.7-.3l-3 3a4 4 0 0 0 5.7 5.7l1.7-1.7" />
        </svg>
      </button>
      <div className={`composer-input${reply ? ' with-reply-mention' : ''}`}>
        {reply && <span className="composer-reply-mention" id={replyMentionId} title={replyLabel}>{replyLabel}</span>}
        <input ref={input} aria-label={t('message')} placeholder={t('writeMessage')} autoComplete="off"
          value={text} readOnly={busy} role="combobox"
          aria-describedby={reply ? replyMentionId : undefined}
          aria-autocomplete="list" aria-expanded={candidates.length > 0}
          aria-controls={candidates.length ? optionsId : undefined}
          aria-activedescendant={selected >= 0 ? `${optionsId}-${selected}` : undefined}
          onFocus={event => updateCaret(event.currentTarget)}
          onBlur={() => { setCaret(null); setDismissedAt(null); }}
          onSelect={event => updateCaret(event.currentTarget)}
          onChange={event => {
            const field = event.currentTarget;
            const position = field.selectionEnd ?? field.value.length;
            setMentions(updateMentions(text, field.value, mentions, position));
            setText(field.value);
            setCaret(position);
            setDismissedAt(null);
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
              event.preventDefault();
              setDismissedAt(caret);
            }
          }} />
        {candidates.length > 0 && <ul id={optionsId} className="mention-options" role="listbox" aria-label={t('mentionMembers')}>
          {candidates.map((member, index) => <li key={member.id} id={`${optionsId}-${index}`} role="option"
            aria-selected={index === selected}
            ref={index === selected ? element => element?.scrollIntoView({ block: 'nearest' }) : undefined}
            onMouseDown={event => event.preventDefault()} onClick={() => select(member)}>
            <strong>{member.id === allMentionID ? '@All' : member.name}</strong><small>{member.word}</small>
          </li>)}
        </ul>}
      </div>
      <button type="submit" className="primary square-action" aria-label={t('sendMessage')} title={t('sendMessage')}
        disabled={!canSend}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13" />
        </svg>
      </button>
    </form>
    {fileError && <small className="chat-error error" role="alert">{t(fileError)}</small>}
    {!validDraft && <small className="chat-error error" role="status">{t('messageTooLong')}</small>}
  </>;
}
