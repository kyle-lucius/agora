import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import './disable-native-context-menu';
import { agoraVersion, Brand, home } from './brand';
import { PersonalAvatar } from './avatar';
import { ContextMenu, type Menu, type OpenMenu } from './context-menu';
import { Connection, warmCrypto } from './connection';
import { ChannelDialog, ChannelLabel, ChannelNoticeDialog, channelTitle, type Dialog, type DiscoveryTab } from './channels';
import { addressForHost, channelProtocol, defaultHostPort, hostAddressFromPaste, hostErrorKey, normalizeFingerprint, validateIdentity,
  type AttachmentStart,
  type Bans, type ChannelNotice, type ChannelRequest, type Discovery, type HostEvent, type Message, type MessageRequest, type Pat,
  type ReactionEvent, type ReactionRequest, type State } from './protocol';
import { LanguageSelect, useLanguage } from './language';
import { ThemeSelect, useTheme } from './theme';
import { errorKey, type MessageKey } from './locales';
import { Composer, MessageBubble } from './message-view';
import { cacheMessage, appendUnread, quoteMessage, updateReactions, type ChatEntry, type ReplyTarget, type Unread } from './messages';
import './style.css';

type Phase = 'address' | 'connecting' | 'identity' | 'authenticating' | 'takeover' | 'chat';
type Response = State | Discovery | Bans | Message | Pat | ReactionEvent;
const emptyMessages: ChatEntry[] = [];

function isForeground() {
  return document.visibilityState === 'visible' && document.hasFocus();
}

function clearUnread(unread: Map<string, Unread>, channel: string) {
  if (!unread.has(channel)) return unread;
  const next = new Map(unread);
  next.delete(channel);
  return next;
}

function goToChat(active: boolean) {
  history.replaceState(null, '', active ? '#/app' : home);
}

