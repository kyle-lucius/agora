import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState,
  type Dispatch, type FormEvent, type ReactNode, type MouseEvent, type Ref } from 'react';
import { ActionIcon } from '../action-icon';
import { PersonalAvatar } from '../avatar';
import { createPortal } from 'react-dom';
import { channelTitle, Modal } from '../channels';
import { ContextMenu, type Menu } from '../context-menu';
import type { MessageKey } from '../locales';
import type { State } from '../protocol';
import { ToolView } from './tools';
import { tools, tabLimit, type TabAction, type Tabs, type Toast, type ToolTab } from './model';
import './toolbox.css';

type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;
export type ToolboxHandle = {
  visible: boolean;
  openPicker(): void;
  unavailable(): void;
  notify(item: Toast): void;
};
type Panel = { kind: 'new' } | { kind: 'rename' | 'only'; tab: ToolTab };

export function Toolbox({ ref, t, tabs, dispatch, visible, session, list, busy, headerActions, enter, leave }: {
  ref: Ref<ToolboxHandle>; t: Translate; tabs: Tabs; dispatch: Dispatch<TabAction>;
  visible: boolean; session: State; list: HTMLDivElement | null; busy: boolean; headerActions: ReactNode;
  enter(): void; leave(channel?: string): void;
}) {
  const [panel, setPanel] = useState<Panel>();
  const [finished, setFinished] = useState<string[]>([]);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [drag, setDrag] = useState<string>();
  const [over, setOver] = useState<string>();
  const [feedback, setFeedback] = useState<MessageKey>();
  const [toasts, setToasts] = useState<Toast[]>([]);

  const closeMenu = useCallback(() => setMenu(null), []);
  const active = tabs.items.find(item => item.id === tabs.active);

  useImperativeHandle(ref, () => ({
    visible,
    openPicker() {
      if (tabs.items.length < tabLimit) setPanel({ kind: 'new' });
    },
    unavailable() { setFeedback('toolboxGone'); },
    notify(item) {
      if (visible) setToasts(old => [...old, item].slice(-3));
    },
  }));

  const done = tabs.items.find(tab => finished.includes(tab.id) && !(visible && tab.id === tabs.active));
  const complete = useCallback((id: string) => {
    setFinished(old => old.includes(id) ? old : [...old, id]);
  }, []);
  useLayoutEffect(() => {
    if (!visible) {
      setMenu(null);
      setToasts([]);
      setFeedback(undefined);
    }
  }, [visible]);

  useEffect(() => {
    setFinished(old => {
      const keep = old.filter(id => tabs.items.some(tab => tab.id === id) && !(visible && id === tabs.active));
      return keep.length === old.length ? old : keep;
    });
  }, [tabs, visible, panel, menu]);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(undefined), 2400);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  function closeTab(id: string) {
    if (visible && tabs.items.length === 1) leave();
    dispatch({ type: 'close', id });
  }

  function options(event: MouseEvent<HTMLElement>, tab: ToolTab) {
    event.preventDefault();
    const anchor = event.currentTarget;
    const rect = anchor.getBoundingClientRect();
    const atButton = event.type === 'click' || (!event.clientX && !event.clientY);
    setMenu({ anchor, x: (list?.getBoundingClientRect().right ?? rect.right) + 8, y: atButton ? rect.top : event.clientY, actions: [
      { label: t('toolboxRename'), icon: 'rename', run: () => setPanel({ kind: 'rename', tab }) },
      { label: t('toolboxOnly'), icon: 'remove', danger: true, disabled: tabs.items.length === 1,
        run: () => setPanel({ kind: 'only', tab }) },
      { label: t('close'), icon: 'close', run: () => closeTab(tab.id) },
    ] });
  }

  return <>
    {done && <div className="tool-complete" role="status">
      <button disabled={busy} onClick={() => {
        dispatch({ type: 'select', id: done.id });
        if (!visible) enter();
      }}><ActionIcon icon="countdown" />{done.title || t(done.tool)} · {t('toolDone')}</button>
      <button className="dialog-close" aria-label={t('close')}
        onClick={() => setFinished(old => old.filter(id => id !== done.id))}><ActionIcon icon="close" /></button>
    </div>}
    {list && createPortal(<div className="toolbox-list">
      {tabs.items.length === 0 && <p className="sidebar-empty muted">{t('emptyToolbox')}</p>}
      {tabs.items.map(tab => <div className="toolbox-row" key={tab.id} data-over={over === tab.id}
        onContextMenu={event => options(event, tab)}
        draggable onDragStart={event => {
          event.dataTransfer.setData('text/plain', tab.id);
          event.dataTransfer.effectAllowed = 'move';
          setDrag(tab.id);
        }}
        onDragOver={event => {
          if (!drag) return;
          event.preventDefault();
          setOver(tab.id);
        }}
        onDrop={event => {
          event.preventDefault();
          if (drag) dispatch({ type: 'move', id: drag, to: tab.id });
          setOver(undefined);
          setDrag(undefined);
        }}
        onDragEnd={() => { setOver(undefined); setDrag(undefined); }}>
        <button className={`channel toolbox-entry${visible && tab.id === active?.id ? ' selected' : ''}`}
          aria-current={visible && active?.id === tab.id || undefined} disabled={busy}
          onClick={() => {
            dispatch({ type: 'select', id: tab.id });
            if (!visible) enter();
          }}>
          <span className="avatar"><ActionIcon icon={tab.tool} /></span>
          <span className="channel-label"><strong dir="auto">{tab.title || t(tab.tool)}</strong></span>
        </button>
        <button className="toolbox-more square-action header-picker-trigger" aria-label={t('toolboxMenu')}
          title={t('toolboxMenu')} disabled={busy} onClick={event => options(event, tab)}>
          <ActionIcon icon="more" />
        </button>
      </div>)}
      {tabs.items.length >= tabLimit && <p className="sidebar-empty muted" role="status">{t('toolboxLimit')}</p>}
    </div>, list)}
    <main className="toolbox-stage party-stage" hidden={!visible}>
      {tabs.items.map(tab => <section key={tab.id} hidden={tab.id !== active?.id}>
        <header className="chat-header">
          <button className="party-back square-action header-picker-trigger" title={t('chats')} aria-label={t('chats')} disabled={busy} onClick={() => leave()}><ActionIcon icon="back" /></button>
          <span className="avatar"><ActionIcon icon={tab.tool} /></span>
          <div className="channel-label"><strong dir="auto">{tab.title || t(tab.tool)}</strong>
            <small>{t('toolbox')}</small>
          </div>
          <div className="header-actions">{headerActions}</div>
        </header>
        <div className="toolbox-body">
          <ToolView tab={tab} active={visible && tab.id === active?.id && !panel && !menu}
            t={t} complete={complete} />
        </div>
      </section>)}
      {feedback && <div className="toolbox-feedback" role="status">{t(feedback)}</div>}
      {visible && <section className="toolbox-toasts" aria-live="polite">
        {toasts.map(item => <NotificationCard key={item.id} item={item} t={t} session={session}
          dismiss={() => setToasts(old => old.filter(entry => entry.id !== item.id))}
          visit={leave} />)}
      </section>}
    </main>
    {menu && <ContextMenu menu={menu} close={closeMenu} />}
    {panel && <TabDialog panel={panel} t={t} count={tabs.items.length}
      close={() => setPanel(undefined)} submit={action => {
        dispatch(action);
        setPanel(undefined);
        if (!visible) enter();
      }} />}
  </>;
}

