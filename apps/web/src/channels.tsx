import { PrankEditor } from './prank';
import { memberPermissions } from './member-permissions';
import { ActionIcon, ChannelAction } from './action-icon';
import { useEffect, useId, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { channelTitleLimit, skirmishID, utf8, type Channel, type ChannelMember, type ChannelNotice, type ChannelRequest, type ChannelTitle,
  type DiscoveryUser, type Member, type State } from './protocol';
import type { MessageKey } from './locales';
import { PersonalAvatar } from './avatar';
import { ContextMenu, type Menu, type MenuAction, type OpenMenu } from './context-menu';
import { ChannelRoleIcon } from './channel-role-icon';
import { ChannelTitleBadge } from './channel-title-badge';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;
type Moderation = 'kick' | 'ban' | 'unban' | 'transfer_owner' | 'mute';
const muteDurations = [1, 5, 15, 60];

const moderationLabels = {
  kick: 'kickMember', ban: 'banMember', unban: 'unbanMember', transfer_owner: 'transferOwner', mute: 'muteMember',
} as const;
const moderationPrompts = {
  kick: 'confirmKick', ban: 'confirmBan', unban: 'confirmUnban', transfer_owner: 'confirmTransferOwner', mute: 'confirmMute',
} as const;

export type Dialog =
  | { kind: 'create' | 'disconnect' }
  | { kind: 'discoverChannels'; includePrivate: boolean; channels: Channel[] }
  | { kind: 'discoverUsers'; users: DiscoveryUser[] }
  | { kind: 'subscribe'; channel: Channel; includePrivate: boolean }
  | { kind: 'prank'; channelId: string; target: Member }
  | { kind: 'share'; channelId: string; target: string }
  | { kind: 'settings' | 'leave'; channelId: string }
  | { kind: 'bans'; channelId: string; bans: Member[] }
  | { kind: 'title'; channelId: string; target: string }
  | { kind: 'moderate'; channelId: string; action: Moderation; member: Member };

export function channelTitle(channel: Channel, t: Translate) {
  if (channel.id === skirmishID) return t('skirmish');
  return channel.direct_peer?.name ?? (channel.id === 'lobby' ? t('lobby') : channel.name ?? '');
}

export function ChannelAvatar({ channel }: { channel: Channel }) {
  if (channel.direct_peer) return <PersonalAvatar member={channel.direct_peer} />;
  return <span className={channel.id === 'lobby' ? 'avatar lobby' : 'avatar'}
    aria-hidden="true">{channel.id === 'lobby' ?
    <svg className="hub-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
      <path d="M10 10 6 6m8 4 4-4m-8 8-4 4m8-4 4 4" />
      <circle cx="12" cy="12" r="3" /><circle cx="4.5" cy="4.5" r="1.6" /><circle cx="19.5" cy="4.5" r="1.6" />
      <circle cx="4.5" cy="19.5" r="1.6" /><circle cx="19.5" cy="19.5" r="1.6" />
    </svg> : channel.id === skirmishID ? <svg className="hub-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {/* Lucide Swords, ISC license. See public/icons/Lucide-LICENSE.txt. */}
      <path d="m13 19 6-6" />
      <path d="M14.5 17.5 3.586 6.586A2 2 0 0 1 3 5.172V3h2.172a2 2 0 0 1 1.414.586L17.5 14.5" />
      <path d="m14.828 6.172 2.586-2.586A2 2 0 0 1 18.828 3H21v2.172a2 2 0 0 1-.586 1.414l-2.586 2.586" />
      <path d="m16 16 4 4" />
      <path d="m19 21 2-2" />
      <path d="m5 14 4 4" />
      <path d="m5 21-2-2" />
      <path d="M7.5 16.5 4 20" />
    </svg> : <ActionIcon icon="hash" className="hub-icon" />}</span>;
}

export function channelDescription(channel: Channel, t: Translate) {
  if (channel.direct_peer) return channel.direct_peer.word;
  return channel.id === 'lobby' || channel.id === skirmishID ? t('hubDescription') : channel.description;
}

export function ChannelLabel({ channel, t }: { channel: Channel; t: Translate }) {
  return <>
    <ChannelAvatar channel={channel} />
    <span className="channel-label">
      <strong>{channelTitle(channel, t)}{channel.direct_peer && <span className={`presence-dot ${channel.count > 1 ? 'online' : 'offline'}`}
        role="img" aria-label={t(channel.count > 1 ? 'userOnline' : 'userOffline')} />}{channel.locked && <span className="channel-lock" role="img" aria-label={t('locked')}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3" />
        </svg>
      </span>}</strong>
      <small className="channel-description">{channelDescription(channel, t)}</small>
    </span>
  </>;
}

export function ChannelDialog({ dialog, online, active, t, busy, error, show, discoverChannels, discoverUsers, listBans, submit, disconnect, includeOffline,
  openMenu, userActions, menu, closeMenu }: {
  dialog: Dialog; online: State; active: Channel | undefined; t: Translate; busy: boolean; error: MessageKey | '';
  show(dialog: Dialog | null): void;
  discoverChannels(includePrivate: boolean): void;
  discoverUsers(offline?: boolean): void;
  includeOffline: boolean;
  listBans(channelId: string): void;
  submit(input: ChannelRequest, complete?: () => void): boolean;
  disconnect(): void;
  openMenu: OpenMenu;
  userActions(id: string): MenuAction[];
  menu: Menu | null;
  closeMenu(): void;
}) {
  const [formError, setFormError] = useState<MessageKey | ''>('');
  const [passwordMode, setPasswordMode] = useState('keep');
  const [muteMinutes, setMuteMinutes] = useState(5);
  const owner = active?.owner === online.self;
  const skirmish = active?.id === skirmishID;
  if ('channelId' in dialog && dialog.kind !== 'leave' && dialog.channelId !== active?.id) return null;
  const leaving = dialog.kind === 'leave' ? online.channels.find(channel => channel.id === dialog.channelId) : undefined;
  if (dialog.kind === 'leave' && (!leaving || leaving.id === 'lobby' || leaving.direct_peer)) return null;
  if ((dialog.kind === 'settings' || dialog.kind === 'bans') && !owner) return null;
  if (dialog.kind === 'moderate') {
    const allowed = dialog.action === 'unban' ? owner : memberPermissions(online, dialog.member.id)[dialog.action];
    if (!allowed) {
      return <Modal close={close} closeLabel={t('close')} title={t(moderationLabels[dialog.action])}>
        <p role="alert">{t('invalidMember')}</p>
      </Modal>;
    }
  }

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
    if (dialog.kind === 'subscribe') discoverChannels(dialog.includePrivate);
    else show(null);
  }

  function memberMenu(member: Member) {
    return member.id === online.self ? undefined : (event: MouseEvent) => openMenu(event, userActions(member.id));
  }

  let title: string;
  let content: ReactNode;
  switch (dialog.kind) {
    case 'discoverUsers':
      title = t('discoverUsers');
      content = <div className="dialog-stack">
        <div className="channel-tools">
          <label className="check-option"><input type="checkbox" checked={includeOffline} disabled={busy}
            onChange={event => discoverUsers(event.currentTarget.checked)} />{t('showOfflineUsers')}</label>
          <ChannelAction icon="refresh" label={t('refreshUsers')} disabled={busy}
            onClick={() => discoverUsers()} />
        </div>
        {busy && dialog.users.length === 0 && <p className="muted" role="status">{t('loadingMembers')}</p>}
        <ul className="members discovery-users">{dialog.users.map(member => <li key={member.id}>
          <MemberLabel member={member} t={t} own={member.id === online.self} offline={member.offline} onNameMenu={memberMenu(member)} />
          {member.id !== online.self && <ChannelAction icon="chat"
            label={t('chatWith', { name: member.name })}
            disabled={busy} onClick={() => submit({ type: 'open_direct', target: member.id })} />}
        </li>)}</ul>
      </div>
      break;
    case 'discoverChannels': {
      title = t('discoverChannels');
      const channels = dialog.channels.filter(channel => !online.channels.some(joined => joined.id === channel.id));
      content = <div className="dialog-stack">
        <div className="channel-tools">
          <label className="check-option"><input type="checkbox" checked={dialog.includePrivate} disabled={busy}
            onChange={event => discoverChannels(event.currentTarget.checked)} />{t('showPrivateChannels')}</label>
          <ChannelAction icon="refresh" label={t('refreshChannels')} disabled={busy} onClick={() => discoverChannels(dialog.includePrivate)} />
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
        <button className="primary" disabled={busy} onClick={() => show({ kind: 'create' })}>{t('createChannel')}</button>
      </div>;
      break;
    }
    case 'subscribe':
      title = t('subscribeNamed', { name: channelTitle(dialog.channel, t) });
      content = <form onSubmit={save} autoComplete="off">
        <label>{t('channelPassword')}<input name="password" type="password" autoFocus required disabled={busy} /></label>
        <div className="channel-tools">
          <button type="button" className="quiet" disabled={busy} onClick={() => discoverChannels(dialog.includePrivate)}>{t('discoverChannels')}</button>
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
        <button className="primary" disabled={busy}>{t(editing ? 'saveChannel' : 'createAndJoin')}</button>
        {dialog.kind === 'settings' && <button type="button" className="quiet" disabled={busy}
          onClick={() => listBans(dialog.channelId)}>{t('bannedMembers')}</button>}
      </form>;
      break;
    }
    case 'title': {
      const target = online.members.find(member => member.id === dialog.target);
      title = t('editMemberTitle');
      content = target && memberPermissions(online, target.id).edit_title ? <MemberTitleForm member={target} t={t} busy={busy}
        onSave={title => submit({ type: 'set_title', channel: dialog.channelId, target: target.id, title }, close)} />
        : <p role="alert">{t('invalidMember')}</p>;
      break;
    }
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
        <small className="copyable">{member.word}</small>
        {removesMember && !skirmish && active?.count === 2 && <small>{t('moderationClosesChannel')}</small>}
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
              else show(null);
            });
          }}>{t('confirmAction')}</button>
      </div>;
      break;
    }
    case 'prank': {
      const present = online.members.some(member => member.id === dialog.target.id);
      title = t('prank');
      content = <PrankEditor target={dialog.target} t={t} busy={busy} present={present}
        send={(stickers, text) => submit({ type: 'prank', channel: dialog.channelId, target: dialog.target.id, stickers, text })} />;
      break;
    }
    case 'share': {
      const source = online.channels.find(channel => channel.id === dialog.target);
      const canShare = source && active?.id === dialog.channelId &&
        (!source.locked || source.owner === online.self || source.admin);
      title = t('shareChannel');
      content = <div className="dialog-stack">
        <p className="channel-prompt share-warning">{source && active ? t('confirmPrivateShare', {
          name: channelTitle(source, t), chat: channelTitle(active, t),
        }) : t('channelShareUnavailable')}</p>
        <button type="button" className="primary" disabled={busy || !canShare}
          onClick={() => submit({ type: 'share_channel', channel: dialog.channelId, target: dialog.target, confirm_locked: true })}>
          {t('confirmAction')}
        </button>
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
        <p className="channel-prompt">{leaving?.id === skirmishID ? t('confirmLeaveSkirmish')
          : t('confirmLeave', { name: leaving?.name ?? '' })}</p>
        {leaving && leaving.owner === online.self && leaving.count > 2 &&
          <p>{t('leaveOwnerTransfer')}</p>}
        <button className="primary danger" disabled={busy} onClick={() => submit({ type: 'leave', channel: dialog.channelId })}>{title}</button>
      </div>;
      break;
  }
  const dialogError = formError || error;
  return <Modal close={close} closeLabel={t('close')} busy={busy} title={title}
    className={dialog.kind === 'prank' ? 'prank-dialog' : undefined}>
    {content}
    {dialogError && <p className="dialog-error error" role="alert">{t(dialogError)}</p>}
    {menu && <ContextMenu menu={menu} close={closeMenu} />}
  </Modal>;
}

