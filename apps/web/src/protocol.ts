import { UIError, type MessageKey } from './locales.ts';

export type Member = { id: string; name: string; word: string };
export type ChannelTitle = { text: string; color: string };
export type ChannelMember = Member & { muted?: boolean; admin?: boolean; title?: ChannelTitle };
export type Channel = { id: string; name?: string; description?: string; locked: boolean; count: number; owner?: string; admin?: boolean; direct_peer?: Member };
export type State = {
  type: 'state'; protocol: number; self: string; channel: string; channels: Channel[];
  members: ChannelMember[]; request_id?: number; notices?: ChannelNotice[];
};
export type HostVersion = { type: 'version'; version: string; protocol: number };
export type Mention = { id: string; start: number; end: number };
export const allMentionID = '@all';
export type AttachmentInfo = { name: string; size: number; image_type?: string };
export type Attachment = AttachmentInfo & { blob?: Blob };
export type MessageRequest = { type: 'message'; channel: string; text: string; reply_to?: string; mentions?: Mention[]; markdown?: boolean };
export type ChannelShare = { id: string; name: string; locked: boolean };
export type Message = Omit<MessageRequest, 'text'> & {
  text?: string; shared_channel?: ChannelShare;
  id: string; sender: Member; time: string; request_id?: number; attachment?: Attachment;
  queued?: boolean; offline_delivery?: boolean;
  sender_role?: 'owner' | 'admin';
  sender_title?: ChannelTitle;
};
export type AttachmentStart = Omit<MessageRequest, 'type'> & { type: 'attachment_start'; attachment: AttachmentInfo };
export type AttachmentEvent = { type: 'attachment_ready'; request_id: number } | { type: 'attachment_chunk'; data: string };
export const reactionEmoji = ['👍', '❤️', '😂', '🎉', '😮', '😢'] as const;
export type ReactionEmoji = (typeof reactionEmoji)[number];
export type Reaction = {
  emoji: ReactionEmoji; count: number; own: boolean; people?: Pick<Member, 'name' | 'word'>[];
};
export type ReactionEvent = { type: 'reaction'; channel: string; id: string; reaction: Reaction; request_id?: number };
export type ReactionRequest = { type: 'react'; channel: string; message_id: string; emoji: ReactionEmoji; active: boolean };
export type Sticker = { glyph: number; x: number; y: number; size: number; angle: number };
export type Prank = { type: 'prank'; sender: Member; text: string; stickers: Sticker[]; request_id?: never };
export type PrankSent = { type: 'prank_sent'; request_id: number };
export type Pat = { type: 'pat'; channel: string; id: string; sender: Member; target: Member; request_id?: number };
export type DiscoveryUser = Member & { offline?: boolean };
export type Discovery = { type: 'discovery'; channels?: Channel[]; users?: DiscoveryUser[]; request_id: number };
export type Bans = { type: 'bans'; channel: string; bans?: Member[]; request_id: number };
export type ChannelNotice = {
  channel: string; name: string;
  code: 'kicked' | 'banned' | 'unbanned' | 'password_reset' | 'channel_closed' | 'ownership_transferred' | 'muted' | 'unmuted'
    | 'admin_granted' | 'admin_revoked';
};
export type HostEvent = Prank | PrankSent | State | Message | Pat | ReactionEvent | Discovery | Bans | {
  type: 'error'; code: string; protocol?: number; challenge?: string; request_id?: number;
};

export type ChannelRequest =
  | { type: 'prank'; channel: string; target: string; text: string; stickers: Sticker[] }
  | { type: 'discover'; include_private: boolean; include_offline: boolean }
  | { type: 'open_direct'; target: string }
  | { type: 'create'; name: string; description: string; password: string }
  | { type: 'subscribe'; channel: string; password?: string }
  | { type: 'share_channel'; channel: string; target: string; confirm_locked?: true }
  | { type: 'join_shared_channel'; channel: string; message_id: string }
  | { type: 'select' | 'leave' | 'list_bans'; channel: string }
  | { type: 'kick' | 'ban' | 'unban' | 'transfer_owner' | 'unmute' | 'pat'; channel: string; target: string }
  | { type: 'grant_admin' | 'revoke_admin'; channel: string; target: string }
  | { type: 'set_title'; channel: string; target: string; title: ChannelTitle | null }
  | { type: 'mute'; channel: string; target: string; mute_minutes: number }
  | { type: 'update_channel'; channel: string; name: string; description: string; password: string;
      password_change: boolean; reset_members: boolean };

export const utf8 = new TextEncoder();
export const defaultHostPort = 6766;
export const channelProtocol = 15;
export const skirmishID = 'skirmish';
export const channelTitleLimit = 64;
export const attachmentLimit = 5 * 1024 * 1024;
export const attachmentChunkLimit = 44 * 1024;

function versionParts(version: unknown) {
  if (typeof version !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
    throw new UIError('protocolError');
  }
  const parts = version.split('.').map(Number);
  if (!parts.every(Number.isSafeInteger)) throw new UIError('protocolError');
  return parts;
}

