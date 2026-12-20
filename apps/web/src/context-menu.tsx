import { ActionIcon, type IconName } from './action-icon';
import { useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react';

export type MenuAction = { label: string; icon?: IconName; hint?: string; run(): void; disabled?: boolean; danger?: boolean };
export type Menu = { x: number; y: number; anchor: HTMLElement; actions: MenuAction[] };
export type OpenMenu = (event: MouseEvent, actions: MenuAction[]) => void;

export function ContextMenu({ menu, close }: { menu: Menu; close(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const enabled = () => Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button:enabled') ?? []);

  useLayoutEffect(() => {
    const node = ref.current!;
    node.showPopover();
    const { width, height } = node.getBoundingClientRect();
    node.style.left = `${Math.max(4, Math.min(menu.x, window.innerWidth - width - 4))}px`;
    node.style.top = `${Math.max(4, Math.min(menu.y, window.innerHeight - height - 4))}px`;
    (enabled()[0] ?? node).focus({ preventScroll: true });

    function dismissOutside(event: Event) {
      if (event.target instanceof Node && node.contains(event.target)) return;
      close();
    }
    window.addEventListener('pointerdown', dismissOutside, true);
    window.addEventListener('scroll', dismissOutside, true);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    return () => {
      if (node.matches(':popover-open')) node.hidePopover();
      window.removeEventListener('pointerdown', dismissOutside, true);
      window.removeEventListener('scroll', dismissOutside, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
    };
  }, [menu, close]);

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      event.stopPropagation();
      close();
      menu.anchor.focus({ preventScroll: true });
      return;
    }
    const items = enabled();
    if (!items.length) return;
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items[(next + items.length) % items.length].focus({ preventScroll: true });
  }

  return <div ref={ref} className="context-menu" role="menu" tabIndex={-1} popover="manual" onKeyDown={keyDown}
    onContextMenu={event => event.preventDefault()}>
    {menu.actions.map(action => <button key={action.label} type="button" role="menuitem" tabIndex={-1}
      title={action.hint} disabled={action.disabled} className={action.icon === 'close' ? 'close-action' : action.danger ? 'danger-text' : undefined}
      onClick={() => { close(); action.run(); }}>
      {action.icon && <ActionIcon icon={action.icon} className={action.icon === 'transfer_owner' ? 'crown' : undefined} />}
      {action.label}
    </button>)}
  </div>;
}
