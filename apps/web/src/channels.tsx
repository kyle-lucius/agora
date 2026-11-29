import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { utf8, type Channel, type ChannelNotice, type ChannelRequest, type DiscoveryUser, type Member, type State } from './protocol';
import type { MessageKey } from './locales';
import { PersonalAvatar } from './avatar';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;
type Moderation = 'kick' | 'ban' | 'unban' | 'transfer_owner' | 'mute';
export type DiscoveryTab = 'users' | 'channels';
const discoveryTabs = ['users', 'channels'] as const;
const muteDurations = [1, 5, 15, 60];

const moderationLabels = {
  kick: 'kickMember', ban: 'banMember', unban: 'unbanMember', transfer_owner: 'transferOwner', mute: 'muteMember',
} as const;
const moderationPrompts = {
  kick: 'confirmKick', ban: 'confirmBan', unban: 'confirmUnban', transfer_owner: 'confirmTransferOwner', mute: 'confirmMute',
} as const;

export type Dialog =
  | { kind: 'add' | 'create' | 'disconnect' }
  | { kind: 'discover'; includePrivate: boolean; channels: Channel[]; users: DiscoveryUser[]; tab: DiscoveryTab }
  | { kind: 'subscribe'; channel: Channel; includePrivate: boolean }
  | { kind: 'members' | 'settings' | 'leave'; channelId: string }
  | { kind: 'bans'; channelId: string; bans: Member[] }
  | { kind: 'moderate'; channelId: string; action: Moderation; member: Member };

export function channelTitle(channel: Channel, t: Translate) {
  return channel.direct_peer?.name ?? (channel.id === 'lobby' ? t('lobby') : channel.name ?? '');
}

export function ChannelLabel({ channel, t }: { channel: Channel; t: Translate }) {
  return <>
    {channel.direct_peer ? <PersonalAvatar member={channel.direct_peer} /> :
      <span className={channel.id === 'lobby' ? 'avatar lobby' : 'avatar'}
        aria-hidden="true">{channel.id === 'lobby' ?
        <svg className="hub-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
          <path d="M10 10 6 6m8 4 4-4m-8 8-4 4m8-4 4 4" />
          <circle cx="12" cy="12" r="3" /><circle cx="4.5" cy="4.5" r="1.6" /><circle cx="19.5" cy="4.5" r="1.6" />
          <circle cx="4.5" cy="19.5" r="1.6" /><circle cx="19.5" cy="19.5" r="1.6" />
        </svg> : '#'}</span>}
    <span className="channel-label">
      <strong>{channelTitle(channel, t)}{channel.locked && <span className="channel-lock" role="img" aria-label={t('locked')}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3" />
        </svg>
      </span>}</strong>
      <small className="channel-description">{channel.direct_peer?.word ?? (channel.id === 'lobby' ? t('hubDescription') : channel.description)}</small>
    </span>
  </>;
}

