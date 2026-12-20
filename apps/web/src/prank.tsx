import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ActionIcon, ChannelAction } from './action-icon';
import { PersonalAvatar } from './avatar';
import type { MessageKey } from './locales';
import type { Member, Prank, Sticker } from './protocol';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

// One-based wire IDs. Keep the order stable across languages.
const palette = [
  '😂', '😎', '🥹', '🤪', '🥳', '🤔', '😱', '😏',
  '👻', '🤡', '👽', '🤖', '🐸', '😼', '🐥', '🐧',
  '👀', '👄', '👑', '🕶️', '🎩', '🎀', '👍', '🫶',
  '❤️', '💤', '💥', '🔥', '✨', '🌈', '🍕', '🎉',
];
const slots = [[50, 50], [68, 30], [28, 70], [72, 72], [28, 28]];
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, Math.round(value)));

function position({ x, y, size, angle }: Sticker): CSSProperties {
  return { left: x + '%', top: y + '%', fontSize: size + 'cqi', rotate: angle + 'deg' };
}

export function PrankEditor({ t, target, busy, present, send }: {
  t: Translate; target: Member; busy: boolean; present: boolean; send(stickers: Sticker[], text: string): void;
}) {
  const [layers, setLayers] = useState<Sticker[]>([]);
  const [selected, select] = useState(0);
  const [caption, setCaption] = useState('');
  const drag = useRef<{ id: number; x: number; y: number; layer: Sticker; width: number } | null>(null);
  const current = layers[selected];
  const length = [...caption].length;
  const valid = !!current && !!caption.trim() && length <= 80 && present && !busy;

  function add(glyph: number) {
    const [x, y] = slots[layers.length];
    setLayers([...layers, { glyph, x, y, size: layers.length ? 30 : 55, angle: 0 }]);
    select(layers.length);
  }
  function update(index: number, changes: Partial<Sticker>) {
    setLayers(old => old.map((item, i) => i === index ? { ...item, ...changes } : item));
  }
  function move(index: number, layer: Sticker, dx: number, dy: number) {
    const edge = Math.ceil(layer.size / 2);
    update(index, { x: clamp(layer.x + dx, edge, 100 - edge), y: clamp(layer.y + dy, edge, 100 - edge) });
  }
  function resize(delta: number) {
    const size = clamp(current.size + delta, 15, 70);
    const edge = Math.ceil(size / 2);
    update(selected, { size, x: clamp(current.x, edge, 100 - edge), y: clamp(current.y, edge, 100 - edge) });
  }
  function remove() {
    setLayers(layers.filter((_, i) => i !== selected));
    select(Math.max(0, selected - 1));
  }

  return <form onSubmit={event => {
    event.preventDefault();
    if (valid) send(layers, caption.trim());
  }}>
    <div className="prank-target">
      <PersonalAvatar member={target} />
      <strong className="copyable">{target.name}</strong><small className="copyable">{target.word}</small>
    </div>
    <div className="prank-layout">
      <div className="sticker-board sticker-preview">
        {!layers.length && <span className="muted">{t('prankHint')}</span>}
        {layers.map((item, i) => <button key={i} type="button" className="sticker" style={position(item)}
          aria-pressed={i === selected} disabled={busy} onClick={() => select(i)}
          onPointerDown={event => {
            if (event.button !== 0 || !event.isPrimary) return;
            select(i);
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, layer: item,
              width: event.currentTarget.parentElement!.clientWidth };
          }}
          onPointerMove={event => {
            const start = drag.current;
            if (start?.id !== event.pointerId) return;
            move(i, start.layer, (event.clientX - start.x) * 100 / start.width, (event.clientY - start.y) * 100 / start.width);
          }}
          onLostPointerCapture={() => { drag.current = null; }}
          onKeyDown={event => {
            if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
            event.preventDefault();
            select(i);
            move(i, item, event.key === 'ArrowRight' ? 2 : event.key === 'ArrowLeft' ? -2 : 0,
              event.key === 'ArrowDown' ? 2 : event.key === 'ArrowUp' ? -2 : 0);
          }}>{palette[item.glyph - 1]}</button>)}
      </div>
      <div className="prank-tools">
        <div className="sticker-palette">
          {palette.map((glyph, i) => <button key={glyph} type="button" disabled={busy || layers.length >= slots.length}
            onClick={() => add(i + 1)}>{glyph}</button>)}
        </div>
        <div className="prank-controls">
          <ChannelAction icon="shrink" label={t('prankSmaller')} disabled={busy || !current || current.size <= 15} onClick={() => resize(-5)} />
          <ChannelAction icon="subscribe" label={t('prankLarger')} disabled={busy || !current || current.size >= 70} onClick={() => resize(5)} />
          <ChannelAction icon="rotate" label={t('prankRotate')} disabled={busy || !current}
            onClick={() => update(selected, { angle: current.angle === 180 ? -165 : current.angle + 15 })} />
          <ChannelAction icon="remove" danger label={t('prankRemove')} disabled={busy || !current} onClick={remove} />
          <small className="count">{layers.length} / {slots.length}</small>
        </div>
      </div>
    </div>
    <div className="prank-write">
      <input value={caption} disabled={busy} required placeholder={t('prankCaption')} aria-label={t('prankCaption')}
        onChange={e => setCaption([...e.target.value].slice(0, 80).join(''))} />
      <small className="count">{length}/80</small>
      <ChannelAction icon="send" label={t('prankSend')} type="submit" primary disabled={!valid} />
    </div>
    {!present && <p className="error" role="alert">{t('invalidMember')}</p>}
  </form>;
}