export function isHostOutdated(host: unknown, web: string) {
  const [hostMajor, hostMinor] = versionParts(host);
  const [webMajor, webMinor] = versionParts(web);
  return hostMajor < webMajor || (hostMajor === webMajor && hostMinor < webMinor);
}

export function addressForHost(value: string) {
  const input = value.trim();
  const ipv4 = /^((?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3})(?::(\d{1,5}))?$/.exec(input);
  const ipv6 = /^(\[[\da-f:.]+\])(?::(\d{1,5}))?$/i.exec(input);
  // Bare IPv6 addresses use the default port. Brackets disambiguate a custom port.
  const bareIPv6 = !ipv4 && !ipv6 && /^[\da-f:.]+$/i.test(input) && input.includes(':') && input.indexOf(':') !== input.lastIndexOf(':');
  const host = ipv4?.[1] ?? ipv6?.[1] ?? (bareIPv6 ? `[${input}]` : '');
  const port = Number(ipv4?.[2] ?? ipv6?.[2] ?? defaultHostPort);
  if (!host || port < 1 || port > 65535) throw new UIError('invalidAddress');
  try { return new URL(`ws://${host}:${port}/chat`).href; }
  catch { throw new UIError('invalidAddress'); }
}

export function hostAddressFromPaste(value: string) {
  const copied = /^ws:\/\/([^/?#]+)\/chat$/i.exec(value.trim())?.[1];
  if (!copied) return undefined;
  try {
    addressForHost(copied);
    return copied;
  } catch {
    return undefined;
  }
}

export function normalizeFingerprint(value: string) {
  const fingerprint = value.replace(/[\s-]/g, '');
  if (!/^[2-9A-HJ-NP-Z]{8}$/i.test(fingerprint)) throw new UIError('invalidFingerprint');
  return fingerprint.toUpperCase();
}

export function validateIdentity(name: string, passcode: string) {
  // Same whitespace set as Go's strings.TrimSpace.
  const trimmed = name.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '');
  if (!trimmed || utf8.encode(trimmed).length > 96) throw new UIError('invalidNameLength');
  const size = utf8.encode(passcode).length;
  if ([...passcode].length < 16 || size > 512) throw new UIError('invalidPasscodeLength');
  return trimmed;
}

export const mentionLabel = (name: string) => '@' + name;

export const draftFits = (message: MessageRequest | AttachmentStart, requestID: number, prefix = '') =>
  utf8.encode(prefix + message.text).length <= 2048 &&
  utf8.encode(JSON.stringify({ ...message, request_id: requestID })).length <= 4096;

const hostErrors = new Map<string, MessageKey>([
  ['invalid_name', 'invalidNameLength'], ['invalid_identity', 'invalidIdentity'],
  ['invalid_takeover', 'invalidTakeover'], ['stale_takeover', 'staleTakeover'],
  ['takeover_rate_limited', 'takeoverRateLimited'], ['invalid_channel', 'invalidChannel'],
  ['wrong_password', 'wrongPassword'], ['channel_not_found', 'channelNotFound'], ['invalid_message', 'invalidMessage'],
  ['channel_share_unavailable', 'channelShareUnavailable'],
  ['share_confirmation_required', 'shareConfirmationRequired'],
  ['invalid_channel_description', 'invalidChannelDescription'],
  ['incompatible_protocol', 'incompatibleProtocol'], ['channel_limit', 'channelLimit'],
  ['channel_banned', 'channelBanned'], ['not_subscribed', 'notSubscribed'], ['hub_required', 'hubRequired'],
  ['owner_required', 'ownerRequired'], ['password_unchanged', 'passwordUnchanged'],
  ['moderator_required', 'moderatorRequired'], ['admin_limit', 'adminLimit'],
  ['invalid_title', 'invalidChannelTitle'],
  ['invalid_member', 'invalidMember'], ['ban_limit', 'banLimit'], ['ban_not_found', 'banNotFound'],
  ['invalid_reply', 'invalidReply'], ['invalid_mention', 'invalidMention'], ['mention_unavailable', 'mentionUnavailable'],
  ['reply_unavailable', 'originalUnavailable'],
  ['channel_muted', 'channelMuted'], ['invalid_mute_duration', 'invalidMuteDuration'], ['mute_limit', 'muteLimit'],
  ['direct_unavailable', 'directUnavailable'], ['direct_limit', 'directLimit'],
  ['direct_queue_full', 'directQueueFull'],
  ['invalid_reaction', 'invalidReaction'], ['reaction_unavailable', 'reactionUnavailable'], ['reaction_limit', 'reactionLimit'],
  ['invalid_attachment', 'invalidAttachment'], ['attachment_too_large', 'attachmentTooLarge'],
  ['attachment_busy', 'attachmentBusy'], ['attachment_interrupted', 'attachmentInterrupted'],
  ['prank_rate_limited', 'prankRateLimited'], ['invalid_prank', 'invalidPrank'],
  ['pat_rate_limited', 'patRateLimited'],
]);

export const hostErrorKey = (code: string) => hostErrors.get(code) ?? 'hostError';
