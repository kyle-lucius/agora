import { UIError, type MessageKey } from './locales.ts';

export type Member = { id: string; name: string; word: string };
export type Channel = { id: string; name: string; description?: string; locked: boolean; count: number; owner?: string };
export type State = {
  type: 'state'; protocol: number; self: string; channel: string; channels: Channel[];
  members: Member[]; request_id?: number; notices?: ChannelNotice[]; message_features?: boolean;
};
export type Mention = { id: string; start: number; end: number };
export type MessageRequest = { type: 'message'; channel: string; text: string; reply_to?: string; mentions?: Mention[] };
export type Message = MessageRequest & { id?: string; sender: Member; time: string; request_id?: number };
export type Discovery = { type: 'discovery'; channels?: Channel[]; request_id: number };
export type Bans = { type: 'bans'; channel: string; bans?: Member[]; request_id: number };
export type ChannelNotice = {
  channel: string; name: string;
  code: 'kicked' | 'banned' | 'unbanned' | 'password_reset' | 'channel_closed';
};
export type HostEvent = State | Message | Discovery | Bans | {
  type: 'error'; code: string; protocol?: number; challenge?: string; request_id?: number;
};

export type ChannelRequest =
  | { type: 'discover'; include_private: boolean }
  | { type: 'create'; name: string; description: string; password: string }
  | { type: 'subscribe'; channel: string; password?: string }
  | { type: 'select' | 'leave' | 'list_bans'; channel: string }
  | { type: 'kick' | 'ban' | 'unban'; channel: string; target: string }
  | { type: 'update_channel'; channel: string; name: string; description: string; password: string;
      password_change: boolean; reset_members: boolean };

export const utf8 = new TextEncoder();
export const defaultHostPort = 6766;
export const channelProtocol = 3;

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

export const draftFits = (message: MessageRequest, requestID?: number) =>
  utf8.encode(message.text).length <= 2048 &&
  utf8.encode(JSON.stringify({ ...message, request_id: requestID })).length <= 4096;

const hostErrors = new Map<string, MessageKey>([
  ['invalid_name', 'invalidNameLength'], ['invalid_identity', 'invalidIdentity'],
  ['invalid_takeover', 'invalidTakeover'], ['stale_takeover', 'staleTakeover'],
  ['takeover_rate_limited', 'takeoverRateLimited'], ['invalid_channel', 'invalidChannel'],
  ['wrong_password', 'wrongPassword'], ['channel_not_found', 'channelNotFound'], ['invalid_message', 'invalidMessage'],
  ['invalid_channel_description', 'invalidChannelDescription'],
  ['incompatible_protocol', 'incompatibleProtocol'], ['channel_limit', 'channelLimit'],
  ['channel_banned', 'channelBanned'], ['not_subscribed', 'notSubscribed'], ['hub_required', 'hubRequired'],
  ['owner_required', 'ownerRequired'], ['password_unchanged', 'passwordUnchanged'],
  ['invalid_member', 'invalidMember'], ['ban_limit', 'banLimit'], ['ban_not_found', 'banNotFound'],
  ['invalid_reply', 'invalidReply'], ['invalid_mention', 'invalidMention'], ['mention_unavailable', 'mentionUnavailable'],
]);

export const hostErrorKey = (code: string) => hostErrors.get(code) ?? 'hostError';
