import type { ChannelTitle } from './protocol';

export function ChannelTitleBadge({ title }: { title: ChannelTitle }) {
  const { text, color } = title;
  if (!/^#[0-9a-f]{6}$/i.test(color)) return null;
  const [red, green, blue] = [1, 3, 5].map(offset => {
    const channel = parseInt(color.slice(offset, offset + 2), 16) / 255;
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
  });
  const luminance = .2126 * red + .7152 * green + .0722 * blue;
  return <span className="channel-title-badge" style={{ backgroundColor: color, color: luminance > .179 ? '#000' : '#fff' }}>{text}</span>;
}
