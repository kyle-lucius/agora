import type { CSSProperties } from 'react';
import type { Member } from './protocol';

const initials = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function PersonalAvatar({ member }: { member?: Pick<Member, 'name' | 'word'> }) {
  let hash = 2166136261;
  for (const char of member?.word ?? '') {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  }
  const hue = (hash >>> 0) % 360;
  const initial = member && initials.segment(member.name).containing(0)?.segment;
  return <span className="avatar personal" aria-hidden="true" style={{ '--avatar-hue': hue } as CSSProperties}>
    {initial}
  </span>;
}
