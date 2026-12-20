import { useEffect, useId, useRef, useState } from 'react';
import { languages, translate, type Locale, type MessageKey } from './locales';

const storageKey = 'agora-language';

function savedLocale(): Locale {
  try {
    return languages.find(({ id }) => id === localStorage.getItem(storageKey))?.id ?? 'zh-CN';
  } catch {
    return 'zh-CN';
  }
}

export function useLanguage(page: 'joinChat' | 'downloadHost', unread = 0, toolbox = false) {
  const [locale, setLocale] = useState(savedLocale);
  useEffect(() => {
    document.documentElement.lang = locale;
    try { localStorage.setItem(storageKey, locale); } catch { /* Storage may be disabled. */ }
  }, [locale]);
  useEffect(() => {
    const pageTitle = translate(locale, page);
    document.title = (unread ? `(${unread}) ` : '') + (toolbox ? `Agora · ${translate(locale, 'toolbox')}` : 'Agora' + (pageTitle && ' · ' + pageTitle));
  }, [locale, page, unread, toolbox]);
  return {
    locale, setLocale,
    t: (key: MessageKey, values?: Record<string, string | number>) => translate(locale, key, values),
  };
}

export function LanguageSelect({ locale, change }: { locale: Locale; change(locale: Locale): void }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const label = translate(locale, 'language');

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return <div className="header-picker"
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}
    onKeyDown={event => {
      if (open && event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    }}>
    <button ref={trigger} type="button" className="square-action header-picker-trigger language-trigger"
      aria-label={label || 'Language'} title={label || undefined} aria-expanded={open} aria-controls={menuId} onClick={() => setOpen(!open)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <ellipse cx="12" cy="12" rx="4" ry="9" />
        <path d="M3 12h18" />
      </svg>
    </button>
    <div id={menuId} className="header-picker-panel language-options" role="group" aria-label={label || 'Language'} hidden={!open}>
      {languages.map(({ id, flag, label }) => <button key={id} type="button" lang={id} aria-pressed={locale === id}
        onClick={() => { change(id); close(); }}>
        {flag && <span aria-hidden="true">{flag}</span>}{label}
      </button>)}
    </div>
  </div>;
}
