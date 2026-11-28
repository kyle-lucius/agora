import { UIError, type MessageKey } from './locales';

export type Member = { id: string; name: string; word: string };
export type Channel = { id: string; name: string; description?: string; locked: boolean; count: number };
export type State = { type: 'state'; self: string; channel: string; channels: Channel[]; members: Member[] };
export type Message = { type: 'message'; channel: string; sender: Member; text: string; time: string };
export type HostEvent = State | Message | { type: 'error'; code: string; challenge?: string };

export const utf8 = new TextEncoder();

export function addressForHost(value: string) {
  let address: URL;
  try { address = new URL(value.trim()); }
  catch { throw new UIError('invalidAddress'); }
  if (!['ws:', 'wss:'].includes(address.protocol) || address.username || address.password ||
      address.search || address.href.includes('#') || !['/', '/chat'].includes(address.pathname)) {
    throw new UIError('invalidAddress');
  }
  address.pathname = '/chat';
  return address.href;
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

export const draftFits = (text: string) =>
  utf8.encode(text).length <= 2048 && utf8.encode(JSON.stringify({ type: 'message', text })).length <= 4096;

const hostErrors = new Map<string, MessageKey>([
  ['invalid_name', 'invalidNameLength'], ['invalid_identity', 'invalidIdentity'],
  ['invalid_takeover', 'invalidTakeover'], ['stale_takeover', 'staleTakeover'],
  ['takeover_rate_limited', 'takeoverRateLimited'], ['invalid_channel', 'invalidChannel'],
  ['wrong_password', 'wrongPassword'], ['channel_not_found', 'channelNotFound'], ['invalid_message', 'invalidMessage'],
  ['invalid_channel_description', 'invalidChannelDescription'],
]);

export const hostErrorKey = (code: string) => hostErrors.get(code) ?? 'hostError';