export function ChannelDialog({ dialog, online, active, t, busy, error, show, discover, listBans, submit, disconnect, includeOffline }: {
  dialog: Dialog; online: State; active: Channel | undefined; t: Translate; busy: boolean; error: MessageKey | '';
  show(dialog: Dialog | null): void;
  discover(includePrivate: boolean, tab?: DiscoveryTab, offline?: boolean): void;
  includeOffline: boolean;
  listBans(channelId: string): void;
  submit(input: ChannelRequest, complete?: () => void): boolean;
  disconnect(): void;
}) {
  const [formError, setFormError] = useState<MessageKey | ''>('');
  const [passwordMode, setPasswordMode] = useState('keep');
  const [muteMinutes, setMuteMinutes] = useState(5);
  const discoveryId = useId();
  const owner = active?.owner === online.self;
  if ('channelId' in dialog && dialog.channelId !== active?.id) return null;
  if ((dialog.kind === 'settings' || dialog.kind === 'bans' || dialog.kind === 'moderate') && !owner) return null;

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError('');
    const values = new FormData(event.currentTarget);
    const password = String(values.get('password') ?? '');
    if (utf8.encode(password).length > 128) {
      setFormError('invalidChannelPassword');
      return;
    }
    if (dialog.kind === 'subscribe') {
      submit({ type: 'subscribe', channel: dialog.channel.id, password });
      return;
    }
    const name = String(values.get('name') ?? '').trim();
    const description = String(values.get('description') ?? '').trim();
    if (!name || utf8.encode(name).length > 96 || /\p{Cc}/u.test(name)) {
      setFormError('invalidChannelName');
      return;
    }
    if (utf8.encode(description).length > 160 || /\p{Cc}/u.test(description)) {
      setFormError('invalidChannelDescription');
      return;
    }
    if (dialog.kind === 'create') submit({ type: 'create', name, description, password });
    if (dialog.kind === 'settings') submit({
      type: 'update_channel', channel: dialog.channelId, name, description, password,
      password_change: passwordMode !== 'keep', reset_members: values.has('reset'),
    });
  }

  function close() {
    if (busy) return;
    if (dialog.kind === 'create' || dialog.kind === 'discover') show({ kind: 'add' });
    else if (dialog.kind === 'subscribe') discover(dialog.includePrivate);
    else if (dialog.kind === 'moderate' && dialog.action !== 'unban') show({ kind: 'members', channelId: dialog.channelId });
    else show(null);
  }

  let title: string;
  let content: ReactNode;
  switch (dialog.kind) {
    case 'add':
      title = t('addChat');
      content = <div className="dialog-stack add-channel-actions">
        <button className="primary" onClick={() => show({ kind: 'create' })}>{t('createChannel')}</button>
        <button className="quiet" onClick={() => discover(false)}>{t('discoverChats')}</button>
      </div>;
      break;
    case 'discover': {
      title = t('discoverChats');
      const channels = dialog.channels.filter(channel => !online.channels.some(joined => joined.id === channel.id));
      const selectTab = (tab: DiscoveryTab) => show({ ...dialog, tab });
      content = <div className="dialog-stack">
        <div className="discovery-tabs" role="tablist" aria-label={title}>
          {discoveryTabs.map(tab => <button key={tab} type="button" role="tab" id={`${discoveryId}-${tab}`}
            aria-controls={`${discoveryId}-${tab}-panel`} aria-selected={dialog.tab === tab} tabIndex={dialog.tab === tab ? 0 : -1}
            onClick={() => selectTab(tab)} onKeyDown={event => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
              event.preventDefault();
              const next = event.key === 'Home' || (event.key !== 'End' && tab === 'channels') ? 'users' : 'channels';
              selectTab(next);
              document.getElementById(`${discoveryId}-${next}`)?.focus();
            }}>{t(tab)}</button>)}
        </div>
        <div className="discovery-panel" id={`${discoveryId}-users-panel`} role="tabpanel"
          aria-labelledby={`${discoveryId}-users`} hidden={dialog.tab !== 'users'}>
          <div className="channel-tools">
            <label className="check-option"><input type="checkbox" checked={includeOffline} disabled={busy}
              onChange={event => discover(dialog.includePrivate, 'users', event.currentTarget.checked)} />{t('showOfflineUsers')}</label>
            <ChannelAction icon="refresh" label={t('refreshUsers')} disabled={busy}
              onClick={() => discover(dialog.includePrivate, 'users')} />
          </div>
          {busy && dialog.users.length === 0 && <p className="muted" role="status">{t('loadingMembers')}</p>}
          <ul className="members discovery-users">{dialog.users.map(member => <li key={member.id}>
            <MemberLabel member={member} t={t} own={member.id === online.self} offline={member.offline} />
            {member.id !== online.self && <ChannelAction icon="chat"
              label={t('chatWith', { name: member.name })}
              disabled={busy} onClick={() => submit({ type: 'open_direct', target: member.id })} />}
          </li>)}</ul>
        </div>
        <div className="discovery-panel" id={`${discoveryId}-channels-panel`} role="tabpanel"
          aria-labelledby={`${discoveryId}-channels`} hidden={dialog.tab !== 'channels'}>
          <div className="channel-tools">
            <label className="check-option"><input type="checkbox" checked={dialog.includePrivate} disabled={busy}
              onChange={event => discover(event.currentTarget.checked)} />{t('showPrivateChannels')}</label>
            <ChannelAction icon="refresh" label={t('refreshChannels')} disabled={busy} onClick={() => discover(dialog.includePrivate)} />
          </div>
          {busy && channels.length === 0 && <p className="muted" role="status">{t('loadingChannels')}</p>}
          {!busy && channels.length === 0 && !error && <p className="muted">{t('noChannelsFound')}</p>}
          <ul className="discovery-list">{channels.map(channel => <li key={channel.id}>
            <ChannelLabel channel={channel} t={t} />
            <ChannelAction icon="subscribe" label={t('subscribeNamed', { name: channelTitle(channel, t) })} disabled={busy}
              onClick={() => {
                if (channel.locked) show({ kind: 'subscribe', channel, includePrivate: dialog.includePrivate });
                else submit({ type: 'subscribe', channel: channel.id });
              }} />
          </li>)}</ul>
        </div>
      </div>;
      break;
    }
    case 'subscribe':
      title = t('subscribeNamed', { name: channelTitle(dialog.channel, t) });
      content = <form onSubmit={save} autoComplete="off">
        <label>{t('channelPassword')}<input name="password" type="password" autoFocus required disabled={busy} /></label>
        <div className="channel-tools">
          <button type="button" className="quiet" disabled={busy} onClick={() => discover(dialog.includePrivate)}>{t('discoverChats')}</button>
          <ChannelAction icon="subscribe" label={t('subscribeChannel')} type="submit" primary disabled={busy} />
        </div>
      </form>;
      break;
    case 'create':
    case 'settings': {
      const editing = dialog.kind === 'settings';
      title = t(editing ? 'manageChannel' : 'createChannel');
      content = <form onSubmit={save} autoComplete="off">
        <label>{t('channelName')}<input name="name" defaultValue={editing ? active?.name : ''} required autoFocus disabled={busy} /></label>
        <label>{t('channelDescription')}<input name="description" defaultValue={editing ? active?.description : ''} disabled={busy} /></label>
        {editing && <label>{t('channelPassword')}
          <select value={passwordMode} onChange={e => setPasswordMode(e.currentTarget.value)} disabled={busy}>
            <option value="keep">{t('keepChannelPassword')}</option>
            <option value="replace">{t('setChannelPassword')}</option>
            {active?.locked && <option value="remove">{t('removeChannelPassword')}</option>}
          </select>
        </label>}
        {(!editing || passwordMode === 'replace') && <label>{t(editing ? 'newChannelPassword' : 'optionalPassword')}
          <input name="password" type="password" required={editing} disabled={busy} />
        </label>}
        {editing && passwordMode !== 'keep' && <>
          <label className="check-option">
            <input type="checkbox" name="reset" aria-describedby="reset-members-hint" disabled={busy} />{t('resetMembers')}
          </label>
          <small id="reset-members-hint">{t('resetMembersHint')}</small>
        </>}
        {!editing && <small>{t('passwordVisibility')}</small>}
        <button className="primary" disabled={busy}>{t(editing ? 'saveChannel' : 'createAndJoin')}</button>
        {dialog.kind === 'settings' && <button type="button" className="quiet" disabled={busy}
          onClick={() => listBans(dialog.channelId)}>{t('bannedMembers')}</button>}
      </form>;
      break;
    }
    case 'members':
      title = t('onlineMembers');
      content = <ul className="members">{online.members.map(member => <li key={member.id}>
        <MemberLabel member={member} t={t} own={member.id === online.self} owner={member.id === active?.owner} muted={member.muted} />
        {owner && member.id !== online.self && <div className="member-actions">
          <ChannelAction icon="transfer_owner" label={t('transferOwner')} disabled={busy}
            onClick={() => show({ kind: 'moderate', channelId: dialog.channelId, action: 'transfer_owner', member })} />
          <ChannelAction icon={member.muted ? 'unmute' : 'mute'} label={t(member.muted ? 'unmuteMember' : 'muteMember')} disabled={busy}
            onClick={() => {
              if (member.muted) submit({ type: 'unmute', channel: dialog.channelId, target: member.id }, () => {});
              else show({ kind: 'moderate', channelId: dialog.channelId, action: 'mute', member });
            }} />
          <ChannelAction icon="kick" label={t('kickMember')} disabled={busy}
            onClick={() => show({ kind: 'moderate', channelId: dialog.channelId, action: 'kick', member })} />
          <ChannelAction icon="ban" label={t('banMember')} disabled={busy}
            onClick={() => show({ kind: 'moderate', channelId: dialog.channelId, action: 'ban', member })} />
        </div>}
      </li>)}</ul>;
      break;
    case 'bans':
      title = t('bannedMembers');
      content = <div className="dialog-stack">
        {busy && <p className="muted" role="status">{t('loadingMembers')}</p>}
        {!busy && dialog.bans.length === 0 && !error && <p className="muted">{t('noBannedMembers')}</p>}
        <ul className="members">{dialog.bans.map(member => <li key={member.id}>
          <MemberLabel member={member} t={t} />
          <button className="quiet" disabled={busy} onClick={() => show({ kind: 'moderate', channelId: dialog.channelId, action: 'unban', member })}>{t('unbanMember')}</button>
        </li>)}</ul>
        <button className="quiet" disabled={busy} onClick={() => show({ kind: 'settings', channelId: dialog.channelId })}>{t('manageChannel')}</button>
      </div>;
      break;
    case 'moderate': {
      const { action, channelId, member } = dialog;
      const removesMember = action === 'kick' || action === 'ban';
      title = t(moderationLabels[action]);
      content = <div className="dialog-stack">
        <p className="channel-prompt">{t(moderationPrompts[action], { name: member.name })}</p>
        {(action === 'transfer_owner' || action === 'mute') && <small className="copyable">{member.word}</small>}
        {removesMember && active?.count === 2 && <small>{t('moderationClosesChannel')}</small>}
        {action === 'mute' && <label>{t('muteDuration')}
          <select value={muteMinutes} disabled={busy} onChange={event => setMuteMinutes(Number(event.currentTarget.value))}>
            {muteDurations.map(minutes => <option key={minutes} value={minutes}>{t('durationMinutes', { count: minutes })}</option>)}
          </select>
        </label>}
        <button className={removesMember ? 'primary danger' : 'primary'} disabled={busy}
          onClick={() => {
            const target = { channel: channelId, target: member.id };
            submit(action === 'mute' ? { ...target, type: action, mute_minutes: muteMinutes } : { ...target, type: action }, () => {
              if (action === 'unban') listBans(channelId);
              else show({ kind: 'members', channelId });
            });
          }}>{t('confirmAction')}</button>
      </div>;
      break;
    }
    case 'disconnect':
      title = t('disconnect');
      content = <div className="dialog-stack">
        <p>{t('confirmDisconnect')}</p>
        <button className="primary danger" onClick={disconnect}>{t('disconnect')}</button>
      </div>;
      break;
    case 'leave':
      title = t('leaveChannel');
      content = <div className="dialog-stack">
        <p className="channel-prompt">{t('confirmLeave', { name: active?.name ?? '' })}</p>
        <button className="primary danger" disabled={busy} onClick={() => submit({ type: 'leave', channel: dialog.channelId })}>{title}</button>
      </div>;
      break;
  }
  const dialogError = formError || error;
  return <Modal close={close} closeLabel={t('close')} busy={busy} title={title}>
    {content}
    {dialogError && <p className="dialog-error error" role="alert">{t(dialogError)}</p>}
  </Modal>;
}

