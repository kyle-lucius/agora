import { useId, useLayoutEffect, useRef, useState } from 'react';
import { translate, type Locale } from './locales';

const modes = ['light', 'dark'] as const;
const accents = ['blue', 'teal', 'violet', 'rose', 'amber'] as const;
export type Theme = { mode: (typeof modes)[number]; accent: (typeof accents)[number] };
const defaults: Theme = { mode: 'dark', accent: 'blue' };
const storageKey = 'agora-theme';

function readTheme(): Theme {
  try {
    const saved: Partial<Theme> | null = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    return {
      mode: modes.find(mode => mode === saved?.mode) ?? defaults.mode,
      accent: accents.find(accent => accent === saved?.accent) ?? defaults.accent,
    };
  } catch {
    return defaults;
  }
}

export function useTheme() {
  const [theme, setTheme] = useState(readTheme);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme.mode;
    root.dataset.accent = theme.accent;
  }, [theme]);

  useLayoutEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === storageKey || event.key === null) setTheme(readTheme());
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  return {
    theme,
    changeTheme(next: Theme) {
      setTheme(next);
      try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Storage may be disabled. */ }
    },
  };
}

export function ThemeSelect({ locale, theme, change }: { locale: Locale; theme: Theme; change(theme: Theme): void }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const label = translate(locale, 'theme');

  return <div className="header-picker"
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}
    onKeyDown={event => {
      if (open && event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
    }}>
    <button ref={trigger} type="button" className="square-action header-picker-trigger"
      aria-label={label} title={label} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m14.7 6.7 2.6 2.6M9.2 12.8 18 4a1.4 1.4 0 0 1 2 2l-8.8 8.8" />
        <path d="M10.2 13.8a3.5 3.5 0 0 0-5 0c-1.3 1.4-.6 3.7-2.7 5.7 2.1.5 5.8.6 7.7-1.3a3.1 3.1 0 0 0 0-4.4Z" />
      </svg>
    </button>
    <div id={panelId} className="header-picker-panel theme-options" role="group" aria-label={label} hidden={!open}>
      <div className="theme-mode">
        <button type="button" className="theme-switch" role="switch" aria-checked={theme.mode === 'dark'}
          aria-label={translate(locale, 'themeDark')}
          title={translate(locale, theme.mode === 'dark' ? 'themeLight' : 'themeDark')}
          onClick={() => change({ ...theme, mode: theme.mode === 'dark' ? 'light' : 'dark' })}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42m0-14.14-1.42 1.42m-11.3 11.3-1.42 1.42" />
          </svg>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" aria-hidden="true">
            <path d="M20.6 15.9A8.9 8.9 0 0 1 8.1 3.4 9 9 0 1 0 20.6 15.9Z" />
          </svg>
        </button>
      </div>
      <div className="theme-colors" role="group" aria-label={translate(locale, 'themeColor')}>
        {accents.map(accent => {
          const name = translate(locale, `themeColor_${accent}`);
          return <button key={accent} type="button" data-accent={accent}
            aria-pressed={theme.accent === accent} onClick={() => change({ ...theme, accent })}>
            <span className="theme-swatch" aria-hidden="true" />{name}
          </button>;
        })}
      </div>
    </div>
  </div>;
}
