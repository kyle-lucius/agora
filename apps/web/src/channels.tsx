import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { utf8, type Channel, type ChannelRequest, type Member, type State } from './protocol';
import type { MessageKey } from './locales';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;
type Moderation = 'kick' | 'ban' | 'unban';

export type Dialog =
  | { kind: 'add' | 'create' }
  | { kind: 'discover'; includePrivate: boolean; channels: Channel[] }
  | { kind: 'subscribe'; channel: Channel; includePrivate: boolean }
  | { kind: 'members' | 'settings' | 'leave'; channelId: string }
  | { kind: 'bans'; channelId: string; bans: Member[] }
  | { kind: 'moderate'; channelId: string; action: Moderation; member: Member };

export function channelTitle(channel: Channel, t: Translate) {
  return channel.id === 'lobby' ? t('lobby') : channel.name;
}

export function ChannelLabel({ channel, t }: { channel: Channel; t: Translate }) {
  return <>
    <span className={channel.id === 'lobby' ? 'avatar lobby' : 'avatar'} aria-hidden="true">{channel.id === 'lobby' ?
      <svg className="hub-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
        <path d="M10 10 6 6m8 4 4-4m-8 8-4 4m8-4 4 4" />
        <circle cx="12" cy="12" r="3" /><circle cx="4.5" cy="4.5" r="1.6" /><circle cx="19.5" cy="4.5" r="1.6" />
        <circle cx="4.5" cy="19.5" r="1.6" /><circle cx="19.5" cy="19.5" r="1.6" />
      </svg> : '#'}</span>
    <span className="channel-label">
      <strong>{channelTitle(channel, t)}{channel.locked && <span className="channel-lock" role="img" aria-label={t('locked')}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3" />
        </svg>
      </span>}</strong>
      <small className="channel-description">{channel.id === 'lobby' ? t('hubDescription') : channel.description}</small>
    </span>
  </>;
}

export function ChannelDialog({ dialog, online, active, t, busy, error, show, discover, listBans, submit }: {
  dialog: Dialog; online: State; active: Channel | undefined; t: Translate; busy: boolean; error: MessageKey | '';
  show(dialog: Dialog | null): void;
  discover(includePrivate: boolean): void;
  listBans(channelId: string): void;
  submit(input: ChannelRequest, complete?: () => void): boolean;
}) {
  const [formError, setFormError] = useState<MessageKey | ''>('');
  const [passwordMode, setPasswordMode] = useState('keep');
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

  let title: string;
  let content: ReactNode;
  switch (dialog.kind) {
    case 'add':
      title = t('addChannel');
      content = <div className="dialog-stack">
        <button className="primary" onClick={() => show({ kind: 'create' })}>{t('createChannel')}</button>
        <button className="quiet" onClick={() => discover(false)}>{t('browseChannels')}</button>
      </div>;
      break;
    case 'discover': {
      title = t('browseChannels');
      const channels = dialog.channels.filter(channel => !online.channels.some(joined => joined.id === channel.id));
      content = <div className="dialog-stack">
        <div className="channel-tools">
          <label className="check-option"><input type="checkbox" checked={dialog.includePrivate} disabled={busy}
            onChange={event => discover(event.currentTarget.checked)} />{t('showPrivateChannels')}</label>
          <button className="quiet" disabled={busy} onClick={() => discover(dialog.includePrivate)}>{t('refreshChannels')}</button>
        </div>
        {busy && channels.length === 0 && <p className="muted" role="status">{t('loadingChannels')}</p>}
        {!busy && channels.length === 0 && !error && <p className="muted">{t('noChannelsFound')}</p>}
        <ul className="discovery-list">{channels.map(channel => <li key={channel.id}>
          <ChannelLabel channel={channel} t={t} />
          <button className="quiet" disabled={busy} aria-label={t('subscribeNamed', { name: channel.name })}
            onClick={() => {
              if (channel.locked) show({ kind: 'subscribe', channel, includePrivate: dialog.includePrivate });
              else submit({ type: 'subscribe', channel: channel.id });
            }}>{t('subscribeChannel')}</button>
        </li>)}</ul>
      </div>;
      break;
    }
    case 'subscribe':
      title = t('subscribeNamed', { name: dialog.channel.name });
      content = <form onSubmit={save} autoComplete="off">
        <label>{t('channelPassword')}<input name="password" type="password" autoFocus required disabled={busy} /></label>
        <button className="primary" disabled={busy}>{t('subscribeChannel')}</button>
        <button type="button" className="quiet" disabled={busy} onClick={() => discover(dialog.includePrivate)}>{t('browseChannels')}</button>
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
        {editing && passwordMode !== 'keep' && <label className="check-option">
          <input type="checkbox" name="reset" disabled={busy} />{t('resetMembers')}
        </label>}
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
        <MemberLabel member={member} t={t} own={member.id === online.self} owner={member.id === active?.owner} />
        {owner && member.id !== online.self && <div className="member-actions">
          <button className="quiet" disabled={busy} onClick={() => show({ kind: 'moderate', channelId: dialog.channelId, action: 'kick', member })}>{t('kickMember')}</button>
          <button className="quiet danger-text" disabled={busy} onClick={() => show({ kind: 'moderate', channelId: dialog.channelId, action: 'ban', member })}>{t('banMember')}</button>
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
      const labels = { kick: 'kickMember', ban: 'banMember', unban: 'unbanMember' } as const;
      const prompts = { kick: 'confirmKick', ban: 'confirmBan', unban: 'confirmUnban' } as const;
      title = t(labels[dialog.action]);
      content = <div className="dialog-stack">
        <p className="channel-prompt">{t(prompts[dialog.action], { name: dialog.member.name })}</p>
        <button className={dialog.action === 'unban' ? 'primary' : 'primary danger'} disabled={busy}
          onClick={() => submit({ type: dialog.action, channel: dialog.channelId, target: dialog.member.id }, () => {
            if (dialog.action === 'unban') listBans(dialog.channelId);
            else show({ kind: 'members', channelId: dialog.channelId });
          })}>{title}</button>
      </div>;
      break;
    }
    case 'leave':
      title = t('leaveChannel');
      content = <div className="dialog-stack">
        <p className="channel-prompt">{t('confirmLeave', { name: active?.name ?? '' })}</p>
        <button className="primary danger" disabled={busy} onClick={() => submit({ type: 'leave', channel: dialog.channelId })}>{title}</button>
      </div>;
      break;
  }
  const dialogError = formError || error;
  return <Modal close={() => { if (!busy) show(null); }} closeLabel={t('close')} busy={busy} title={title}>
    {content}
    {dialogError && <p className="dialog-error error" role="alert">{t(dialogError)}</p>}
  </Modal>;
}

function MemberLabel({ member, t, own, owner }: { member: Member; t: Translate; own?: boolean; owner?: boolean }) {
  return <>
    <span className="avatar personal" aria-hidden="true">{member.name.slice(0, 1)}</span>
    <span className="channel-label">
      <strong><span className="copyable">{member.name}</span></strong>
      <small><span className="copyable">{member.word}</span>{own && ' · ' + t('you')}{owner && ' · ' + t('channelOwner')}</small>
    </span>
  </>;
}

function Modal({ children, close, title, closeLabel, busy }: {
  children: ReactNode; close(): void; title: string; closeLabel: string; busy: boolean;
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