function MemberTitleForm({ member, t, busy, onSave }: {
  member: ChannelMember; t: Translate; busy: boolean; onSave(title: ChannelTitle | null): void;
}) {
  const [text, setText] = useState(member.title?.text ?? '');
  const [color, setColor] = useState(member.title?.color ?? '#126bbb');
  const [invalid, setInvalid] = useState(false);
  const label = text.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '');

  return <form className="dialog-stack" onSubmit={event => {
    event.preventDefault();
    if (!label || utf8.encode(label).length > channelTitleLimit || /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u.test(label)) {
      setInvalid(true);
      return;
    }
    onSave({ text: label, color });
  }}>
    <p className="channel-prompt">{member.name} <small className="copyable">{member.word}</small></p>
    <label>{t('memberTitleText')}<input name="title" value={text} autoFocus disabled={busy} onChange={event => {
      setText(event.currentTarget.value);
      setInvalid(false);
    }} /></label>
    <label>{t('memberTitleColor')}<input className="channel-title-color" type="color" value={color} disabled={busy}
      onChange={event => setColor(event.currentTarget.value)} /></label>
    <div className="channel-title-preview">{label && <ChannelTitleBadge title={{ text: label, color }} />}</div>
    {invalid && <p className="error" role="alert">{t('invalidChannelTitle')}</p>}
    <button type="submit" className="primary" disabled={busy}>{t('saveChannel')}</button>
    {member.title && <button type="button" className="quiet danger-text" disabled={busy} onClick={() => onSave(null)}>{t('removeMemberTitle')}</button>}
  </form>;
}

