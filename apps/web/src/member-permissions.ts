import { skirmishID, type State } from './protocol.ts';

export function memberPermissions(state: State, target: string) {
  const active = state.channels.find(channel => channel.id === state.channel);
  const member = state.members.find(item => item.id === target);
  const present = !!member && !!active && !active.direct_peer;
  const owner = active?.owner === state.self;
  const admin = state.members.some(item => item.id === state.self && item.admin);
  const skirmish = active?.id === skirmishID;
  const other = present && target !== state.self && target !== active?.owner;
  const moderate = other && (owner || (admin && !member?.admin));
  return {
    edit_title: present && (skirmish || owner || (admin && target !== active?.owner)),
    grant_admin: other && owner && !member?.admin,
    revoke_admin: other && owner && !!member?.admin,
    transfer_owner: other && owner,
    mute: moderate && !member?.muted,
    unmute: moderate && !!member?.muted,
    kick: moderate || (skirmish && other),
    ban: other && owner,
  };
}
