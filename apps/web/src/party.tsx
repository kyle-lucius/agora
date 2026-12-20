import { home } from './brand';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import sdk from './party-client.js?raw';
import { LanguageSelect } from './language';
import type { Theme } from './theme';
import cglishFont from './fonts/Cglish.woff2?url';
import type { Locale, MessageKey } from './locales';
import { attachmentChunkLimit, attachmentLimit, type State } from './protocol';
import { ChannelLabel, Modal } from './channels';
import { ActionIcon, ChannelAction, type IconName } from './action-icon';
import { ChannelRoleIcon } from './channel-role-icon';

type Game = {
  id: string;
  name: string;
  author: string;
  description: string;
  size: number;
  hash: string;
  limit: number;
};
type Player = { id: string; name: string };
type Catalog = {
  games: Game[];
  rooms: { id: string; game: string; name: string; count: number; limit: number; views?: Player[] }[];
  mine: string[];
};
type Room = { id: string; players: Player[]; game: Game };
type Session = { room: Room; self: string; watching?: string };
type Line = { name: string; text: string };
type PartyEvent = { type: string; id?: string; party: unknown; data?: string };
type Panel =
  | { kind: 'library' | 'partyInvite' | 'partyLeave' }
  | { kind: 'publishGame' }
  | { kind: 'partyRemove'; game: Game }
  | { kind: 'playGame' | 'joinRoom' | 'partyWatch'; game: Game; id?: string };
type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