const noticeMessages = {
  kicked: 'noticeKicked', banned: 'noticeBanned', unbanned: 'noticeUnbanned',
  password_reset: 'noticePasswordReset', channel_closed: 'noticeChannelClosed',
  ownership_transferred: 'noticeOwnershipTransferred', muted: 'noticeMuted', unmuted: 'noticeUnmuted',
  admin_granted: 'noticeAdminGranted', admin_revoked: 'noticeAdminRevoked',
} as const;

export function ChannelNoticeDialog({ notices, t, close }: { notices: ChannelNotice[]; t: Translate; close(): void }) {
  const messages = notices.flatMap(({ code, name, channel }) => {
    const message = noticeMessages[code];
    return message ? [t(message, { name: channel === skirmishID ? t('skirmish') : name })] : [];
  });
  if (!messages.length) return null;
  return <Modal close={close} closeLabel={t('close')} title={t('channelNoticeTitle')} notices={messages} />;
}

export function MemberLabel({ member, t, own, owner, muted, admin, offline, onNameMenu }: {
  member: Member; t: Translate; own?: boolean; owner?: boolean; muted?: boolean; admin?: boolean; offline?: boolean;
  onNameMenu?: (event: MouseEvent) => void;
}) {
  const role = owner ? 'owner' : admin ? 'admin' : undefined;
  return <>
    <PersonalAvatar member={member} />
    <span className="channel-label">
      <strong><span className="copyable" onContextMenu={onNameMenu}>{member.name}</span>
        {role && <ChannelRoleIcon role={role} label={t(role === 'owner' ? 'channelOwner' : 'channelAdmin')}
          className={`member-role-icon ${role}`} />}</strong>
      <small><span className="copyable">{member.word}</span>{own && ' · ' + t('you')}{offline && ' · ' + t('userOffline')}</small>
      {muted && <small className="member-muted">{t('memberMuted')}</small>}
    </span>
  </>;
}

