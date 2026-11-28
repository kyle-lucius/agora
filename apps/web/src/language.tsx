import { useEffect, useState } from 'react';
import { languages, translate, type Locale, type MessageKey } from './locales';

const storageKey = 'agora-language';

function savedLocale(): Locale {
  try {
    return languages.find(({ id }) => id === localStorage.getItem(storageKey))?.id ?? 'zh-CN';
  } catch {
    return 'zh-CN';
  }
}

export function useLanguage(page: 'joinChat' | 'downloadHost') {
  const [locale, setLocale] = useState(savedLocale);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = 'Agora · ' + translate(locale, page);
    try { localStorage.setItem(storageKey, locale); } catch { /* Storage may be disabled. */ }
  }, [locale, page]);
  return {
    locale, setLocale,
    t: (key: MessageKey, values?: Record<string, string | number>) => translate(locale, key, values),
  };
}

export function LanguageSelect({ locale, change }: { locale: Locale; change(locale: Locale): void }) {
  return <select className="language-select" aria-label={translate(locale, 'language')} value={locale}
    onChange={event => {
      const selected = languages.find(({ id }) => id === event.currentTarget.value);
      if (selected) change(selected.id);
    }}>
    {languages.map(({ id, flag, label }) => <option key={id} value={id} lang={id}>{flag} {label}</option>)}
  </select>;
}