const channelActionPaths = {
  chat: 'M20.5 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.7-3.6a7.5 7.5 0 1 1 13.8-3.9Z',
  refresh: 'M20 10a8 8 0 0 0-14-4L3 9m0-5v5h5m-4 5a8 8 0 0 0 14 4l3-3m0 5v-5h-5',
  subscribe: 'M12 5v14M5 12h14',
  kick: 'M10 17l5-5-5-5m5 5H3m10-8h5a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3h-5',
  ban: 'M18.4 18.4 5.6 5.6M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  transfer_owner: 'm3 6 4 4 5-6 5 6 4-4-2 12H5L3 6Zm2 15h14',
  mute: 'M3 9h4l5-4v14l-5-4H3V9Zm13 1 5 5m0-5-5 5',
  unmute: 'M3 9h4l5-4v14l-5-4H3V9Zm13 0a4 4 0 0 1 0 6m3-8a7 7 0 0 1 0 10',
};

function ChannelAction({ icon, label, disabled, onClick, type = 'button', primary }: {
  icon: keyof typeof channelActionPaths; label: string; disabled: boolean;
  onClick?(): void; type?: 'button' | 'submit'; primary?: boolean;
}) {
  const appearance = primary ? 'primary' : icon === 'ban' ? 'quiet danger-text' : 'quiet';
  const transferClass = icon === 'transfer_owner' ? ' transfer-owner' : '';
  return <button type={type} className={`channel-action square-action ${appearance}${transferClass}`} aria-label={label} title={label}
    disabled={disabled} onClick={onClick}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={channelActionPaths[icon]} />
    </svg>
  </button>;
}