function TabDialog({ panel, t, count, close, submit }: {
  panel: Panel; t: Translate; count: number; close(): void; submit(action: TabAction): void;
}) {
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (panel.kind === 'rename') {
      const data = new FormData(event.currentTarget);
      submit({ type: 'rename', title: String(data.get('title') ?? '').trim(), id: panel.tab.id });
    }
  }
  if (panel.kind === 'new') return <Modal className="toolbox-picker" title={t('toolbox')}
    close={close} closeLabel={t('close')}>
    <div className="toolbox-options">
      {tools.map(tool => <button key={tool} onClick={() => submit({
        type: 'open', tab: { id: crypto.randomUUID(), tool },
      })}><ActionIcon icon={tool} /><strong>{t(tool)}</strong><ActionIcon icon="chevron" /></button>)}
    </div>
  </Modal>;
  return <Modal close={close} closeLabel={t('close')}
    title={t(panel.kind === 'only' ? 'toolboxOnly' : 'toolboxRename')}>
    {panel.kind === 'only' ? <div className="dialog-stack">
      <p>{t('toolboxConfirmOnly', { count: count - 1 })}</p>
      <button className="primary danger" onClick={() => submit({ type: 'only', id: panel.tab.id })}>{t('confirmAction')}</button>
    </div> : <form onSubmit={save} autoComplete="off">
      <label>{t('toolboxName')}<input name="title" maxLength={60} autoFocus
        placeholder={t(panel.tab.tool)} defaultValue={panel.tab.title} /></label>
      <button className="primary">{t('confirmAction')}</button>
    </form>}
  </Modal>;
}

function NotificationCard({ item, t, session, dismiss, visit }: {
  item: Toast; t: Translate; session: State; dismiss(): void; visit(id: string): void;
}) {
  const [paused, setPaused] = useState(false);
  const remaining = useRef(4000);
  const remove = useRef(dismiss);
  remove.current = dismiss;
  useEffect(() => {
    if (paused) return;
    const start = performance.now();
    const timer = window.setTimeout(() => remove.current(), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current -= performance.now() - start;
    };
  }, [paused]);
  const channel = session.channels.find(value => value.id === item.channel);
  const label = item.kind === 'direct' ? t('privateChat') : item.kind === 'prank' ? t('prank') :
    channel ? channelTitle(channel, t) : t('toolboxGone');
  const detail = item.kind === 'prank' ? t('toolboxPrank') : item.kind === 'pat' ? t('toolboxPoke') : item.excerpt;
  return <article className="toolbox-toast" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
    <button className="toolbox-notice" onClick={() => { if (item.channel) visit(item.channel); dismiss(); }}>
      <PersonalAvatar member={item.sender} />
      <span><span className="toolbox-from"><strong dir="auto">{item.sender.name}</strong><small>{label}</small></span>
        <span className="toolbox-excerpt">{item.kind === 'mention' && <b>{t('toolboxMention')} · </b>}{detail}</span>
      </span>
    </button>
    <button className="toolbox-dismiss" aria-label={t('close')} onMouseDown={event => event.preventDefault()} onClick={dismiss}><ActionIcon icon="close" /></button>
  </article>;
}
