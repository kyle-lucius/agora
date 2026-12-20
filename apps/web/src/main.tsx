import { Toolbox, type ToolboxHandle } from './toolbox/toolbox';
import { tabLimit, tabsReducer, toastFor } from './toolbox/model';
import { PrankOverlay } from './prank';
import { ActionIcon } from './action-icon';
import { useCallback, useEffect, useReducer, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import './disable-native-context-menu';
import { agoraVersion, Brand, BrandMark, home } from './brand';
import { PersonalAvatar } from './avatar';
import { ContextMenu, type Menu, type MenuAction, type OpenMenu } from './context-menu';
import { Connection, warmCrypto } from './connection';
import { MemberPane } from './member-pane';
import { ChannelAvatar, channelDescription, ChannelDialog, ChannelLabel, ChannelNoticeDialog, channelTitle, type Dialog } from './channels';
import { addressForHost, channelProtocol, defaultHostPort, hostAddressFromPaste, hostErrorKey, normalizeFingerprint, validateIdentity,
  type AttachmentStart,
  type Bans, type Channel, type ChannelNotice, type ChannelRequest, type Discovery, type HostEvent, type Message, type MessageRequest, type Pat, type Prank, type PrankSent,
  type ReactionEvent, type ReactionRequest, type State } from './protocol';
import { LanguageSelect, useLanguage } from './language';
import { ThemeSelect, useTheme } from './theme';
import { errorKey, type MessageKey } from './locales';
import { Composer, MessageBubble } from './message-view';
import { continuesGroup, cacheMessage, appendUnread, quoteMessage, updateReactions, type ChatEntry, type ReplyTarget, type Unread } from './messages';
import { useParty } from './party';
import './style.css';

const sections = [
  { id: 'channels', icon: 'hash', add: 'discoverChannels' },
  { id: 'privateChat', icon: 'chat', add: 'discoverUsers' },
  { id: 'party', icon: 'game', add: 'party' },
  { id: 'toolbox', icon: 'toolbox', add: 'toolNew' },
] as const;
type Section = typeof sections[number]['id'];
type Phase = 'address' | 'connecting' | 'identity' | 'authenticating' | 'takeover' | 'chat';
type Response = PrankSent | State | Discovery | Bans | Message | Pat | ReactionEvent;
const emptyMessages: ChatEntry[] = [];
const exampleHostAddress = `192.168.1.20:${defaultHostPort}`;

function isForeground() {
  return document.visibilityState === 'visible' && document.hasFocus();
}

function clearUnread(unread: Map<string, Unread>, channel: string) {
  if (!unread.has(channel)) return unread;
  const next = new Map(unread);
  next.delete(channel);
  return next;
}

// Only the local Party launcher supplies the fingerprint of its child Host.
const localPin = import.meta.env.DEV && location.hostname === '127.0.0.1'
  ? import.meta.env.VITE_PARTY_PIN : undefined;
const play = localPin ? new URLSearchParams(location.search).get('play') : null;

function goToChat(active: boolean) {
  history.replaceState(null, '', active ? '#/app' : home + (play === null ? '' : location.search));
}

function App() {
  const toolbox = useRef<ToolboxHandle>(null);
  const [tabs, dispatchTab] = useReducer(tabsReducer, { items: [] });
  const [suspended, setSuspended] = useState<State>();
  const recentIds = useRef(new Set<string>());
  const [unread, setUnread] = useState(new Map<string, Unread>());
  const unreadTotal = [...unread.values()].reduce((total, channel) => total + channel.count, 0);
  const hasUnread = unreadTotal > 0;
  useEffect(() => {
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!icon) return;
    icon.href = home + (hasUnread ? 'icons/agora-unread.svg' : 'icons/agora.svg');
  }, [hasUnread]);
  const { locale, setLocale, t } = useLanguage('joinChat', unreadTotal, !!suspended);
  const { theme, changeTheme } = useTheme();
  const connection = useRef<Connection | null>(null);
  const party = useParty(t, locale, setLocale, theme, input => connection.current?.send(input));
  const guest = useRef(false);
  const receiver = useRef(party.receive);
  receiver.current = party.receive;
  const current = useRef<State | null>(null);
  const pending = useRef<{ id: number; complete?: (event: Response) => void; failed?: () => void } | null>(null);
  const requestId = useRef(0);
  const [phase, setPhase] = useState<Phase>('address');
  const [live, setOnline] = useState<State | null>(null);
  // Host can change the selected channel when poked. Keep the suspended composer mounted.
  const online = suspended ?? live;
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
  const [toolList, setToolList] = useState<HTMLDivElement | null>(null);
  const [section, setSection] = useState<Section>('channels');
  const active = online?.channels.find(channel => channel.id === online.channel);
  const chatSection = active?.direct_peer ? 'privateChat' : 'channels';
  useEffect(() => {
    setSection(suspended ? 'toolbox' : party.active ? 'party' : chatSection);
  }, [suspended, party.active, active?.id, chatSection]);
  const [sidebarWidth, setSidebarWidth] = useState<number>();
  const [resizing, setResizing] = useState(false);
  const sidebar = useRef<HTMLElement>(null);
  const drag = useRef<{ pointerId: number; startX: number; width: number } | null>(null);
  const stream = useRef<HTMLDivElement>(null);
  const followMessages = useRef(true);
  const [prank, setPrank] = useState<{ event: Prank; foreground: boolean }>();
  const mutedPranks = useRef(new Set<string>());
  const dismissPrank = useCallback(() => setPrank(undefined), []);
  const pokeFlash = useRef<HTMLDivElement>(null);
  const pokeAnimation = useRef<Animation | null>(null);

  function flashPoke() {
    const overlay = pokeFlash.current;
    if (!overlay || pokeAnimation.current?.playState === 'running') return;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    pokeAnimation.current = overlay.animate(
      reducedMotion ? [{ opacity: 1 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }],
      { duration: 1000, easing: 'ease-out' },
    );
  }

  function disconnect(message: MessageKey | '' = '', version?: string) {
    connection.current?.close();
    guest.current = false;
    party.reset();
    connection.current = null;
    current.current = null;
    pending.current = null;
    setOnline(null);
    setSuspended(undefined);
    dispatchTab({ type: 'reset' });
    recentIds.current.clear();
    setMessagesByChannel(new Map());
    setHiddenDirects(new Set());
    setReply(null);
    setUnread(new Map());
    setDialog(null);
    closeMenu();
    setIncludeOffline(false);
    setNotices([]);
    setBusy(false);
    mutedPranks.current.clear();
    dismissPrank();
    pokeAnimation.current?.cancel();
    pokeAnimation.current = null;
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
      if (channel && !party.playing.current && !toolbox.current?.visible && isForeground()) setUnread(old => clearUnread(old, channel));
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

  // The editor and side panes can resize the scroll area without a new message.
  useEffect(() => {
    const node = stream.current;
    if (!node) return;
    const observer = new ResizeObserver(() => {
      if (!node.clientHeight) return;
      // A shrinking editor can expose the whole history without firing a scroll event.
      if (node.scrollHeight <= node.clientHeight) followMessages.current = true;
      if (followMessages.current) node.scrollTop = node.scrollHeight;
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [phase]);

  function restoreDirectEntry(channel: string) {
    setHiddenDirects(old => {
      if (!old.has(channel)) return old;
      const next = new Set(old);
      next.delete(channel);
      return next;
    });
  }

  function onEvent(event: HostEvent) {
    if (event.type === 'prank') {
      if (current.current && !mutedPranks.current.has(event.sender.id)) {
        if (toolbox.current?.visible) {
          const item = toastFor(event, current.current);
          if (item) toolbox.current.notify(item);
          return;
        }
        closeMenu();
        setPrank({ event, foreground: isForeground() });
      }
      return;
    }
    if (event.type === 'message' || event.type === 'pat') {
      const session = current.current;
      if (session?.channels.some(channel => channel.id === event.channel)) {
        if (event.type === 'message' && event.offline_delivery) connection.current?.send({ type: 'direct_received', message_id: event.id });
        if (event.sender.id !== session.self) {
          const key = JSON.stringify([event.channel, event.id]);
          const recent = recentIds.current;
          if (recent.has(key)) return;
          recent.add(key);
          if (recent.size > 1024) recent.delete(recent.values().next().value!);
        }
        if (toolbox.current?.visible) {
          const item = toastFor(event, session);
          if (item) toolbox.current.notify(item);
        }
        if (event.type === 'message' && event.sender.id !== session.self) restoreDirectEntry(event.channel);
        setMessagesByChannel(old => cacheMessage(old, event));
        const foreground = !party.playing.current && !toolbox.current?.visible && isForeground();
        setUnread(old => appendUnread(old, event, session, foreground));
        if (!toolbox.current?.visible && event.type === 'pat' && event.target.id === session.self) flashPoke();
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
        if (guest.current) {
          if (play === 'library') party.open('library');
          else party.quickPlay(play === 'draw' ? 'draw' : 'tanks');
        }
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
      const foreground = !party.playing.current && !toolbox.current?.visible && isForeground();
      setUnread(old => {
        const remaining = [...old].filter(([id]) => ids.has(id));
        const joined = remaining.length === old.size ? old : new Map(remaining);
        return foreground ? clearUnread(joined, event.channel) : joined;
      });
      if (!toolbox.current?.visible && previous?.channel !== event.channel) {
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

  useEffect(() => {
    if (cryptoReady && play !== null) startConnection('127.0.0.1:6766', localPin, true);
  }, [cryptoReady]);

  function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startConnection(address, fingerprint, false);
  }

  function startConnection(address: string, fingerprint: string, temporary: boolean) {
    if (!cryptoReady || connection.current) return;
    try {
      const endpoint = addressForHost(address);
      const pin = normalizeFingerprint(fingerprint);
      setError('');
      connection.current = new Connection(endpoint, pin, {
        verified: () => {
          if (!temporary) return setPhase('identity');
          guest.current = true;
          setPhase('authenticating');
          const player = 'P-' + crypto.randomUUID().slice(0, 6);
          connection.current?.authenticate(player, crypto.randomUUID());
        },
        event: onEvent,
        party: event => void receiver.current(event),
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
      const opensChat = ['open_direct', 'create', 'subscribe', 'join_shared_channel'].includes(input.type);
      if (event.type === 'state' && (opensChat || (input.type === 'select' && !toolbox.current?.visible))) {
        party.focus(false);
        if (toolbox.current?.visible) {
          if (event.channel !== suspended?.channel) {
            setReply(null);
            followMessages.current = true;
          }
          setSuspended(undefined);
          if (isForeground()) setUnread(old => clearUnread(old, event.channel));
        }
      }
      if (input.type === 'open_direct' && event.type === 'state') {
        setSection('privateChat');
        restoreDirectEntry(event.channel);
      }
      complete?.(event);
    } };
    setBusy(true);
    return true;
  }

  function resumeAgora(target?: string, onResume?: () => void) {
    const session = current.current;
    if (!session || !suspended) return;
    const requested = target ?? suspended.channel;
    const available = session.channels.some(channel => channel.id === requested);
    if (target && !available) {
      toolbox.current?.unavailable();
      return;
    }
    const destination = available ? requested : session.channel;
    const resume = () => {
      const latest = current.current;
      if (!latest) return;
      if (target) {
        setSection(latest.channels.find(entry => entry.id === target)?.direct_peer ? 'privateChat' : 'channels');
        party.focus(false);
        restoreDirectEntry(latest.channel);
      }
      if (latest.channel !== suspended.channel) {
        setReply(null);
        followMessages.current = true;
      }
      setSuspended(undefined);
      onResume?.();
      if (!party.playing.current && isForeground()) setUnread(old => clearUnread(old, latest.channel));
    };
    if (session.channel === destination) return resume();
    const failed = () => {
      if (target) toolbox.current?.unavailable();
      else resume();
    };
    if (!request({ type: 'select', channel: destination }, resume)) failed();
    else if (pending.current) pending.current.failed = failed;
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

  function discoverChannels(includePrivate: boolean) {
    if (request({ type: 'discover', include_private: includePrivate, include_offline: false }, event => {
      if (event.type === 'discovery') setDialog(open => open?.kind === 'discoverChannels'
        ? { ...open, channels: event.channels ?? [] } : open);
    })) showDialog({ kind: 'discoverChannels', includePrivate, channels: [] });
  }

  function discoverUsers(offline = includeOffline) {
    if (request({ type: 'discover', include_private: false, include_offline: offline }, event => {
      if (event.type === 'discovery') setDialog(open => open?.kind === 'discoverUsers'
        ? { ...open, users: event.users ?? [] } : open);
    })) {
      setIncludeOffline(offline);
      showDialog({ kind: 'discoverUsers', users: [] });
    }
  }

  function listBans(channelId: string) {
    if (request({ type: 'list_bans', channel: channelId }, event => {
      if (event.type === 'bans' && current.current?.channel === channelId) {
        setDialog({ kind: 'bans', channelId, bans: event.bans ?? [] });
      }
    })) setDialog({ kind: 'bans', channelId, bans: [] });
  }

  if (phase !== 'chat' || !online || !live) {
    return <div className="entry">
      <header className="site-bar"><Brand /><div className="header-actions">
        <a href={home + 'host/'}>{t('downloadHost')}</a>
        <LanguageSelect locale={locale} change={setLocale} />
        <ThemeSelect locale={locale} theme={theme} change={changeTheme} />
      </div></header>
      <main className="login">
        <div className="login-panel">
          <div className="entry-heading">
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
              }} placeholder={exampleHostAddress}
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
        </div>
      </main>
      <footer className="entry-footer">{t('footer')}</footer>
    </div>;
  }

  const self = online.members.find(member => member.id === online.self);
  const ownsActive = active?.owner === online.self;
  const { self: identityID, channel: currentChatID } = online;
  const visibleMessageIds = new Set(messages.filter(message => message.type === 'message').map(message => message.id));
  function channelActions(channel: Channel): MenuAction[] {
    if (channel.direct_peer) return [
      { label: t('removeDirectEntry'), danger: true, run: () => removeDirectEntry(channel.id) },
    ];
    const actions: MenuAction[] = [];
    if (!channel.locked || channel.owner === identityID || channel.admin) actions.push({
      label: t('shareChannel'), disabled: busy || self?.muted,
      run: () => {
        if (channel.locked) showDialog({ kind: 'share', channelId: currentChatID, target: channel.id });
        else request({ type: 'share_channel', channel: currentChatID, target: channel.id });
      },
    });
    if (channel.id !== 'lobby') actions.push({
      label: t('leaveChannel'), danger: true, run: () => showDialog({ kind: 'leave', channelId: channel.id }),
    });
    return actions;
  }

  function userActions(id: string): MenuAction[] {
    const target = online?.members.find(member => member.id === id);
    return [
      { label: t('privateChat'), icon: 'chat', disabled: busy, run: () => request({ type: 'open_direct', target: id }, () => showDialog(null)) },
      { label: t('prank'), icon: 'prank', disabled: busy || !!self?.muted || !target || id === identityID,
        run: () => { if (target) showDialog({ kind: 'prank', channelId: currentChatID, target }); } },
      { label: t('pat'), icon: 'pat', disabled: busy || Boolean(active?.direct_peer || self?.muted) || !online?.members.some(member => member.id === id),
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

  const channels = online.channels.filter(channel => !channel.direct_peer);
  const directs = online.channels.filter(channel => channel.direct_peer && !hiddenDirects.has(channel.id));
  const addLabel = t(sections.find(item => item.id === section)!.add);
  function addToSection() {
    if (section === 'channels') discoverChannels(false);
    else if (section === 'privateChat') discoverUsers();
    else if (section === 'party') {
      if (suspended) resumeAgora(undefined, () => party.open('library'));
      else party.open('library');
    } else toolbox.current?.openPicker();
  }

  function sectionUnread(id: Section) {
    if (id === section || id === 'party' || id === 'toolbox') return null;
    const chats = id === 'channels' ? channels : directs;
    const count = chats.reduce((sum, chat) => sum + (unread.get(chat.id)?.count ?? 0), 0);
    if (!count) return null;
    const mentioned = chats.some(chat => unread.get(chat.id)?.mentioned);
    return <span className="unread-count" aria-label={t(mentioned ? 'unreadMention' : 'unreadMessages', { count })}>
      {mentioned && '@'}{count}
    </span>;
  }

  const renderChannel = (channel: Channel) => (
    <button key={channel.id} title={channelDescription(channel, t)}
      className={`channel ${!suspended && !party.active && channel.id === online.channel ? 'selected' : ''}`}
      aria-current={!suspended && !party.active && channel.id === online.channel ? 'true' : undefined} disabled={busy}
      onContextMenu={event => {
        const actions = channelActions(channel);
        if (actions.length) openMenu(event, actions);
      }}
      onClick={() => {
        if (suspended) return resumeAgora(channel.id);
        party.focus(false);
        setUnread(old => clearUnread(old, channel.id));
        if (channel.id !== online.channel) request({ type: 'select', channel: channel.id });
      }}>
      <ChannelLabel channel={channel} t={t} />
      {unread.has(channel.id) && <span className="unread-count" aria-label={t(
        unread.get(channel.id)?.mentioned ? 'unreadMention' : 'unreadMessages',
        { count: unread.get(channel.id)?.count ?? 0 },
      )}>
        {unread.get(channel.id)?.mentioned && '@ '}{unread.get(channel.id)?.count}
      </span>}
      {!channel.direct_peer && <span className="count" aria-label={t('online', { count: channel.count })}>{channel.count}</span>}
    </button>
  );

  return <>
    <div className={resizing ? 'workspace is-resizing' : 'workspace'}
    style={{ '--sidebar-width': sidebarWidth === undefined ? undefined : `${sidebarWidth}px` } as CSSProperties}>
    <nav className="workspace-rail" aria-label="Agora">
      <BrandMark />
      {sections.map(item => <button className="rail-section" key={item.id} title={t(item.id)} aria-label={t(item.id)}
        aria-current={section === item.id || undefined} onClick={() => setSection(item.id)}>
        <ActionIcon icon={item.icon} />
        {sectionUnread(item.id)}
      </button>)}
      <button type="button" className="disconnect" aria-label={t('disconnect')} title={t('disconnect')}
        disabled={busy} onClick={() => showDialog({ kind: 'disconnect' })}>
        <ActionIcon icon="close" />
      </button>
    </nav>
    <aside className="sidebar" ref={sidebar}>
      <header><Brand linked={false} /><div className="header-actions">
        <button className="square-action header-picker-trigger" aria-label={addLabel} title={addLabel}
          disabled={busy || (section === 'toolbox' && tabs.items.length >= tabLimit)} onClick={addToSection}>
          <ActionIcon icon="subscribe" />
        </button>
      </div></header>
      <nav key={section} aria-label={t(section)}>
        <h2 className="list-title">{t(section)}</h2>
        {section === 'channels' && channels.map(renderChannel)}
        {section === 'privateChat' && directs.map(renderChannel)}
        {section === 'toolbox' && <div ref={setToolList} />}
        {section === 'party' && party.room && <button className={`channel ${!suspended && party.active ? 'selected' : ''}`} onClick={() => {
          if (busy) return;
          if (suspended) resumeAgora(undefined, () => party.focus(true));
          else party.focus(true);
        }}
          aria-current={!suspended && party.active ? 'true' : undefined} aria-haspopup="menu"
          onContextMenu={event => openMenu(event, [{
            label: t('partyShare'), disabled: busy, run: () => party.open('partyInvite'),
          }])}>
          <span className="avatar"><ActionIcon icon="game" className="hub-icon" /></span>
          <span className="channel-label"><strong>{party.title(party.room.game)}</strong>
            <small className="channel-description">{t('party')}</small></span>
          <span className="count">{party.room.players.length}/{party.room.game.limit}</span>
        </button>}
        {((section === 'privateChat' && !directs.length) || (section === 'party' && !party.room)) &&
          <p className="sidebar-empty muted">{t(section === 'privateChat' ? 'emptyDirects' : 'emptyParty')}</p>}
      </nav>
      <div className="account">
        <PersonalAvatar member={self} />
        <span className="channel-label">
          <strong><span className="copyable">{self?.name}</span></strong>
          <small><span className="copyable">{self?.word}</span></small>
        </span>
      </div>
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
    <main className="conversation" style={party.active || suspended ? { display: 'none' } : undefined}>
      <header className="chat-header">
        {active && <ChannelAvatar channel={active} />}
        <div className="channel-label"><strong onContextMenu={active?.direct_peer
          ? event => openMenu(event, userActions(active.direct_peer!.id)) : undefined}>{active && channelTitle(active, t)}
          {active?.direct_peer && <span className={`presence-dot ${active.count > 1 ? 'online' : 'offline'}`}
            role="img" aria-label={t(active.count > 1 ? 'userOnline' : 'userOffline')}
            title={t(active.count > 1 ? 'userOnline' : 'userOffline')} />}
        </strong>
          {active && <small className="copyable">{channelDescription(active, t)}</small>}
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
            <ActionIcon icon="kick" />
          </button>}
          <LanguageSelect locale={locale} change={setLocale} />
          <ThemeSelect locale={locale} theme={theme} change={changeTheme} />
        </div>
      </header>
      <div className="chat-body">
        <div className="chat-column">
          <div className="chat-stream" ref={stream} aria-label={t('liveMessages')} role="log" aria-live="polite"
            onScroll={event => {
              const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
              followMessages.current = scrollHeight - scrollTop - clientHeight <= 24;
            }}>
            {active && <div className="channel-intro">
              <ChannelAvatar channel={active} />
              <h1>{channelTitle(active, t)}</h1>
              <p>{t('history')}</p>
            </div>}
            {messages.map((message, index) => {
              if (message.type === 'pat') return <div key={message.id}
                className={`chat-notice pat-notice${message.target.id === online.self ? ' addressed' : ''}`}>
                {message.sender.id === online.self
                  ? t('patSent', { name: message.target.name })
                  : t('patReceived', { name: message.sender.name })}
              </div>;
              const { id, reply_to: originalId } = message;
              const shared = message.shared_channel;
              const joined = shared && online.channels.some(channel => channel.id === shared.id);
              const invitation = /^Agora Party · .+ #([a-f0-9]{20})$/.exec(message.text ?? '');
              return <MessageBubble key={id} busy={busy} grouped={continuesGroup(messages[index - 1], message)}
                message={message} self={online.self} locale={locale} t={t}
                openMenu={openMenu} userActions={userActions}
                reactionsDisabled={Boolean(self?.muted || (active?.direct_peer && active.count < 2))}
                onReply={() => setReply({ id, quote: quoteMessage(message) })}
                onReact={(emoji, active) => request({ type: 'react', channel: online.channel, message_id: id, emoji, active })}
                sharedChannelJoined={Boolean(joined)} onOpenSharedChannel={shared && (() => {
                  if (joined) request({ type: 'select', channel: shared.id });
                  else request({ type: 'join_shared_channel', channel: message.channel, message_id: id });
                })}
                onJump={originalId && visibleMessageIds.has(originalId) ? () => jumpToMessage(originalId) : undefined}>
                {invitation && <button className="quiet party-card" disabled={busy} onClick={() => party.open('library', invitation[1])}>
                  <ActionIcon icon="game" />{t('joinRoom')}
                </button>}
              </MessageBubble>;
            })}
          </div>
          {error && !dialog && !(error === 'channelMuted' && self?.muted) && <div className="chat-error error" role="alert">{t(error)}</div>}
          {self?.muted && <p className="chat-error muted composer-muted" role="status">{t('channelMuted')}</p>}
          <Composer key={online.channel} channel={online.channel} members={online.members} muted={self?.muted === true}
            canMentionAll={ownsActive || self?.admin === true}
            requestID={(requestId.current % 0xffffffff) + 1} reply={reply} cancelReply={() => setReply(null)} busy={busy} t={t}
            locale={locale} send={request} upload={upload} />
        </div>
        <MemberPane online={online} active={active} t={t} busy={busy} request={request}
          show={showDialog} openMenu={openMenu} userActions={userActions} />
      </div>
    </main>
    <Toolbox ref={toolbox} t={t} tabs={tabs} dispatch={dispatchTab} visible={!!suspended} session={live}
      list={toolList} busy={busy} enter={() => {
        if (busy) return;
        party.focus(false);
        setSection('toolbox');
        setSuspended(online);
      }} leave={resumeAgora} headerActions={<>
        <LanguageSelect locale={locale} change={setLocale} />
        <ThemeSelect locale={locale} theme={theme} change={changeTheme} />
      </>} />
    {party.view(online, error, busy, <ThemeSelect locale={locale} theme={theme} change={changeTheme} />, (channel, text, done) => request({type:'message', channel, text}, done), !!suspended)}
    {dialog && <ChannelDialog key={dialog.kind} dialog={dialog} online={online} active={active}
      t={t} busy={busy} error={error} show={showDialog} discoverChannels={discoverChannels} discoverUsers={discoverUsers} listBans={listBans} includeOffline={includeOffline}
      openMenu={openMenu} userActions={userActions} menu={menu} closeMenu={closeMenu}
      disconnect={() => disconnect()}
      submit={(input, complete = () => setDialog(null)) => request(input, event => {
        if ('channelId' in dialog && event.type === 'state' && dialog.channelId !== event.channel) setDialog(null);
        else complete();
      })} />}
    {!dialog && menu && <ContextMenu menu={menu} close={closeMenu} />}
    {!suspended && !busy && notices.length > 0 && <ChannelNoticeDialog notices={notices} t={t} close={() => setNotices([])} />}
    {prank && <PrankOverlay prank={prank.event} foreground={prank.foreground} t={t} close={dismissPrank}
      mute={() => { mutedPranks.current.add(prank.event.sender.id); dismissPrank(); }} />}
    <div ref={pokeFlash} className="poke-flash" aria-hidden="true" />
    </div>
  </>;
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