const noticeMessages = {
  kicked: 'noticeKicked', banned: 'noticeBanned', unbanned: 'noticeUnbanned',
  password_reset: 'noticePasswordReset', channel_closed: 'noticeChannelClosed',
  ownership_transferred: 'noticeOwnershipTransferred', muted: 'noticeMuted', unmuted: 'noticeUnmuted',
} as const;

export function ChannelNoticeDialog({ notices, t, close }: { notices: ChannelNotice[]; t: Translate; close(): void }) {
  const messages = notices.flatMap(({ code, name }) => {
    const message = noticeMessages[code];
    return message ? [t(message, { name })] : [];
  });
  if (!messages.length) return null;
  return <Modal close={close} closeLabel={t('close')} title={t('channelNoticeTitle')} notices={messages} />;
}

function MemberLabel({ member, t, own, owner, muted, offline }: {
  member: Member; t: Translate; own?: boolean; owner?: boolean; muted?: boolean; offline?: boolean;
}) {
  return <>
    <PersonalAvatar member={member} />
    <span className="channel-label">
      <strong><span className="copyable">{member.name}</span></strong>
      <small><span className="copyable">{member.word}</span>{own && ' · ' + t('you')}{owner && ' · ' + t('channelOwner')}{offline && ' · ' + t('userOffline')}</small>
      {muted && <small className="member-muted">{t('memberMuted')}</small>}
    </span>
  </>;
}

function Modal({ children, close, title, closeLabel, busy, notices }: {
  children?: ReactNode; close(): void; title: string; closeLabel: string; busy?: boolean; notices?: string[];
}) {
  const node = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const noticeId = `${titleId}-notice`;
  useEffect(() => { node.current?.showModal(); }, []);
  return <dialog ref={node} role={notices ? 'alertdialog' : undefined}
    onCancel={event => { event.preventDefault(); close(); }} aria-labelledby={titleId} aria-describedby={notices ? noticeId : undefined}>
    <div className="dialog-heading">
      <h2 id={titleId}>{title}</h2>
      <button type="button" className="dialog-close" aria-label={closeLabel} title={closeLabel} disabled={busy} onClick={close}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
          <path d="m6 6 12 12M18 6 6 18" />
        </svg>
      </button>
    </div>
    {notices && <div id={noticeId} className="dialog-stack channel-prompt">
      {notices.map((notice, index) => <p key={index}>{notice}</p>)}
    </div>}
    {children}
  </dialog>;
}
