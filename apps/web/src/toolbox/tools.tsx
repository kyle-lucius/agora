import { useEffect, useReducer, useState } from 'react';
import { calculate, clockText, initial } from './calculation';
import type { MessageKey } from '../locales';
import type { ToolTab } from './model';

type Props = {
  tab: ToolTab;
  active: boolean;
  t(key: MessageKey): string;
  complete(id: string): void;
};

export function ToolView(props: Props) {
  return props.tab.tool === 'calculator' ? <Calculator {...props} /> : <Clock {...props} />;
}

const keypad = ['AC', '±', '%', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '⌫', '0', '.', '='];
const aliases: Record<string, string> = { Enter: '=', Backspace: '⌫', Delete: 'AC', Escape: 'AC', '-': '−', '*': '×', '/': '÷' };

function Calculator({ t, active }: Props) {
  const [state, press] = useReducer(calculate, initial);
  useEffect(() => {
    if (!active) return;
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target instanceof Element && event.target.closest('input, textarea, dialog, [role=menu]')) return;
      if (event.key === 'Enter' && event.target instanceof HTMLButtonElement && event.target.matches(':focus-visible')) return;
      const key = aliases[event.key] ?? event.key;
      if (!keypad.includes(key)) return;
      event.preventDefault();
      press(key);
    }
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [active]);
  return <div className="tool-calculator">
    <div className="tool-display">
      <small>{state.operator && state.left !== undefined && Number(state.left.toPrecision(14)) + ' ' + state.operator}</small>
      <output data-long={state.value.length > 11}>{state.value === 'Error' ? t('toolError') : state.value}</output>
    </div>
    <div className="tool-keypad">
      {keypad.map(key => <button key={key} className={key === '=' ? 'primary' : 'quiet'}
        aria-label={key === '⌫' ? t('toolDelete') : key} onClick={() => press(key)}>{key}</button>)}
    </div>
  </div>;
}

// Only the visible clock needs repainting. Elapsed time never depends on tick frequency.
function Clock({ tab, active, complete, t }: Props) {
  const countdown = tab.tool === 'countdown';
  const [parts, setParts] = useState(['00', '05', '00']);
  const duration = (Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2])) * 1000;
  const [started, setStarted] = useState<number>();
  const [saved, setSaved] = useState(0);
  const [, repaint] = useReducer(n => n + 1, 0);
  const running = started !== undefined;
  const elapsed = saved + (running ? performance.now() - started : 0);
  const finished = countdown && duration > 0 && saved >= duration;
  const editing = countdown && !running && !saved;
  const remaining = Math.max(0, duration - elapsed);
  useEffect(() => {
    if (!active || !running) return;
    const id = window.setInterval(repaint, countdown ? 100 : 32);
    return () => window.clearInterval(id);
  }, [active, running, countdown]);
  useEffect(() => {
    if (!countdown || started === undefined) return;
    const id = window.setTimeout(() => {
      setSaved(duration);
      setStarted(undefined);
      if (!active) complete(tab.id);
    }, Math.max(0, duration - saved - (performance.now() - started)));
    return () => window.clearTimeout(id);
  }, [countdown, started, duration, saved, tab.id, complete, active]);

  function toggle() {
    if (running) {
      setSaved(saved + performance.now() - started);
      setStarted(undefined);
    } else {
      if (finished) setSaved(0);
      setStarted(performance.now());
    }
  }

  return <div className="tool-clock">
    <div className="tool-clock-face">
      {editing ? <div className="tool-fields">
        {(['toolHours', 'toolMinutes', 'toolSeconds'] as const).map((label, i) =>
          <label key={label}><input aria-label={t(label)} value={parts[i]} inputMode="numeric" maxLength={2}
            onFocus={event => event.target.select()}
            onChange={event => {
              const value = event.target.value;
              if (/^\d{0,2}$/.test(value) && (i === 0 || Number(value) < 60))
                setParts(old => old.map((part, index) => index === i ? value : part));
            }}
            onBlur={() => setParts(old => old.map(part => part.padStart(2, '0')))} />
            <span>{t(label)}</span></label>)}
      </div> : <div className="tool-time" role="timer">
        {clockText(countdown ? Math.ceil(remaining / 1000) * 1000 : elapsed)}
        {!countdown && <small>.{String(Math.floor(elapsed / 10) % 100).padStart(2, '0')}</small>}
      </div>}
    </div>
    {countdown && !editing && <progress max={duration} value={remaining} />}
    {finished && <strong role="status">{t('toolDone')}</strong>}
    <div className="tool-controls">
      <button className="quiet" onClick={() => { setStarted(undefined); setSaved(0); }}
        disabled={!running && !saved}>{t('toolReset')}</button>
      <button className="primary" onClick={toggle} disabled={countdown && duration === 0}>
        {t(running ? 'toolPause' : saved && !finished ? 'toolResume' : 'toolStart')}
      </button>
    </div>
  </div>;
}
