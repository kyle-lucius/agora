import { PersonalAvatar } from './avatar';
import { ActionIcon } from './action-icon';
import { lazy, Suspense, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import {
  allMentionID, attachmentLimit, draftFits, mentionLabel, reactionEmoji, utf8,
  type Attachment, type AttachmentStart, type Member, type Mention, type MessageRequest, type ReactionEmoji,
} from './protocol';
import { textMentions, updateMentions, wireMentions, withAllMentions, type Quote, type ReplyTarget, type CachedMessage } from './messages';
import type { Locale, MessageKey } from './locales';
import type { OpenMenu, MenuAction } from './context-menu';
import { channelCrownMask, ChannelRoleIcon } from './channel-role-icon';
import { ChannelTitleBadge } from './channel-title-badge';
import { findMessageLinks, type MessageLink } from './message-links';
import { formatMarkdown, markdownButtons, type MarkdownFormat } from './markdown-editing';
import type { MarkdownDraftHandle } from './markdown-draft-editor';

const MarkdownDraftEditor = lazy(() => import('./markdown-draft-editor'));
const MarkdownMessage = lazy(() => import('./markdown-message'));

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

function appendLinkedText(parts: ReactNode[], text: string, start: number, end: number, links: MessageLink[]) {
  let offset = start;
  for (const link of links) {
    if (link.start < start || link.end > end) continue;
    parts.push(text.slice(offset, link.start),
      <a key={`link-${link.start}`} className="message-link" href={link.href} target="_blank" rel="noopener noreferrer">
        {text.slice(link.start, link.end)}
      </a>);
    offset = link.end;
  }
  parts.push(text.slice(offset, end));
}

function messageText(message: CachedMessage, self: string): ReactNode {
  const { text = '', mentions } = message;
  const links = findMessageLinks(text);
  if (!links.length && !mentions?.length) return text;
  const parts: ReactNode[] = [];
  let start = 0;
  for (const mention of textMentions(text, mentions ?? [])) {
    const label = text.slice(mention.start, mention.end);
    appendLinkedText(parts, text, start, mention.start, links);
    parts.push(mention.id === self || mention.id === allMentionID
      ? <mark key={mention.start} className="mention">{label}</mark>
      : <strong key={mention.start} className="mention">{label}</strong>);
    start = mention.end;
  }
  appendLinkedText(parts, text, start, text.length, links);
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

export function MessageBubble({ message, grouped, self, locale, t, onReply, onReact, onJump, busy, reactionsDisabled, openMenu, userActions,
  sharedChannelJoined, onOpenSharedChannel, children }: {
  children?: ReactNode;
  grouped: boolean; message: CachedMessage; self: string; locale: Locale; t: Translate;
  onReply(): void; onReact(emoji: ReactionEmoji, active: boolean): void; onJump?: () => void;
  busy: boolean; reactionsDisabled: boolean;
  sharedChannelJoined: boolean; onOpenSharedChannel?: () => void;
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
    tabIndex={-1} className={`message-item${ownMessage ? ' own' : ''}${grouped ? ' grouped' : ''}`}
    onContextMenu={event => openMenu(event, [
      { label: t('reply'), disabled: busy, run: onReply },
      { label: t('addReaction'), disabled, run: () => reactionButton.current?.click() },
    ])}>
    {!grouped && <span className="message-avatar" onContextMenu={ownMessage ? undefined : event => openMenu(event, userActions(message.sender.id))}>
      <PersonalAvatar member={message.sender} />
    </span>}
    <div className={mentionsAll ? 'bubble mentions-all' : 'bubble'}>
      <div className="bubble-header">
        <div className={`sender${role ? ' sender-' + role : ''}`}>
          {message.sender_title && <><ChannelTitleBadge title={message.sender_title} />{' '}</>}
          <span className="sender-label">
            {role && <ChannelRoleIcon role={role} label={t(role === 'owner' ? 'channelOwner' : 'channelAdmin')} className="sender-role-icon" />}
            {role === 'owner' && <span className="sender-crown-gradient" style={{ maskImage: channelCrownMask }} aria-hidden="true" />}
            <span className="sender-name copyable" onContextMenu={ownMessage ? undefined : event => openMenu(event, userActions(message.sender.id))}>
              {message.sender.name}</span>
          </span>{' '}<small className="copyable">{message.sender.word}</small>
        </div>
        <div className="message-meta">
          {message.queued && <small>{t('directQueued')}</small>}
          <time dateTime={message.time}><span className="copyable">
            {new Date(message.time).toLocaleTimeString(locale === 'ccXH' ? 'zh-CN' : locale, { hour: '2-digit', minute: '2-digit' })}
          </span></time>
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
      {message.text && (message.markdown ? <Suspense fallback={<p className="copyable">{messageText(message, self)}</p>}>
        <MarkdownMessage message={message} self={self} />
      </Suspense> : <p className="copyable">{messageText(message, self)}</p>)}
      {message.attachment && <MessageAttachment file={message.attachment} t={t} />}
      {message.shared_channel && <div className="shared-channel">
        <small>{t(message.shared_channel.locked ? 'sharedPrivateChannel' : 'sharedChannel')}</small>
        <strong className="copyable" dir="auto">{message.shared_channel.name}</strong>
        <button type="button" className="quiet" disabled={busy} onClick={onOpenSharedChannel}>
          {t(sharedChannelJoined ? 'openSharedChannel' : 'joinSharedChannel')}
        </button>
      </div>}
      {children}
    </div>
    <MessageReactions message={message} ownMessage={ownMessage} t={t} choose={choose} disabled={disabled} />
  </article>;
}

type MessageField = HTMLInputElement | HTMLTextAreaElement;

export function Composer({ channel, members, requestID, reply, cancelReply, busy, muted, canMentionAll, locale, t, send, upload }: {
  channel: string; members: Member[]; requestID: number; reply: ReplyTarget | null;
  cancelReply(): void; busy: boolean; muted: boolean; t: Translate; send(message: MessageRequest, accepted: () => void): void;
  canMentionAll: boolean; locale: Locale;
  upload(message: AttachmentStart, file: File, progress: (sent: number) => void, accepted: () => void, failed: () => void): void;
}) {
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'markdown' | 'plain'>();
  const markdown = mode === 'markdown';
  const multiline = markdown || text.includes('\n');
  const [mentions, setMentions] = useState<Mention[]>([]);
  const [caret, setCaret] = useState<number | null>(null);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [choice, setChoice] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [sentBytes, setSentBytes] = useState<number | null>(null);
  const [fileError, setFileError] = useState<MessageKey>();
  const pickFile = useRef<HTMLInputElement>(null);
  const input = useRef<MessageField | null>(null);
  const markdownField = useRef<MarkdownDraftHandle>(null);
  const form = useRef<HTMLFormElement>(null);
  const editorPanel = useRef<HTMLDivElement>(null);
  const sendButton = useRef<HTMLButtonElement>(null);
  const previousHeights = useRef<[number, number] | null>(null);
  const modeAnimations = useRef<Animation[]>([]);
  const selection = useRef<[number, number]>([0, 0]);
  const nextSelection = useRef<[number, number] | null>(null);
  const optionsId = useId();
  const replyMentionId = useId();
  const replyLabel = reply ? mentionLabel(reply.quote.author) : '';

  useEffect(() => {
    if (reply) (markdownField.current ?? input.current)?.focus();
  }, [reply]);

  const restoreSelection = useCallback(() => {
    const range = nextSelection.current;
    const field = markdownField.current ?? input.current;
    if (!range || !field) return;
    nextSelection.current = null;
    selection.current = range;
    field.focus();
    if (markdownField.current) markdownField.current.setSelection(...range);
    else input.current?.setSelectionRange(...range);
  }, []);
  useEffect(restoreSelection, [text, markdown, restoreSelection]);

  useLayoutEffect(() => {
    const heights = previousHeights.current;
    previousHeights.current = null;
    const editor = editorPanel.current;
    const send = sendButton.current;
    if (!heights || !editor || !send) return;
    const elements = [editor, send];
    const targets = elements.map(element => element.getBoundingClientRect().height);
    modeAnimations.current = elements.map((element, index) => element.animate([
        { height: `${heights[index]}px`, overflow: 'clip' },
        { height: `${targets[index]}px`, overflow: 'clip' },
    ], { duration: 115, easing: 'cubic-bezier(.2,.75,.3,1)' }));
  }, [mode]);

  const attachMarkdownField = useCallback((field: MarkdownDraftHandle | null) => {
    markdownField.current = field;
    if (field) restoreSelection();
  }, [restoreSelection]);

  const at = caret !== null && caret > 0
    ? Math.max(text.lastIndexOf('@', caret - 1), text.lastIndexOf('＠', caret - 1))
    : -1;
  const query = text.slice(at + 1, caret ?? 0).toLowerCase();
  const candidates = !busy && !muted && caret !== null && caret !== dismissedAt && at >= 0 && !query.includes('\n') &&
    !mentions.some(mention => mention.start <= at && at < mention.end)
    ? [
      ...(canMentionAll && 'all'.startsWith(query) ? [{ id: allMentionID, name: 'All', word: t('mentionAll') }] : []),
      ...members.filter(member => member.name.toLowerCase().includes(query) || member.word.toLowerCase().includes(query)),
    ]
    : [];
  const selected = Math.min(choice, candidates.length - 1);
  const outgoingMentions = useMemo(() => canMentionAll ? withAllMentions(text, mentions) : mentions, [text, mentions, canMentionAll]);
  const request = messageRequest(text, outgoingMentions);
  const attachment: AttachmentStart | null = !markdown && file ? {
    ...request, type: 'attachment_start', attachment: { name: file.name, size: file.size },
  } : null;
  const replyPrefix = reply ? replyLabel + ' ' : '';
  const validDraft = draftFits(attachment ?? request, requestID, replyPrefix);
  const canSend = !busy && !muted && Boolean(attachment || text.trim()) && validDraft;

  function messageRequest(body: string, boundMentions: Mention[]): MessageRequest {
    return {
      type: 'message', channel, text: body,
      ...(markdown && { markdown: true }),
      ...(reply && { reply_to: reply.id }),
      ...(boundMentions.length && { mentions: wireMentions(body, boundMentions) }),
    };
  }

  function attachFile(selectedFile: File) {
    if (busy || muted || markdown) return;
    if (selectedFile.size > attachmentLimit) {
      setFileError('attachmentTooLarge');
    } else if (utf8.encode(selectedFile.name).length > 255) {
      setFileError('invalidAttachment');
    } else {
      setFile(selectedFile);
      setFileError(undefined);
      input.current?.focus();
    }
  }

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
    const position = at + replacement.length;
    nextSelection.current = [position, position];
    setText(before + replacement + after);
    setCaret(null);
    (markdownField.current ?? input.current)?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || muted) return;
    let outgoing = request;
    const editor = markdownField.current;
    // A paste can reach CodeMirror before React commits the corresponding draft.
    if (markdown && editor) {
      const body = editor.getText();
      if (body !== text) {
        const [, end] = editor.getSelection();
        const bound = updateMentions(text, body, mentions, end);
        outgoing = messageRequest(body, canMentionAll ? withAllMentions(body, bound) : bound);
      }
    }
    if ((!attachment && !outgoing.text.trim()) || !draftFits(attachment ?? outgoing, requestID, replyPrefix)) return;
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
      send(outgoing, accepted);
    }
  }

  function fieldSelection(field: MessageField): [number, number] {
    return [field.selectionStart ?? text.length, field.selectionEnd ?? text.length];
  }

  function updateCaret(range: [number, number] | null) {
    if (!range) {
      setCaret(null);
      setDismissedAt(null);
      return;
    }
    selection.current = range;
    const [start, end] = range;
    const position = start === end ? start : null;
    setCaret(position);
    setDismissedAt(previous => previous === position ? previous : null);
  }

  function applyFormat(format: MarkdownFormat) {
    if (!markdown || busy || muted || (format === 'italic' && locale === 'ccXH')) return;
    const range = markdownField.current?.getSelection() ?? selection.current;
    const formatted = formatMarkdown(text, mentions, ...range, format);
    nextSelection.current = formatted.selection;
    setText(formatted.text);
    setMentions(formatted.mentions);
    setCaret(null);
    setDismissedAt(null);
  }

  function changeText(value: string, range: [number, number]) {
    selection.current = range;
    const [start, end] = range;
    setMentions(updateMentions(text, value, mentions, end));
    setText(value);
    setCaret(start === end ? end : null);
    setDismissedAt(null);
    setChoice(0);
  }

  function keyDown(event: KeyboardEvent) {
    if (event.isComposing || event.keyCode === 229) return;
    if (multiline && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      form.current?.requestSubmit();
      return;
    }
    if (markdown && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
      const format = { b: 'bold', i: 'italic', k: 'link' }[event.key.toLowerCase()] as MarkdownFormat | undefined;
      if (format) {
        event.preventDefault();
        applyFormat(format);
        return;
      }
    }
    if (selected < 0) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      setChoice((selected + direction + candidates.length) % candidates.length);
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      select(candidates[selected]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setDismissedAt(caret);
    }
  }

  function toggleMode(event: MouseEvent, range: [number, number]) {
    event.preventDefault();
    if (busy) return;
    if (editorPanel.current && sendButton.current && matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      previousHeights.current = [editorPanel.current.getBoundingClientRect().height, sendButton.current.getBoundingClientRect().height];
    }
    modeAnimations.current.forEach(animation => animation.cancel());
    nextSelection.current = range;
    if (!markdown) {
      setFile(null);
      setFileError(undefined);
    }
    setMode(markdown ? 'plain' : 'markdown');
  }

  const fieldProps = {
    ref: (field: MessageField | null) => { input.current = field; },
    'aria-label': t('message'), placeholder: t('writeMessage'), autoComplete: 'off', value: text, readOnly: busy,
    'aria-describedby': reply ? replyMentionId : undefined,
    'aria-autocomplete': 'list' as const, 'aria-controls': candidates.length ? optionsId : undefined,
    'aria-activedescendant': selected >= 0 ? `${optionsId}-${selected}` : undefined,
    onFocus: (event: FormEvent<MessageField>) => updateCaret(fieldSelection(event.currentTarget)),
    onBlur: () => updateCaret(null),
    onSelect: (event: FormEvent<MessageField>) => updateCaret(fieldSelection(event.currentTarget)),
    onContextMenu: (event: MouseEvent<MessageField>) => toggleMode(event, fieldSelection(event.currentTarget)),
    onChange: (event: ChangeEvent<MessageField>) => changeText(event.currentTarget.value, fieldSelection(event.currentTarget)),
    onKeyDown: (event: { nativeEvent: KeyboardEvent }) => keyDown(event.nativeEvent),
  };

  return <>
    <form ref={form} data-mode={mode} className={`composer${multiline ? ' composer-multiline' : ''}${markdown ? ' composer-markdown' : ''}`} onSubmit={submit}>
      {reply && <div className="composer-quote">
        <div className="message-quote"><QuoteText quote={reply.quote} /></div>
        <button type="button" className="dialog-close" disabled={busy}
          aria-label={t('cancelReply')} title={t('cancelReply')} onClick={cancelReply}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="m6 6 12 12M6 18 18 6" />
          </svg>
        </button>
      </div>}
      {!markdown && file && <div className="composer-attachment">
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
      {!markdown && <>
        <input ref={pickFile} type="file" hidden onChange={event => {
          const field = event.currentTarget;
          const selectedFile = field.files?.[0];
          field.value = '';
          if (selectedFile) attachFile(selectedFile);
        }} />
      </>}
      <div className="composer-file-slot" inert={markdown}>
        <button type="button" className="quiet square-action attachment-trigger"
          disabled={markdown || busy || muted} aria-label={t('attachFile')} title={t('attachFile')}
          onClick={() => pickFile.current?.click()}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10 13a4 4 0 0 0 5.7.3l3-3a4 4 0 0 0-5.7-5.7l-1.7 1.7m2.7 4.7a4 4 0 0 0-5.7-.3l-3 3a4 4 0 0 0 5.7 5.7l1.7-1.7" />
          </svg>
        </button>
      </div>
      <div ref={editorPanel} className={`composer-input${reply ? ' with-reply-mention' : ''}`}
        onContextMenu={markdown ? event => toggleMode(event, markdownField.current?.getSelection() ?? selection.current) : undefined}>
        {reply && <span className="composer-reply-mention" id={replyMentionId} title={replyLabel}>{replyLabel}</span>}
        {markdown && <div className="markdown-toolbar" role="group" aria-label={t('useMarkdown')}>
          {markdownButtons.map(({ format, label, symbol }) => <button key={format} type="button"
            data-format={format} disabled={busy || muted || (format === 'italic' && locale === 'ccXH')}
            aria-label={t(label)} title={t(label)} onMouseDown={event => event.preventDefault()}
            onClick={() => applyFormat(format)}>{symbol}</button>)}
        </div>}
        {markdown ? <Suspense fallback={<div className="markdown-draft" aria-busy="true" />}>
          <MarkdownDraftEditor ref={attachMarkdownField} text={text} mentions={outgoingMentions}
            label={t('message')} hint={t('writeMessage')} replyId={reply ? replyMentionId : undefined} readOnly={busy}
            optionsId={fieldProps['aria-controls']} activeOption={fieldProps['aria-activedescendant']}
            onTextChange={changeText} onSelection={updateCaret} onKeyDown={keyDown} />
        </Suspense>
          : multiline ? <textarea {...fieldProps} rows={4} />
          : <input {...fieldProps} role="combobox" aria-expanded={candidates.length > 0} onPaste={event => {
            const image = Array.from(event.clipboardData?.files ?? []).find(file => file.type.startsWith('image/'));
            if (!image) return;
            event.preventDefault();
            attachFile(image);
          }} />}
        {candidates.length > 0 && <ul id={optionsId} className="mention-options" role="listbox" aria-label={t('mentionMembers')}>
          {candidates.map((member, index) => <li key={member.id} id={`${optionsId}-${index}`} role="option"
            aria-selected={index === selected}
            ref={index === selected ? element => element?.scrollIntoView({ block: 'nearest' }) : undefined}
            onMouseDown={event => event.preventDefault()} onClick={() => select(member)}>
            <strong>{member.id === allMentionID ? '@All' : member.name}</strong><small>{member.word}</small>
          </li>)}
        </ul>}
      </div>
      <button ref={sendButton} type="submit" className="primary square-action" aria-label={t('sendMessage')} title={t('sendMessage')}
        disabled={!canSend} aria-keyshortcuts={multiline ? 'Control+Enter Meta+Enter' : undefined}>
        <ActionIcon icon="send" />
      </button>
    </form>
    {fileError && <small className="chat-error error" role="alert">{t(fileError)}</small>}
    {!validDraft && <small className="chat-error error" role="status">{t('messageTooLong')}</small>}
  </>;
}