function App() {
  const [unread, setUnread] = useState(new Map<string, Unread>());
  const unreadTotal = [...unread.values()].reduce((total, channel) => total + channel.count, 0);
  const hasUnread = unreadTotal > 0;
  useEffect(() => {
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (icon) icon.href = home + (hasUnread ? 'icons/agora-unread.svg' : 'icons/agora.svg');
  }, [hasUnread]);
  const { locale, setLocale, t } = useLanguage('joinChat', unreadTotal);
  const { theme, changeTheme } = useTheme();
  const connection = useRef<Connection | null>(null);
  const current = useRef<State | null>(null);
  const pending = useRef<{ id: number; complete?: (event: Response) => void; failed?: () => void } | null>(null);
  const requestId = useRef(0);
  const [phase, setPhase] = useState<Phase>('address');
  const [online, setOnline] = useState<State | null>(null);
  const [address, setAddress] = useState('');
  const [fingerprint, setFingerprint] = useState('');
  const [name, setName] = useState('');
  const [passcode, setPasscode] = useState('');
  const [challenge, setChallenge] = useState('');
  const [error, setError] = useState<MessageKey | ''>('');
  const [hostVersion, setHostVersion] = useState<string>();
  const [messagesByChannel, setMessagesByChannel] = useState(new Map<string, ChatEntry[]>());
  const [hiddenDirects, setHiddenDirects] = useState(new Set<string>());
  const [reply, setReply] = useState<ReplyTarget | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const openMenu: OpenMenu = (event, actions) => {
    event.preventDefault();
    event.stopPropagation();
    const anchor = event.currentTarget as HTMLElement;
    const rect = anchor.getBoundingClientRect();
    const keyboard = event.clientX === 0 && event.clientY === 0;
    setMenu({ anchor, x: keyboard ? rect.left : event.clientX, y: keyboard ? rect.bottom : event.clientY, actions });
  };
  const [includeOffline, setIncludeOffline] = useState(false);
  const [notices, setNotices] = useState<ChannelNotice[]>([]);
  const [busy, setBusy] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>();
  const [resizing, setResizing] = useState(false);
  const sidebar = useRef<HTMLElement>(null);
  const drag = useRef<{ pointerId: number; startX: number; width: number } | null>(null);
  const stream = useRef<HTMLDivElement>(null);
  const followMessages = useRef(true);

  function disconnect(message: MessageKey | '' = '', version?: string) {
    connection.current?.close();
    connection.current = null;
    current.current = null;
    pending.current = null;
    setOnline(null);
    setMessagesByChannel(new Map());
    setHiddenDirects(new Set());
    setReply(null);
    setUnread(new Map());
    setDialog(null);
    closeMenu();
    setIncludeOffline(false);
    setNotices([]);
    setBusy(false);
    drag.current = null;
    setResizing(false);
    setChallenge('');
    setPhase('address');
    setError(message);
    setHostVersion(version);
    goToChat(false);
  }

  useEffect(() => {
    goToChat(false);
    function clearOnNavigation() {
      if (location.hash !== '#/app' || !current.current) disconnect();
    }
    window.addEventListener('hashchange', clearOnNavigation);
    window.addEventListener('pagehide', clearSession);
    window.addEventListener('focus', readCurrentChannel);
    document.addEventListener('visibilitychange', readCurrentChannel);
    function readCurrentChannel() {
      const channel = current.current?.channel;
      if (channel && isForeground()) setUnread(old => clearUnread(old, channel));
    }
    function clearSession() {
      setPasscode('');
      setName('');
      disconnect();
    }
    return () => {
      connection.current?.close();
      window.removeEventListener('hashchange', clearOnNavigation);
      window.removeEventListener('pagehide', clearSession);
      window.removeEventListener('focus', readCurrentChannel);
      document.removeEventListener('visibilitychange', readCurrentChannel);
    };
  }, []);

  const messages = messagesByChannel.get(online?.channel ?? '') ?? emptyMessages;
  useEffect(() => {
    if (stream.current && followMessages.current) stream.current.scrollTop = stream.current.scrollHeight;
  }, [messages, online?.channel]);

  function restoreDirectEntry(channel: string) {
    setHiddenDirects(old => {
      if (!old.has(channel)) return old;
      const next = new Set(old);
      next.delete(channel);
      return next;
    });
  }

  function onEvent(event: HostEvent) {
    if (event.type === 'message' || event.type === 'pat') {
      const session = current.current;
      if (session?.channels.some(channel => channel.id === event.channel)) {
        if (event.type === 'message' && event.sender.id !== session.self) restoreDirectEntry(event.channel);
        setMessagesByChannel(old => cacheMessage(old, event));
        const foreground = isForeground();
        setUnread(old => appendUnread(old, event, session, foreground));
        if (event.type === 'message' && event.offline_delivery) connection.current?.send({ type: 'direct_received', message_id: event.id });
      }
    }
    if (event.type === 'reaction') {
      setMessagesByChannel(old => {
        const cached = old.get(event.channel);
        if (!cached) return old;
        const updated = updateReactions(cached, event);
        return updated === cached ? old : new Map(old).set(event.channel, updated);
      });
    }
    if (event.type === 'state') {
      if (event.protocol !== channelProtocol) {
        disconnect('incompatibleProtocol');
        return;
      }
      const previous = current.current;
      current.current = event;
      setOnline(event);
      if (!event.members.some(member => member.id === event.self && member.muted)) {
        setError(message => message === 'channelMuted' ? '' : message);
      }
      const notices = event.notices;
      if (notices?.length) setNotices(queued => [...queued, ...notices]);
      if (!previous) {
        connection.current?.forgetIdentity();
        setChallenge('');
        setError('');
        setPhase('chat');
        goToChat(true);
      }
      const ids = new Set(event.channels.map(channel => channel.id));
      setHiddenDirects(old => {
        if (!old.size) return old;
        const remaining = [...old].filter(id => ids.has(id));
        return remaining.length === old.size ? old : new Set(remaining);
      });
      setMessagesByChannel(old => {
        const remaining = [...old].filter(([id]) => ids.has(id));
        return remaining.length === old.size ? old : new Map(remaining);
      });
      const foreground = isForeground();
      setUnread(old => {
        const remaining = [...old].filter(([id]) => ids.has(id));
        const joined = remaining.length === old.size ? old : new Map(remaining);
        return foreground ? clearUnread(joined, event.channel) : joined;
      });
      if (previous?.channel !== event.channel) {
        closeMenu();
        followMessages.current = true;
        setReply(null);
        setDialog(open => open && 'channelId' in open && open.channelId !== event.channel ? null : open);
      }
    }
    const operation = pending.current;
    if (operation && event.request_id === operation.id) {
      pending.current = null;
      setBusy(false);
      if (event.type !== 'error') operation.complete?.(event);
      else operation.failed?.();
    }
    if (event.type !== 'error') return;
    if (!current.current && event.code === 'identity_in_use' && event.challenge) {
      if (event.protocol !== channelProtocol) {
        disconnect('incompatibleProtocol');
        return;
      }
      setChallenge(event.challenge);
      setPhase('takeover');
      setError('');
      return;
    }
    const reason = hostErrorKey(event.code);
    if (current.current) setError(reason);
    else disconnect(reason);
  }

  const [cryptoReady, setCryptoReady] = useState(false);
  function loadEngine() {
    setError('');
    void warmCrypto().then(() => setCryptoReady(true), () => setError('cryptoLoad'));
  }
  useEffect(loadEngine, []);

  function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!cryptoReady || connection.current) return;
    try {
      const endpoint = addressForHost(address);
      const pin = normalizeFingerprint(fingerprint);
      setError('');
      connection.current = new Connection(endpoint, pin, {
        verified: () => setPhase('identity'),
        event: onEvent,
        closed: disconnect,
      });
      setPhase('connecting');
    } catch (problem) {
      setError(errorKey(problem, 'connectFailed'));
    }
  }

  function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const session = connection.current;
    if (!session || phase !== 'identity') return;
    try {
      const username = validateIdentity(name, passcode);
      setPhase('authenticating');
      setError('');
      // Let the busy state render before running the memory-hard derivation.
      setTimeout(() => {
        if (connection.current !== session) return;
        try { session.authenticate(username, passcode); }
        catch (problem) { disconnect(errorKey(problem, 'protocolError')); }
      }, 30);
    } catch (problem) {
      setError(errorKey(problem, 'protocolError'));
    }
  }

  function takeOver() {
    try {
      connection.current?.takeOver(challenge);
      setPhase('authenticating');
    } catch (problem) {
      disconnect(errorKey(problem, 'protocolError'));
    }
  }

  function send(input: object) {
    const session = connection.current;
    if (!session || pending.current) return false;
    try {
      session.send(input);
      setError('');
      return true;
    } catch (problem) {
      setError(errorKey(problem, 'protocolError'));
      return false;
    }
  }

  function request(input: ChannelRequest | MessageRequest | ReactionRequest, complete?: (event: Response) => void) {
    const id = requestId.current = (requestId.current % 0xffffffff) + 1;
    if (!send({ ...input, request_id: id })) return false;
    pending.current = { id, complete: event => {
      if (input.type === 'open_direct' && event.type === 'state') restoreDirectEntry(event.channel);
      complete?.(event);
    } };
    setBusy(true);
    return true;
  }

  function removeDirectEntry(channel: string) {
    function hide() {
      setHiddenDirects(old => new Set(old).add(channel));
      setUnread(old => clearUnread(old, channel));
    }
    if (current.current?.channel === channel) request({ type: 'select', channel: 'lobby' }, hide);
    else hide();
  }

  function upload(input: AttachmentStart, file: File, progress: (sent: number) => void, complete: () => void, failed: () => void) {
    const session = connection.current;
    if (!session || pending.current) return;
    const id = requestId.current = (requestId.current % 0xffffffff) + 1;
    pending.current = { id, complete, failed };
    setBusy(true);
    setError('');
    void session.sendAttachment(input, file, id, progress).catch(problem => {
      if (session !== connection.current || pending.current?.id !== id) return;
      pending.current = null;
      setBusy(false);
      failed();
      setError(errorKey(problem, 'attachmentInterrupted'));
    });
  }

  function showDialog(next: Dialog | null) {
    closeMenu();
    setError('');
    setDialog(next);
  }

  function discover(includePrivate: boolean, tab: DiscoveryTab = 'channels', offline = includeOffline) {
    if (request({ type: 'discover', include_private: includePrivate, include_offline: offline }, event => {
      if (event.type === 'discovery') setDialog(open => open?.kind === 'discover'
        ? { ...open, channels: event.channels ?? [], users: event.users ?? [] } : open);
    })) {
      setIncludeOffline(offline);
      setDialog({ kind: 'discover', includePrivate, tab, channels: [], users: [] });
    }
  }

  function listBans(channelId: string) {
    if (request({ type: 'list_bans', channel: channelId }, event => {
      if (event.type === 'bans' && current.current?.channel === channelId) {
        setDialog({ kind: 'bans', channelId, bans: event.bans ?? [] });
      }
    })) setDialog({ kind: 'bans', channelId, bans: [] });
  }

  if (phase !== 'chat' || !online) {
    return <div className="entry">
      <header className="site-bar"><Brand /><div className="header-actions">
        <a href={home + 'host/'}>{t('downloadHost')}</a>
        <LanguageSelect locale={locale} change={setLocale} />
        <ThemeSelect locale={locale} theme={theme} change={changeTheme} />
      </div></header>
      <main className="login">
        <div className="entry-heading"><span className="brand-mark large" aria-hidden="true"><i /></span>
          <h1>{t(phase === 'takeover' ? 'takeover' : phase === 'identity' ? 'identity' : 'joinChat')}</h1>
          <p>{t(phase === 'identity' ? 'verified' : phase === 'takeover' ? 'takeoverIntro' : 'connectIntro')}</p>
        </div>
        {phase === 'address' && <form onSubmit={connect} autoComplete="off">
          <label>{t('hostAddress')}
            <input value={address} onChange={e => setAddress(e.target.value)} onPaste={event => {
              const copied = hostAddressFromPaste(event.clipboardData.getData('text'));
              if (copied) {
                event.preventDefault();
                setAddress(copied);
              }
            }} placeholder={`192.168.1.20:${defaultHostPort}`}
              aria-describedby="host-address-hint" required spellCheck={false} />
            <small id="host-address-hint">{t('hostPortHint', { port: defaultHostPort })}</small>
          </label>
          <label>{t('hostFingerprint')}
            <FingerprintInput value={fingerprint} change={setFingerprint}
              invalid={error === 'invalidFingerprint'} reject={() => setError('invalidFingerprint')} />
            <small id="fingerprint-hint">{t('fingerprintHint')}</small>
          </label>
          <button className="primary" disabled={!cryptoReady}>{t('connectHost')}</button>
          {!cryptoReady && (error ? <button type="button" className="quiet" onClick={loadEngine}>{t('reloadCrypto')}</button> :
            <span className="muted" role="status">{t('loadingCrypto')}</span>)}
        </form>}
        {phase === 'identity' && <form onSubmit={login} autoComplete="off">
          <label>{t('username')}<input value={name} onChange={e => setName(e.target.value)} required autoComplete="off" /></label>
          <label>{t('passcode')}<input type="password" value={passcode} onChange={e => setPasscode(e.target.value)} required autoComplete="off" /></label>
          <small>{t('passcodeHint')}</small>
          <button className="primary">{t('enterLobby')}</button>
        </form>}
        {phase === 'takeover' && <><p>{t('takeoverHint')}</p>
          <button className="primary" onClick={takeOver}>{t('confirmTakeover')}</button></>}
        {(phase === 'connecting' || phase === 'authenticating') && <p role="status">{t(phase)}</p>}
        {phase !== 'address' && <button className="quiet" onClick={() => disconnect()}>{t('cancel')}</button>}
        {error && <p className="error" role="alert">{t(error, { host: hostVersion ?? '', web: agoraVersion })}</p>}
        {(error === 'hostOutdated' || error === 'hostVersionUnavailable') &&
          <a className="primary" href={home + 'host/'}>{t('downloadHost')}</a>}
      </main>
      <footer className="entry-footer">{t('footer')}</footer>
    </div>;
  }

  const active = online.channels.find(channel => channel.id === online.channel);
  const self = online.members.find(member => member.id === online.self);
  const ownsActive = active?.owner === online.self;
  const visibleMessageIds = new Set(messages.filter(message => message.type === 'message').map(message => message.id));
  function userActions(id: string) {
    return [
      { label: t('privateChat'), disabled: busy, run: () => request({ type: 'open_direct', target: id }, () => showDialog(null)) },
      { label: t('pat'), disabled: busy || Boolean(active?.direct_peer || self?.muted) || !online?.members.some(member => member.id === id),
        run: () => { if (active) request({ type: 'pat', channel: active.id, target: id }, () => showDialog(null)); } },
    ];
  }

  function jumpToMessage(id: string) {
    const target = document.getElementById(`message-${id}`);
    if (!target) return;
    followMessages.current = false;
    target.scrollIntoView({ block: 'center' });
    target.focus({ preventScroll: true });
  }

  return <div className={resizing ? 'workspace is-resizing' : 'workspace'}
    style={sidebarWidth === undefined ? undefined : { '--sidebar-width': `${sidebarWidth}px` } as CSSProperties}>
    <aside className="sidebar" ref={sidebar}>
      <header><Brand linked={false} /><div className="header-actions">
        <button className="icon-button" aria-label={t('addChat')} title={t('addChat')} disabled={busy} onClick={() => showDialog({ kind: 'add' })}>＋</button>
      </div></header>
      <nav aria-label={t('chats')}>
        <p className="list-title">{t('chats')}</p>
        {online.channels.filter(channel => !hiddenDirects.has(channel.id)).map(channel => <button key={channel.id} className={`channel ${channel.id === online.channel ? 'selected' : ''}`}
          aria-current={channel.id === online.channel ? 'true' : undefined} disabled={busy}
          onContextMenu={channel.direct_peer ? event => openMenu(event, [
            { label: t('removeDirectEntry'), danger: true, run: () => removeDirectEntry(channel.id) },
          ]) : channel.id !== 'lobby' ? event => openMenu(event, [
            { label: t('leaveChannel'), danger: true, run: () => showDialog({ kind: 'leave', channelId: channel.id }) },
          ]) : undefined}
          onClick={() => { if (channel.id !== online.channel) request({ type: 'select', channel: channel.id }); }}>
          <ChannelLabel channel={channel} t={t} />
          {unread.has(channel.id) && <span className="unread-count" aria-label={t(
            unread.get(channel.id)?.mentioned ? 'unreadMention' : 'unreadMessages',
            { count: unread.get(channel.id)?.count ?? 0 },
          )}>
            {unread.get(channel.id)?.mentioned && '@ '}{unread.get(channel.id)?.count}
          </span>}
          {!channel.direct_peer && <span className="count" aria-label={t('online', { count: channel.count })}>{channel.count}</span>}
        </button>)}
      </nav>
      <div className="account"><PersonalAvatar member={self} /><span className="channel-label"><strong><span className="copyable">{self?.name}</span></strong><small><span className="copyable">{self?.word}</span></small></span>
        <button type="button" className="square-action disconnect" aria-label={t('disconnect')} title={t('disconnect')}
          disabled={busy} onClick={() => showDialog({ kind: 'disconnect' })}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button></div>
    </aside>
    <div className="workspace-divider" aria-hidden="true"
      onPointerDown={event => {
        if (event.pointerType !== 'mouse' || event.button !== 0 || !sidebar.current) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { pointerId: event.pointerId, startX: event.clientX, width: sidebar.current.getBoundingClientRect().width };
        setResizing(true);
      }}
      onPointerMove={event => {
        const start = drag.current;
        if (start?.pointerId !== event.pointerId) return;
        setSidebarWidth(Math.max(0, start.width + event.clientX - start.startX));
      }}
      onLostPointerCapture={event => {
        if (drag.current?.pointerId !== event.pointerId) return;
        // Retain the actual width if the pointer went beyond the layout limits.
        setSidebarWidth(sidebar.current?.getBoundingClientRect().width);
        drag.current = null;
        setResizing(false);
      }} />
    <main className="conversation">
      <header className="chat-header">
        <div className="channel-label"><strong onContextMenu={active?.direct_peer
          ? event => openMenu(event, userActions(active.direct_peer!.id)) : undefined}>{active && channelTitle(active, t)}
          {active?.direct_peer && <span className={`presence-dot ${active.count > 1 ? 'online' : 'offline'}`}
            role="img" aria-label={t(active.count > 1 ? 'userOnline' : 'userOffline')}
            title={t(active.count > 1 ? 'userOnline' : 'userOffline')} />}
        </strong>
          {active?.direct_peer ? <small className="copyable">{active.direct_peer.word}</small> :
            <button className="member-link" disabled={busy} onClick={() => showDialog({ kind: 'members', channelId: online.channel })}>
            {t('online', { count: online.members.length })}
          </button>}
        </div>
        <div className="header-actions chat-actions">
          {ownsActive && <button type="button" className="square-action header-picker-trigger" disabled={busy}
            aria-label={t('channelSettings')} title={t('channelSettings')}
            onClick={() => showDialog({ kind: 'settings', channelId: online.channel })}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m9.4 4 .6-2h4l.6 2 1.7 1 2-.5 2 3.5-1.4 1.5v2l1.4 1.5-2 3.5-2-.5-1.7 1-.6 2h-4l-.6-2-1.7-1-2 .5-2-3.5 1.4-1.5v-2L3.7 8l2-3.5 2 .5Z" transform="translate(0 1.5)" />
              <circle cx="12" cy="12" r="2.7" />
            </svg>
          </button>}
          {active && active.id !== 'lobby' && !active.direct_peer && <button type="button" className="square-action leave-channel danger-text"
            disabled={busy} aria-label={t('leaveChannel')} title={t('leaveChannel')}
            onClick={() => showDialog({ kind: 'leave', channelId: active.id })}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10 17l5-5-5-5m5 5H3m10-8h5a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3h-5" />
            </svg>
          </button>}
          <LanguageSelect locale={locale} change={setLocale} />
          <ThemeSelect locale={locale} theme={theme} change={changeTheme} />
        </div>
      </header>
      <div className="chat-stream" ref={stream} aria-label={t('liveMessages')} role="log" aria-live="polite"
        onScroll={event => {
          const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
          followMessages.current = scrollHeight - scrollTop - clientHeight <= 24;
        }}>
        <div className="chat-notice">{t('history')}</div>
        {messages.map(message => {
          if (message.type === 'pat') return <div key={message.id}
            className={`chat-notice pat-notice${message.target.id === online.self ? ' addressed' : ''}`}>
            {message.sender.id === online.self
              ? t('patSent', { name: message.target.name })
              : t('patReceived', { name: message.sender.name })}
          </div>;
          const { id, reply_to: originalId } = message;
          return <MessageBubble key={id} busy={busy}
            message={message} self={online.self} locale={locale} t={t}
            openMenu={openMenu} userActions={userActions}
            reactionsDisabled={Boolean(self?.muted || (active?.direct_peer && active.count < 2))}
            onReply={() => setReply({ id, quote: quoteMessage(message) })}
            onReact={(emoji, active) => request({ type: 'react', channel: online.channel, message_id: id, emoji, active })}
            onJump={originalId && visibleMessageIds.has(originalId) ? () => jumpToMessage(originalId) : undefined} />;
        })}
      </div>
      {error && !dialog && !(error === 'channelMuted' && self?.muted) && <div className="chat-error error" role="alert">{t(error)}</div>}
      {self?.muted && <p className="chat-error muted composer-muted" role="status">{t('channelMuted')}</p>}
      <Composer key={online.channel} channel={online.channel} members={online.members} muted={self?.muted === true}
        canMentionAll={ownsActive || self?.admin === true}
        requestID={(requestId.current % 0xffffffff) + 1} reply={reply} cancelReply={() => setReply(null)} busy={busy} t={t}
        locale={locale} send={request} upload={upload} />
    </main>
    {dialog && <ChannelDialog key={dialog.kind} dialog={dialog} online={online} active={active}
      t={t} busy={busy} error={error} show={showDialog} discover={discover} listBans={listBans} includeOffline={includeOffline}
      openMenu={openMenu} userActions={userActions} menu={menu} closeMenu={closeMenu}
      disconnect={() => disconnect()}
      submit={(input, complete = () => setDialog(null)) => request(input, event => {
        if ('channelId' in dialog && event.type === 'state' && dialog.channelId !== event.channel) setDialog(null);
        else complete();
      })} />}
    {!dialog && menu && <ContextMenu menu={menu} close={closeMenu} />}
    {!busy && notices.length > 0 && <ChannelNoticeDialog notices={notices} t={t} close={() => setNotices([])} />}
  </div>;
}