export function PrankOverlay({ prank, foreground, t, close, mute }: {
  prank: Prank; foreground: boolean; t: Translate; close(): void; mute(): void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [expand, setExpand] = useState<() => void>();
  useEffect(() => {
    const node = ref.current!;
    const root = document.documentElement;
    let disposed = false;
    let ownsFullscreen = false;

    function restore() {
      if (ownsFullscreen && document.fullscreenElement === root) {
        void document.exitFullscreen().catch(() => {});
      }
      ownsFullscreen = false;
    }

    function fullscreenChanged() {
      if (ownsFullscreen && document.fullscreenElement !== root) {
        ownsFullscreen = false;
        close();
      }
    }

    async function enterFullscreen() {
      setExpand(undefined);
      try {
        await root.requestFullscreen();
        ownsFullscreen = document.fullscreenElement === root;
      } catch {
        // A WebSocket message doesn't grant transient user activation.
        if (!disposed) setExpand(() => enterFullscreen);
      }
      if (disposed || !node.isConnected) {
        restore();
        return;
      }
      // Fullscreen promotes the root to the top layer, above an already-open dialog.
      if (ownsFullscreen && node.open) node.close();
      if (!node.open) node.showModal();
    }

    document.addEventListener('fullscreenchange', fullscreenChanged);
    const timer = window.setTimeout(close, 6000);
    if (foreground && document.visibilityState === 'visible' && document.hasFocus() &&
        document.fullscreenEnabled && !document.fullscreenElement) {
      void enterFullscreen();
    } else {
      node.showModal();
    }
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      document.removeEventListener('fullscreenchange', fullscreenChanged);
      node.close();
      restore();
    };
  }, [prank, foreground, close]);

  return <dialog className="prank-overlay" ref={ref} aria-labelledby="prank-from" aria-describedby="prank-caption"
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="prank-actions">
      {expand && <button type="button" className="square-action header-picker-trigger" title={t('partyFull')}
        aria-label={t('partyFull')} onClick={expand}><ActionIcon icon="expand" /></button>}
      <button type="button" className="dialog-close" title={t('close')} aria-label={t('close')} onClick={close}>
        <ActionIcon icon="close" />
      </button>
    </div>
    <div id="prank-from">{t('prankFrom', { name: prank.sender.name })} · {prank.sender.word}</div>
    <div className="sticker-board">
      {prank.stickers.map((item, i) => <span key={i} className="sticker" style={position(item)}>{palette[item.glyph - 1]}</span>)}
    </div>
    <p className="copyable" id="prank-caption" dir="auto">{prank.text}</p>
    <button type="button" className="prank-mute" onClick={mute}>{t('prankMute')}</button>
  </dialog>;
}
