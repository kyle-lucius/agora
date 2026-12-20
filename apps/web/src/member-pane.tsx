import { useRef, useState, type MouseEvent } from 'react';
import { ActionIcon } from './action-icon';
import { MemberLabel, type Dialog } from './channels';
import type { MenuAction, OpenMenu } from './context-menu';
import type { MessageKey } from './locales';
import { memberPermissions } from './member-permissions';
import type { Channel, ChannelMember, ChannelRequest, State } from './protocol';

const maxChannelAdmins = 2;
const minPaneWidth = 176;
const collapseWidth = 100;

export function MemberPane({ online, active, t, busy, request, show, openMenu, userActions }: {
  online: State; active?: Channel; busy: boolean;
  t(key: MessageKey, values?: Record<string, string | number>): string;
  request(input: ChannelRequest): boolean;
  show(dialog: Dialog): void;
  openMenu: OpenMenu;
  userActions(id: string): MenuAction[];
}) {
  const [expanded, setExpanded] = useState(true);
  const [width, setWidth] = useState<number>();
  const pane = useRef<HTMLElement>(null);
  const drag = useRef<{ pointerId: number; x: number; width: number } | null>(null);
  if (!active || active.direct_peer) return null;

  function memberMenu(event: MouseEvent, member: ChannelMember) {
    const target = member.id;
    const channel = online.channel;
    const actions = target === online.self ? [] : userActions(target);
    const allowed = memberPermissions(online, target);
    const confirm = (action: 'kick' | 'ban' | 'transfer_owner' | 'mute') =>
      show({ kind: 'moderate', channelId: channel, member, action });
    if (allowed.edit_title) actions.push({
      label: t('editMemberTitle'), icon: 'edit_title', disabled: busy,
      run: () => show({ kind: 'title', channelId: channel, target }),
    });
    if (allowed.grant_admin || allowed.revoke_admin) {
      const limit = allowed.grant_admin && online.members.filter(item => item.admin).length >= maxChannelAdmins;
      const type = allowed.grant_admin ? 'grant_admin' : 'revoke_admin';
      actions.push({
        label: t(allowed.grant_admin ? 'grantAdmin' : 'revokeAdmin'), icon: type,
        disabled: busy || limit, hint: limit ? t('adminLimit') : undefined,
        run: () => request({ type, channel, target }),
      });
    }
    if (allowed.transfer_owner) actions.push({
      label: t('transferOwner'), icon: 'transfer_owner', disabled: busy, run: () => confirm('transfer_owner'),
    });
    if (allowed.mute) actions.push({
      label: t('muteMember'), icon: 'mute', disabled: busy, run: () => confirm('mute'),
    });
    if (allowed.unmute) actions.push({
      label: t('unmuteMember'), icon: 'unmute', disabled: busy, run: () => request({ type: 'unmute', channel, target }),
    });
    if (allowed.kick) actions.push({
      label: t('kickMember'), icon: 'kick', disabled: busy, danger: true, run: () => confirm('kick'),
    });
    if (allowed.ban) actions.push({
      label: t('banMember'), icon: 'ban', disabled: busy, danger: true, run: () => confirm('ban'),
    });
    if (actions.length) openMenu(event, actions);
  }

  const toggleLabel = t(expanded ? 'hideMembers' : 'showMembers');
  return <>
    <div className="workspace-divider member-divider" aria-hidden="true" data-collapsed={!expanded}
      onPointerDown={event => {
        if (event.pointerType !== 'mouse' || event.button !== 0 || !pane.current) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { pointerId: event.pointerId, x: event.clientX, width: pane.current.getBoundingClientRect().width };
      }}
      onPointerMove={event => {
        const start = drag.current;
        if (!start || event.pointerId !== start.pointerId) return;
        const next = start.width + start.x - event.clientX;
        setExpanded(next >= collapseWidth);
        setWidth(next < collapseWidth ? start.width : Math.max(minPaneWidth, next));
      }}
      onLostPointerCapture={() => {
        if (pane.current && !pane.current.hidden) setWidth(pane.current.getBoundingClientRect().width);
        drag.current = null;
      }} />
    <aside id="channel-members" ref={pane} hidden={!expanded} style={{ width }}
      className="member-pane" aria-label={t('onlineMembers')}>
      <h2 className="list-title">{t('onlineMembers')} · {online.members.length}</h2>
      <ul>{online.members.map(member => <li key={member.id} onContextMenu={event => memberMenu(event, member)}>
        <MemberLabel member={member} t={t} own={member.id === online.self} owner={member.id === active.owner}
          admin={member.admin} muted={member.muted} />
      </li>)}</ul>
    </aside>
    <button className="member-toggle" title={toggleLabel} aria-label={toggleLabel} aria-expanded={expanded}
      aria-controls="channel-members" onClick={() => setExpanded(value => !value)}>
      <ActionIcon icon="chevron" />
    </button>
  </>;
}