function FingerprintInput({ value, change, invalid, reject }: {
  value: string; change(value: string): void; invalid: boolean; reject(): void;
}) {
  const [selection, setSelection] = useState({ start: value.length, end: value.length });
  const updateSelection = (input: HTMLInputElement) => {
    setSelection({ start: input.selectionStart ?? 0, end: input.selectionEnd ?? 0 });
  };
  return <span className="fingerprint-field">
    <span className="fingerprint-slots" aria-hidden="true">
      {Array.from({ length: 8 }, (_, position) => <span key={position} className="fingerprint-slot"
        data-active={position === Math.min(selection.start, 7)}
        data-selected={position >= selection.start && position < selection.end}>
        {value[position]?.toUpperCase()}
      </span>)}
      <span className="fingerprint-dash">-</span>
    </span>
    <input value={value} aria-describedby="fingerprint-hint" aria-invalid={invalid} required
      autoCapitalize="characters" autoComplete="off" spellCheck={false}
      onSelect={event => updateSelection(event.currentTarget)}
      onChange={event => {
        const input = event.currentTarget;
        const characters = input.value.replace(/[\s-]/g, '');
        if (characters.length > 8) {
          // Reject an overlong code instead of accepting its first eight characters.
          change('');
          reject();
          setSelection({ start: 0, end: 0 });
          return;
        }
        const start = input.value.slice(0, input.selectionStart ?? 0).replace(/[\s-]/g, '').length;
        change(characters);
        setSelection({ start, end: start });
      }} />
  </span>;
}

createRoot(document.getElementById('root')!).render(<App />);