const policy =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'";
const bootstrap = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><script>${sdk}</script>`;

function sendLanguage(port: MessagePort, language: Locale) {
  port.postMessage({ language });
  if (language === 'ccXH') {
    void fetch(cglishFont)
      .then((response) => response.arrayBuffer())
      .then((font) => port.postMessage({ font }, [font]))
      .catch(() => {});
  }
}

function sendTheme(port: MessagePort, theme: Theme) {
  const style = getComputedStyle(document.documentElement);
  const colors = ['canvas', 'surface', 'surface-hover', 'field', 'line', 'control-line', 'ink', 'muted',
    'accent', 'accent-soft', 'accent-ink', 'accent-hover', 'accent-line', 'accent-raised', 'online-dot',
    'danger-ink', 'danger-soft', 'panel-shadow', 'backdrop'];
  port.postMessage({ theme, palette: Object.fromEntries(colors.map(key =>
    [key, style.getPropertyValue('--' + key).trim()])) });
}

export function useParty(
  t: Translate,
  locale: Locale,
  changeLanguage: (language: Locale) => void,
  theme: Theme,
  send: (input: object) => void,
) {
  const [session, setSession] = useState<Session>();
  const [active, setActive] = useState(false);
  const [catalog, setCatalog] = useState<Catalog>({ games: [], rooms: [], mine: [] });
  const [panel, setPanel] = useState<Panel>();
  const [audience, setAudience] = useState<string[]>([]);
  const [lines, setLines] = useState<(Line & { own: boolean })[]>([]);
  const [html, setHTML] = useState('');
  const [notice, setNotice] = useState<MessageKey>();
  const [side, setSide] = useState(innerWidth > 940);
  useEffect(() => {
    const compact = matchMedia('(max-width: 940px)');
    const collapse = () => {
      if (compact.matches) setSide(false);
    };
    compact.addEventListener('change', collapse);
    return () => compact.removeEventListener('change', collapse);
  }, []);
  const [progress, setProgress] = useState<number>();
  const epoch = useRef(0);
  const playing = useRef(false);
  const current = useRef<Session | undefined>(undefined);
  const port = useRef<MessagePort | undefined>(undefined);
  const backlog = useRef<unknown[]>([]);
  const upload = useRef<Uint8Array | undefined>(undefined);
  const download = useRef<{ bytes: Uint8Array<ArrayBuffer>; offset: number } | undefined>(undefined);
  const [fullscreen, setFullscreen] = useState(false);
  const stage = useRef<HTMLElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const invited = useRef('');
  const start = useRef('');
  const matching = useRef<'draw' | 'tanks' | undefined>(undefined);
  const room = session?.room;
  useEffect(() => {
    if (port.current) sendLanguage(port.current, locale);
  }, [locale]);
  useEffect(() => {
    if (port.current) sendTheme(port.current, theme);
  }, [theme]);
  const title = (g: Game) => (g.id === 'tanks' || g.id === 'draw' ? t(g.id) : g.name);
  useEffect(() => {
    const update = () => setFullscreen(!!stage.current && document.fullscreenElement === stage.current);
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, []);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [lines, side, active]);
  function focus(value: boolean) {
    playing.current = value;
    setActive(value);
  }
  function quickPlay(game: 'draw' | 'tanks') {
    matching.current = game;
    send({ type: 'party_list' });
  }
  function reset() {
    matching.current = undefined;
    epoch.current++;
    setCatalog({ games: [], rooms: [], mine: [] });
    backlog.current = [];
    port.current?.close();
    port.current = undefined;
    current.current = undefined;
    download.current = undefined;
    upload.current = undefined;
    invited.current = '';
    start.current = '';
    setProgress(undefined);
    setSession(undefined);
    setHTML('');
    setAudience([]);
    setLines([]);
    focus(false);
    setPanel(undefined);
    setNotice(undefined);
  }
  function show(next?: Panel) {
    setNotice(undefined);
    setPanel(next);
  }
  function open(which: 'library' | 'partyInvite' | 'partyLeave', id = '') {
    invited.current = id;
    show({ kind: which });
    if (which === 'library') send({ type: 'party_list' });
  }
  function closePanel() {
    invited.current = '';
    if (panel?.kind === 'partyRemove' || panel?.kind === 'playGame' || panel?.kind === 'joinRoom' || panel?.kind === 'partyWatch'
      || panel?.kind === 'publishGame') {
      show({ kind: 'library' });
      return;
    }
    show();
  }
  function enter(game: Game, id?: string, watch = false) {
    if (current.current) {
      if (current.current.room.id === id) {
        focus(true);
        show();
      } else setNotice('partyBusy');
      return;
    }
    if (!start.current) show({ kind: watch ? 'partyWatch' : id ? 'joinRoom' : 'playGame', game, id });
  }
  function confirmEntry(game: Game, id?: string, watching?: string) {
    if (start.current || current.current) return;
    start.current = game.hash;
    setNotice('partyLoad');
    send({ type: watching ? 'party_watch' : id ? 'party_join' : 'party_open', target: id || game.id, watching });
  }
  function fail() {
    matching.current = undefined;
    start.current = '';
    upload.current = undefined;
    setProgress(undefined);
    setNotice('partyError');
  }
  async function receive(e: PartyEvent) {
    const live = current.current;
    switch (e.type) {
      case 'party_error':
        if (download.current) {
          reset();
          send({ type: 'party_leave' });
        }
        fail();
        break;
      case 'party_catalog': {
        const list = e.party as Catalog;
        setCatalog(list);
        if (matching.current) {
          // Only Host-reserved built-ins can skip the upload confirmation.
          const demo = list.games.find((game) => game.id === matching.current);
          matching.current = undefined;
          if (!demo) return fail();
          start.current = demo.hash;
          send({ type: 'party_play', target: demo.id });
          return;
        }
        if (upload.current) {
          upload.current = undefined;
          setProgress(undefined);
          show({ kind: 'library' });
        }
        const id = invited.current;
        invited.current = '';
        if (id) {
          const r = list.rooms.find(room => room.id === id);
          const game = list.games.find(g => g.id === r?.game);
          if (r && game) enter(game, id, !!r.views && r.count >= r.limit);
          else fail();
        }
        break;
      }
      case 'party_ack': {
        const bytes = upload.current,
          offset = Number(e.party);
        if (!bytes || offset < 0 || offset >= bytes.length) return;
        setProgress(offset / bytes.length);
        send({
          type: 'party_chunk',
          offset,
          data: btoa(String.fromCharCode(...bytes.subarray(offset, offset + attachmentChunkLimit))),
        });
        break;
      }
      case 'party_room': {
        const next = e.party as Session;
        const { id, game } = next.room;
        if (!live) {
          if (game.hash !== start.current || game.size > attachmentLimit || game.size < 1) {
            send({ type: 'party_leave' });
            fail();
            return;
          }
          start.current = '';
          setPanel(undefined);
          focus(true);
          setNotice(undefined);
          download.current = { bytes: new Uint8Array(game.size), offset: 0 };
          send({ type: 'party_get', target: id, offset: 0 });
        } else if (live.room.id !== id) return;
        current.current = next;
        setSession(next);
        port.current?.postMessage(next);
        break;
      }
      case 'party_file': {
        const file = download.current;
        if (!file || !live || live.room.id !== e.id) return;
        try {
          if (file.offset !== e.party || !e.data) throw Error();
          const chunk = Uint8Array.from(atob(e.data), (c) => c.charCodeAt(0));
          file.bytes.set(chunk, file.offset);
          file.offset += chunk.length;
          if (file.offset < file.bytes.length) {
            send({ type: 'party_get', target: e.id, offset: file.offset });
            return;
          }
          const digest = await crypto.subtle.digest('SHA-256', file.bytes);
          if (download.current !== file) return;
          if (
            Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('') !==
            live.room.game.hash
          )
            throw Error();
          setHTML(bootstrap + new TextDecoder('utf8', { fatal: true }).decode(file.bytes));
          download.current = undefined;
        } catch {
          if (download.current === file) {
            reset();
            send({ type: 'party_leave' });
            fail();
          }
        }
        break;
      }
      case 'party_frame':
        if (live && live.room.id === e.id) {
          if (port.current) port.current.postMessage(e.party);
          else {
            if (backlog.current.length === 16) backlog.current.shift();
            backlog.current.push(e.party);
          }
        }
        break;
      case 'party_view': {
        if (!live?.watching || typeof e.party !== 'string') return;
        const next = { ...live, watching: e.party };
        current.current = next;
        setSession(next);
        port.current?.postMessage(next);
        break;
      }
      case 'party_audience':
        if (live) setAudience(e.party as string[]);
        break;
      case 'party_line': {
        if (!live) return;
        // Room chat carries only the display name. Never mark an ambiguous sender as self.
        const line = e.party as Line;
        const matches = live.room.players.filter(player => player.name === line.name);
        const own = matches.length === 1 && matches[0].id === live.self;
        setLines(old => [...old.slice(-99), { ...line, own }]);
        break;
      }
      case 'party_left':
        if (live) reset();
        break;
    }
  }
  function attach(frame: HTMLIFrameElement) {
    if (!current.current || !frame.contentWindow) return;
    if (port.current) {
      send({ type: 'party_leave' });
      return;
    }
    const { port1, port2 } = new MessageChannel();
    port.current = port1;
    let last = -Infinity;
    port1.onmessage = ({ data }) => {
      if (
        port.current !== port1 ||
        !current.current ||
        current.current.watching ||
        typeof data?.event !== 'string' ||
        performance.now() - last < 10
      )
        return;
      last = performance.now();
      try {
        const msg = { type: 'party_input', target: current.current.room.id, name: data.event, payload: data.data };
        if (new TextEncoder().encode(JSON.stringify(msg)).length <= 2048) send(msg);
      } catch {
        /* Ignore non-JSON input. */
      }
    };
    frame.contentWindow.postMessage('agora-party', '*', [port2]);
    sendTheme(port1, theme);
    sendLanguage(port1, locale);
    port1.postMessage(current.current);
    for (const item of backlog.current) port1.postMessage(item);
    backlog.current = [];
    if (playing.current) frame.focus();
  }
  async function publish(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget),
      file = form.get('file') as File;
    if (!file.size || file.size > attachmentLimit || !/\.html?$/i.test(file.name)) return fail();
    setProgress(0);
    setNotice(undefined);
    try {
      const token = epoch.current;
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (token !== epoch.current) return;
      upload.current = bytes;
      send({
        type: 'party_upload',
        name: form.get('name'),
        description: form.get('description'),
        limit: Number(form.get('limit')),
        offset: file.size,
      });
    } catch {
      fail();
    }
  }
  function view(
    online: State,
    error: MessageKey | '',
    busy: boolean,
    themePicker: ReactNode,
    invite: (id: string, text: string, done: () => void) => void,
    covered: boolean,
  ) {
    const joining = panel?.kind === 'joinRoom' || panel?.kind === 'partyWatch'
      ? catalog.rooms.find(r => r.id === panel.id) : undefined;
    const panelBusy = progress !== undefined || (panel?.kind === 'partyInvite' && busy) || !!start.current;
    return (
      <>
        {room && (
          <main className="party-stage" ref={stage} hidden={!active || covered}>
            <header className="chat-header">
              <RoomAction icon="back" label={t('chats')} className="party-back header-picker-trigger" onClick={() => focus(false)} />
              <span className="avatar"><ActionIcon icon="game" className="hub-icon" /></span>
              <div className="channel-label">
                <strong>{title(room.game)}</strong>
                {session.watching ? (
                  <label className="party-perspective">
                    <ActionIcon icon="watch" />
                    <span>{t('partyWatch')}</span>
                    <select aria-label={t('partyView')} value={session.watching}
                      onChange={e => send({ type: 'party_watch', target: room.id, watching: e.target.value })}>
                      <Views players={room.players} />
                    </select>
                  </label>
                ) : audience.length ? (
                  <small className="party-audience" role="status" title={audience.join(', ')}>
                    <ActionIcon icon="watch" />
                    {t('partyWatching', { name: audience[0], count: audience.length })}
                  </small>
                ) : <small>#{room.id.slice(0, 6)} · {t('online', { count: room.players.length })}</small>}
              </div>
              <div className="header-actions">
                <RoomAction icon="invite" label={t('partyInvite')} onClick={() => open('partyInvite')} />
                <RoomAction icon="chat" label={t('partyChat')} expanded={side} onClick={() => setSide(!side)} />
                <RoomAction icon={fullscreen ? 'collapse' : 'expand'} label={t(fullscreen ? 'partyExitFull' : 'partyFull')}
                  onClick={() => void (fullscreen ? document.exitFullscreen() : stage.current?.requestFullscreen())?.catch(fail)} />
                <RoomAction icon="kick" label={t('partyLeave')} className="leave-channel danger-text"
                  onClick={() => open('partyLeave')} />
                <LanguageSelect locale={locale} change={changeLanguage} />
                {themePicker}
              </div>
            </header>
            <div className="party-body">
              {html ? (
                <iframe
                  title={title(room.game)}
                  sandbox="allow-scripts"
                  referrerPolicy="no-referrer"
                  allow="camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'"
                  srcDoc={html}
                  onLoad={(e) => attach(e.currentTarget)}
                />
              ) : (
                <p className="party-loading muted" role="status">{t('partyLoad')}</p>
              )}
              <aside className="party-side" hidden={!side} aria-label={t('partyChat')}>
                <section className="party-players">
                  <h3>{t('partyPlayers')}<span className="count">{room.players.length}/{room.game.limit}</span></h3>
                  <ul>
                    {room.players.map((player, index) => (
                      <li key={player.id}>
                        <span className="copyable">{player.name}</span>
                        {index === 0 && <ChannelRoleIcon role="owner" label={t('partyOwner')} className="member-role-icon owner" />}
                        {player.id === session.self && <small> · {t('you')}</small>}
                      </li>
                    ))}
                  </ul>
                  {audience.length > 0 && <p className="party-viewers">{t('partyWatch')} · {audience.join(', ')}</p>}
                </section>
                <div className="party-log" ref={log} role="log" aria-label={t('partyChat')}>
                  {lines.map((line, i) => (
                    <p key={i} className={`bubble copyable${line.own ? ' own' : ''}`}>
                      <strong>{line.name}</strong>{line.text}
                    </p>
                  ))}
                </div>
                {session.watching ? <p className="party-readonly muted">{t('partyReadOnly')}</p> :
                  <RoomComposer key={room.id} t={t} onSend={text => send({ type: 'party_chat', target: room.id, text })} />}
              </aside>
            </div>
          </main>
        )}
        {panel && (
          <Modal key={panel.kind} className="party-dialog" close={closePanel} busy={panelBusy} closeLabel={t('close')}
            title={t(panel.kind === 'library' ? 'party' : panel.kind === 'partyInvite' ? 'inviteToGame' : panel.kind)}>
            {panel.kind === 'library' && (
              <>
                <section>
                  <div className="channel-tools">
                    <h3>{t('library')}</h3>
                    <ChannelAction icon="upload" label={t('publishGame')} onClick={() => show({ kind: 'publishGame' })} />
                  </div>
                  <ul className="members">
                    {catalog.games.map(game => (
                      <li key={game.id}>
                        <span className="avatar"><ActionIcon icon="game" className="hub-icon" /></span>
                        <div className="channel-label">
                          <strong>{title(game)}</strong>
                          <small>{game.author} · {t('partyLimit')} {game.limit}</small>
                          {game.description && <small>{game.description}</small>}
                        </div>
                        {catalog.mine.includes(game.id) && <ChannelAction icon="remove" danger label={t('partyRemove')}
                          onClick={() => show({ kind: 'partyRemove', game })} />}
                        <ChannelAction icon="subscribe" primary label={t('playGame')} onClick={() => enter(game)} />
                      </li>
                    ))}
                  </ul>
                </section>
                <section>
                  <div className="channel-tools">
                    <h3>{t('rooms')}</h3>
                    <ChannelAction icon="refresh" label={t('refreshChannels')} onClick={() => {
                      setNotice(undefined);
                      send({ type: 'party_list' });
                    }} />
                  </div>
                  {!catalog.rooms.length && <p className="muted party-empty">{t('partyEmpty')}</p>}
                  <ul className="members">
                    {catalog.rooms.map(r => {
                      const game = catalog.games.find(g => g.id === r.game);
                      const currentRoom = room?.id === r.id;
                      const full = r.count >= r.limit && !currentRoom;
                      return (
                        <li key={r.id}>
                          <span className="avatar"><ActionIcon icon="invite" className="hub-icon" /></span>
                          <div className="channel-label">
                            <strong>{game ? title(game) : r.name}</strong>
                            <small>#{r.id.slice(0, 6)}</small>
                          </div>
                          <span className="count">{r.count}/{r.limit}</span>
                          {r.views && game && !currentRoom &&
                            <ChannelAction icon="watch" label={t('partyWatch')} onClick={() => enter(game, r.id, true)} />}
                          <ChannelAction icon="join" label={t(currentRoom ? 'partyBack' : full ? 'partyRoomFull' : 'joinRoom')}
                            disabled={full || (!game && !currentRoom)} onClick={() => {
                              const target = currentRoom ? room.game : game;
                              if (target) enter(target, r.id);
                            }} />
                        </li>
                      );
                    })}
                  </ul>
                </section>
              </>
            )}
            {panel.kind === 'publishGame' && <PublishForm t={t} publish={publish} progress={progress} />}
            {panel.kind === 'partyInvite' && room && (
              <ul className="members">
                {online.channels.map(c => (
                  <li key={c.id}>
                    <ChannelLabel channel={c} t={t} />
                    <ChannelAction icon="send" label={t('partyInvite')} disabled={busy} onClick={() => {
                      setNotice(undefined);
                      invite(c.id, 'Agora Party · ' + title(room.game) + ' #' + room.id, () => setNotice('partySent'));
                    }} />
                  </li>
                ))}
              </ul>
            )}
            {(panel.kind === 'playGame' || panel.kind === 'joinRoom' || panel.kind === 'partyWatch') && (
              <div className="dialog-stack">
                <strong>{title(panel.game)}</strong>
                <p className="share-warning">{t('partyTrust', { author: panel.game.author })}</p>
                <small>SHA-256 <code className="copyable">{panel.game.hash}</code></small>
                {panel.kind === 'partyWatch' && joining?.views ? (
                  <form onSubmit={e => {
                    e.preventDefault();
                    confirmEntry(panel.game, panel.id, String(new FormData(e.currentTarget).get('watching')));
                  }}>
                    <label>{t('partyView')}
                      <select name="watching" required><Views players={joining.views} /></select>
                    </label>
                    <small>{t('partyReadOnly')}</small>
                    <button className="primary" disabled={panelBusy}>{t('partyWatch')}</button>
                  </form>
                ) : (
                  <>
                    <button className="primary" disabled={panelBusy || !!joining && joining.count >= joining.limit}
                      onClick={() => confirmEntry(panel.game, panel.id)}>{t(panel.kind)}</button>
                    {joining?.views && <button disabled={panelBusy}
                      onClick={() => enter(panel.game, panel.id, true)}>{t('partyWatch')}</button>}
                  </>
                )}
              </div>
            )}
            {panel.kind === 'partyRemove' && (
              <div className="dialog-stack">
                <p>{t('confirmPartyRemove', { name: title(panel.game) })}</p>
                <button className="primary danger" onClick={() => {
                  show({ kind: 'library' });
                  send({ type: 'party_remove', target: panel.game.id });
                }}>{t('partyRemove')}</button>
              </div>
            )}
            {panel.kind === 'partyLeave' && room && (
              <div className="dialog-stack">
                <p>{t('confirmPartyLeave', { name: title(room.game) })}</p>
                <button className="primary danger" onClick={() => {
                  show();
                  send({ type: 'party_leave' });
                }}>{t('partyLeave')}</button>
              </div>
            )}
            {panel.kind === 'partyInvite' && error && <p className="error dialog-error" role="alert">{t(error)}</p>}
            {notice && <p className={notice === 'partyError' || notice === 'partyBusy' ? 'error dialog-error' : 'party-status'} role="status">{t(notice)}</p>}
          </Modal>
        )}
        {!panel && notice && (
          <div className="party-notice">
            <span role="status">{t(notice)}</span>
            <button className="dialog-close" title={t('close')} aria-label={t('close')} onClick={() => setNotice(undefined)}>
              <ActionIcon icon="close" />
            </button>
          </div>
        )}
      </>
    );
  }
  return { active, playing, room, focus, open, quickPlay, reset, receive, view, title };
}

function Views({ players }: { players: Player[] }) {
  return <>{players.map((p, i) => <option key={p.id} value={p.id}>{i + 1} · {p.name}</option>)}</>;
}

function RoomComposer({ t, onSend }: { t: Translate; onSend(text: string): void }) {
  const [draft, setDraft] = useState('');
  const input = useRef<HTMLInputElement>(null);
  return <form className="party-composer" onSubmit={event => {
    event.preventDefault();
    if (!draft.trim()) return;
    onSend(draft);
    setDraft('');
    input.current?.focus();
  }}>
    <input ref={input} name="text" value={draft} onChange={event => setDraft(event.target.value)}
      maxLength={150} aria-label={t('partyChat')} placeholder={t('writeMessage')} />
    <button type="submit" className="primary square-action" disabled={!draft.trim()}
      aria-label={t('sendMessage')} title={t('sendMessage')}>
      <ActionIcon icon="send" />
    </button>
  </form>;
}

function RoomAction({ icon, label, onClick, expanded, className = 'header-picker-trigger' }: {
  icon: IconName; label: string; onClick(): void; expanded?: boolean; className?: string;
}) {
  return <button type="button" className={`square-action ${className}`} title={label} aria-label={label}
    aria-expanded={expanded} onClick={onClick}>
    <ActionIcon icon={icon} />
  </button>;
}

function PublishForm({ t, publish, progress }: {
  t: Translate; publish(event: FormEvent<HTMLFormElement>): void; progress?: number;
}) {
  const [fileName, setFileName] = useState('');
  const busy = progress !== undefined;
  return (
    <form onSubmit={publish}>
      <div className="party-fields">
        <label>{t('gameName')}<input name="name" maxLength={18} required disabled={busy} /></label>
        <label>{t('partyLimit')}<input type="number" name="limit" min={1} max={8} defaultValue={8} required disabled={busy} /></label>
      </div>
      <label>{t('gameDesc')}<input name="description" maxLength={60} disabled={busy} /></label>
      <div className="party-files">
        <label className="party-file">
          <ActionIcon icon="upload" />
          <span>{fileName || t('partyFile')}</span>
          <small>5 MiB</small>
          <input type="file" name="file" accept=".html,.htm" required disabled={busy} aria-label={t('partyFile')}
            onChange={e => setFileName(e.target.files?.[0]?.name ?? '')} />
        </label>
        <small>{t('partySolo')}</small>
        <a href={home + 'party/counter.html'} download>
          <ActionIcon icon="download" />counter.html
        </a>
      </div>
      {busy && <progress value={progress} aria-label={t('publishGame')} />}
      <button className="primary" disabled={busy}>{t('publishGame')}</button>
    </form>
  );
}