export function Modal({ children, close, title, closeLabel, busy, notices, className }: {
  children?: ReactNode; close(): void; title: string; closeLabel: string; busy?: boolean; notices?: string[]; className?: string;
}) {
  const node = useRef<HTMLDialogElement>(null);
  const closing = useRef(false);
  const closeTimer = useRef<number | undefined>(undefined);
  const titleId = useId();
  const noticeId = `${titleId}-notice`;
  useEffect(() => {
    node.current?.showModal();
    return () => window.clearTimeout(closeTimer.current);
  }, []);

  function dismiss() {
    const dialog = node.current;
    if (!dialog || busy || closing.current) return;
    if (!matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      close();
      return;
    }
    closing.current = true;
    dialog.dataset.closing = 'true';
    const animation = dialog.getAnimations().find(animation => animation instanceof CSSAnimation && animation.animationName === 'agora-dialog-out');
    if (!animation) { close(); return; }
    const finish = () => {
      if (closeTimer.current === undefined) return;
      window.clearTimeout(closeTimer.current);
      closeTimer.current = undefined;
      if (dialog.isConnected) close();
    };
    // A background tab can stop rendering before the animation finishes.
    closeTimer.current = window.setTimeout(finish, Number(animation.effect?.getComputedTiming().endTime ?? 0) + 50);
    void animation.finished.then(finish, finish);
  }

  return <dialog ref={node} className={className} role={notices ? 'alertdialog' : undefined}
    onCancel={event => { event.preventDefault(); dismiss(); }} aria-labelledby={titleId} aria-describedby={notices ? noticeId : undefined}>
    <div className="dialog-heading">
      <h2 id={titleId}>{title}</h2>
      <button type="button" className="dialog-close" aria-label={closeLabel} title={closeLabel} disabled={busy} onClick={dismiss}>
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
