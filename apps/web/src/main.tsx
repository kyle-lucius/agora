import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Brand, home } from './brand';
import { Connection, warmCrypto } from './connection';
import { addressForHost, defaultHostPort, draftFits, hostAddressFromPaste, hostErrorKey, normalizeFingerprint, utf8, validateIdentity,
  type Channel, type HostEvent, type Message, type State } from './protocol';
import { LanguageSelect, useLanguage } from './language';
import { errorKey, type MessageKey } from './locales';
import './style.css';

type Phase = 'address' | 'connecting' | 'identity' | 'authenticating' | 'takeover' | 'chat';
type Dialog = { kind: 'create' } | { kind: 'join'; channel: Channel } | { kind: 'members' };

function goToChat(active: boolean) {
  history.replaceState(null, '', active ? '#/app' : home);
}

function App() {
  const { locale, setLocale, t } = useLanguage('joinChat');
  const connection = useRef<Connection | null>(null);
  const current = useRef<State | null>(null);
  const pending = useRef(false);
  const [phase, setPhase] = useState<Phase>('address');
  const [online, setOnline] = useState<State | null>(null);
  const [address, setAddress] = useState('');
  const [fingerprint, setFingerprint] = useState('');
  const [name, setName] = useState('');
  const [passcode, setPasscode] = useState('');
  const [challenge, setChallenge] = useState('');
  const [error, setError] = useState<MessageKey | ''>('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>();
  const [resizing, setResizing] = useState(false);
  const sidebar = useRef<HTMLElement>(null);
  const drag = useRef<{ pointerId: number; startX: number; width: number } | null>(null);
  const stream = useRef<HTMLDivElement>(null);

  function disconnect(message: MessageKey | '' = '') {
    connection.current?.close();
    connection.current = null;
    current.current = null;
    pending.current = false;
    setOnline(null);
    setMessages([]);
    setDraft('');
    setDialog(null);
    setBusy(false);
    drag.current = null;
    setResizing(false);
    setChallenge('');
    setPhase('address');
    setError(message);
    goToChat(false);
  }

  useEffect(() => {
    goToChat(false);
    function clearOnNavigation() {
      if (location.hash !== '#/app' || !current.current) disconnect();
    }
    window.addEventListener('hashchange', clearOnNavigation);
    window.addEventListener('pagehide', clearSession);
    function clearSession() {
      setPasscode('');
      setName('');
      disconnect();
    }
    return () => {
      connection.current?.close();
      window.removeEventListener('hashchange', clearOnNavigation);
      window.removeEventListener('pagehide', clearSession);
    };
  }, []);

  useEffect(() => {
    if (stream.current) stream.current.scrollTop = stream.current.scrollHeight;
  }, [messages, online?.channel]);

  function onEvent(event: HostEvent) {
    if (event.type === 'state') {
      const previous = current.current;
      current.current = event;
      setOnline(event);
      if (!previous) {
        connection.current?.forgetIdentity();
        setChallenge('');
        setError('');
        setPhase('chat');
        goToChat(true);
      }
      if (previous?.channel !== event.channel) {
        pending.current = false;
        setBusy(false);
        setDialog(null);
        setError('');
        setDraft('');
        setMessages([]);
      }
      return;
    }
    if (event.type === 'message') {
      if (current.current?.channel === event.channel) {
        setMessages(items => [...items.slice(-299), event]);
      }
      return;
    }
    if (!current.current && event.code === 'identity_in_use' && event.challenge) {
      setChallenge(event.challenge);
      setPhase('takeover');
      setError('');
      return;
    }
    const reason = hostErrorKey(event.code);
    if (!current.current) {
      disconnect(reason);
      return;
    }
    pending.current = false;
    setBusy(false);
    setError(reason);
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

  function send(input: object, switching = false) {
    const session = connection.current;
    if (!session || pending.current) return false;
    try {
      session.send(input);
      setError('');
      if (switching) {
        pending.current = true;
        setBusy(true);
      }
      return true;
    } catch (problem) {
      setError(errorKey(problem, 'protocolError'));
      return false;
    }
  }

  function choose(channel: Channel) {
    if (channel.id === online?.channel || pending.current) return;
    setError('');
    if (channel.locked) setDialog({ kind: 'join', channel });
    else send({ type: 'join', channel: channel.id }, true);
  }

  function submitChannel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const password = String(values.get('password') ?? '');
    if (utf8.encode(password).length > 128) {
      setError('invalidChannelPassword');
      return;
    }
    if (dialog?.kind === 'create') {
      const title = String(values.get('name') ?? '').trim();
      if (!title || utf8.encode(title).length > 96) {
        setError('invalidChannelName');
        return;
      }
      const description = String(values.get('description') ?? '').trim();
      if (utf8.encode(description).length > 160 || /\p{Cc}/u.test(description)) {
        setError('invalidChannelDescription');
        return;
      }
      send({ type: 'create', name: title, description, password }, true);
    } else if (dialog?.kind === 'join') {
      send({ type: 'join', channel: dialog.channel.id, password }, true);
    }
  }

  if (phase !== 'chat' || !online) {
    return <div className="entry">
      <header className="site-bar"><Brand /><div className="header-actions">
        <a href={home + 'host/'}>{t('downloadHost')}</a>
        <LanguageSelect locale={locale} change={setLocale} />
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
        {error && <p className="error" role="alert">{t(error)}</p>}
      </main>
      <footer className="entry-footer">{t('footer')}</footer>
    </div>;
  }

  const active = online.channels.find(channel => channel.id === online.channel);
  const channelTitle = (channel: Channel) => channel.id === 'lobby' ? t('lobby') : channel.name;
  const self = online.members.find(member => member.id === online.self);
  function closeDialog() {
    if (pending.current) return;
    setError('');
    setDialog(null);
  }

  return <div className={resizing ? 'workspace is-resizing' : 'workspace'}
    style={sidebarWidth === undefined ? undefined : { '--sidebar-width': `${sidebarWidth}px` } as CSSProperties}>
    <aside className="sidebar" ref={sidebar}>
      <header><Brand linked={false} /><div className="header-actions">
        <button className="icon-button" aria-label={t('createChannel')} title={t('createChannel')} disabled={busy} onClick={() => { setError(''); setDialog({ kind: 'create' }); }}>＋</button>
      </div></header>
      <nav aria-label={t('channels')}>
        <p className="list-title">{t('channels')}</p>
        {online.channels.map(channel => <button key={channel.id} className={`channel ${channel.id === online.channel ? 'selected' : ''}`}
          aria-current={channel.id === online.channel ? 'true' : undefined} disabled={busy} onClick={() => choose(channel)}>
          <span className={`avatar ${channel.id === 'lobby' ? 'lobby' : ''}`} aria-hidden="true">{channel.id === 'lobby' ?
            <svg className="hub-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
              <path d="M10 10 6 6m8 4 4-4m-8 8-4 4m8-4 4 4" />
              <circle cx="12" cy="12" r="3" /><circle cx="4.5" cy="4.5" r="1.6" /><circle cx="19.5" cy="4.5" r="1.6" />
              <circle cx="4.5" cy="19.5" r="1.6" /><circle cx="19.5" cy="19.5" r="1.6" />
            </svg> : '#'}</span>
          <span className="channel-label">
            <strong>{channelTitle(channel)}{channel.locked && <span className="channel-lock" role="img" aria-label={t('locked')}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3" />
              </svg>
            </span>}</strong>
            <small className="channel-description">{channel.id === 'lobby' ? t('hubDescription') : channel.description}</small>
          </span>
          <span className="count" aria-label={t('online', { count: channel.count })}>{channel.count}</span>
        </button>)}
      </nav>
      <div className="account"><span className="avatar personal">{self?.name.slice(0, 1)}</span><span className="channel-label"><strong><span className="copyable">{self?.name}</span></strong><small><span className="copyable">{self?.word}</span></small></span>
        <button type="button" className="square-action disconnect" aria-label={t('disconnect')} title={t('disconnect')} onClick={() => disconnect()}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10 17l5-5-5-5m5 5H3m10-8h5a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3h-5" />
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
        <div className="channel-label"><strong>{active && channelTitle(active)}</strong><button className="member-link" onClick={() => { setError(''); setDialog({ kind: 'members' }); }}>{t('online', { count: online.members.length })}</button></div>
        <div className="header-actions chat-actions"><span className="connected">{t('encrypted')}</span><LanguageSelect locale={locale} change={setLocale} /></div>
      </header>
      <div className="chat-stream" ref={stream} aria-label={t('liveMessages')} role="log" aria-live="polite">
        <div className="chat-notice">{t('history')}</div>
        {messages.map((message, index) => <article className={`bubble ${message.sender.id === online.self ? 'own' : ''}`} key={index}>
          <div className="sender"><span className="copyable">{message.sender.name}</span>{' '}<small className="copyable">{message.sender.word}</small></div>
          <p className="copyable">{message.text}</p><time dateTime={message.time}><span className="copyable">{new Date(message.time).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}</span></time>
        </article>)}
      </div>
      {error && !dialog && <div className="chat-error error" role="alert">{t(error)}</div>}
      <form className="composer" onSubmit={e => { e.preventDefault(); if (draft.trim() && draftFits(draft) && send({ type: 'message', text: draft })) setDraft(''); }}>
        <input aria-label={t('message')} placeholder={t('writeMessage')} autoComplete="off" value={draft} onChange={e => setDraft(e.target.value)} />
        <button type="submit" className="primary square-action" aria-label={t('sendMessage')} title={t('sendMessage')} disabled={busy || !draft.trim() || !draftFits(draft)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13" />
          </svg>
        </button>
      </form>
      {!draftFits(draft) && <small className="chat-error error" role="status">{t('messageTooLong')}</small>}
    </main>
    {dialog && <Modal close={closeDialog} closeLabel={t('close')} busy={busy}
      title={dialog.kind === 'members' ? t('onlineMembers') :
        dialog.kind === 'create' ? t('createChannel') : t('joinNamed', { name: channelTitle(dialog.channel) })}>
      {dialog.kind === 'members' ?
        <ul className="members">{online.members.map(member => <li key={member.id}><span className="avatar personal">{member.name.slice(0, 1)}</span><span className="channel-label"><strong><span className="copyable">{member.name}</span></strong><small><span className="copyable">{member.word}</span>{member.id === online.self ? ' · ' + t('you') : ''}</small></span></li>)}</ul>
      : (
        <form onSubmit={submitChannel} autoComplete="off">
          {dialog.kind === 'create' && <label>{t('channelName')}<input name="name" required autoFocus disabled={busy} /></label>}
          {dialog.kind === 'create' && <label>{t('channelDescription')}<input name="description" disabled={busy} /></label>}
          <label>{t(dialog.kind === 'create' ? 'optionalPassword' : 'channelPassword')}<input name="password" type="password" autoFocus={dialog.kind === 'join'} required={dialog.kind === 'join'} disabled={busy} /></label>
          <small>{t('passwordVisibility')}</small>
          {error && <p className="error" role="alert">{t(error)}</p>}
          <button className="primary" disabled={busy}>{t(dialog.kind === 'create' ? 'createAndJoin' : 'joinChannel')}</button>
        </form>
      )}
    </Modal>}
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

function Modal({ children, close, title, closeLabel, busy }: {
  children: React.ReactNode; close(): void; title: string; closeLabel: string; busy: boolean;
}) {
  const node = useRef<HTMLDialogElement>(null);
  useEffect(() => { node.current?.showModal(); }, []);
  return <dialog ref={node} onCancel={event => { event.preventDefault(); close(); }} aria-labelledby="chat-dialog-title">
    <div className="dialog-heading">
      <h2 id="chat-dialog-title">{title}</h2>
      <button type="button" className="dialog-close" aria-label={closeLabel} title={closeLabel} disabled={busy} onClick={close}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
          <path d="m6 6 12 12M18 6 6 18" />
        </svg>
      </button>
    </div>
    {children}
  </dialog>;
}

createRoot(document.getElementById('root')!).render(<App />);
