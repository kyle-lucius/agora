import { createRoot } from 'react-dom/client';
import './disable-native-context-menu';
import { agoraVersion, Brand, home } from './brand';
import { LanguageSelect, useLanguage } from './language';
import { ThemeSelect, useTheme } from './theme';
import { defaultHostPort } from './protocol';
import './style.css';

const downloads = [
  { name: 'Windows', file: `agora-host-${agoraVersion}-windows-amd64.exe`, detail: 'x86-64 · PE' },
  { name: 'Linux', file: `agora-host-${agoraVersion}-linux-amd64`, detail: 'x86-64 · ELF' },
] as const;

type Platform = (typeof downloads)[number]['name'];

function detectPlatform(browser: Navigator & { userAgentData?: { platform?: string; mobile?: boolean } }): Platform | undefined {
  const { userAgentData, userAgent } = browser;
  if (userAgentData?.mobile || /\b(?:Android|CrOS)\b/i.test(userAgent)) return;

  const platform = userAgentData?.platform?.trim() || browser.platform;
  if (/^(?:Windows|Win32|Win64)$/i.test(platform)) return 'Windows';
  if (/^Linux(?:\s|$)/i.test(platform)) return 'Linux';
}

const currentPlatform = detectPlatform(navigator);

function PlatformIcon({ platform }: { platform: Platform }) {
  return <span className="avatar platform-icon" aria-hidden="true">
    <svg viewBox="0 0 24 24" focusable="false">
      {platform === 'Windows' ? (
        <path fill="currentColor" d="M3 3h8v8H3zm10 0h8v8h-8zM3 13h8v8H3zm10 0h8v8h-8z" />
      ) : <>
        <path fill="#172d43" d="M12 2a4.3 4.3 0 0 1 4.3 4.3v2.5c1.1 1.2 2.7 3.5 3.1 6.4.2 1.2-.6 1.7-1.6 1.2v1.1c0 2.3-2.5 3.8-5.8 3.8s-5.8-1.5-5.8-3.8v-1.1c-1 .5-1.8 0-1.6-1.2.4-2.9 2-5.2 3.1-6.4V6.3A4.3 4.3 0 0 1 12 2Z" />
        <ellipse cx="12" cy="14.1" rx="4.1" ry="5.2" fill="#fff" />
        <g fill="#fff"><ellipse cx="10.4" cy="6.5" rx="1.1" ry="1.4" /><ellipse cx="13.6" cy="6.5" rx="1.1" ry="1.4" /></g>
        <path fill="#ffc34e" d="M9.6 8.6 12 7.7l2.4.9L12 10zM8.2 18.5c1.7 0 3.1 1 3.1 2.1 0 .9-1.4 1.4-3.1 1.4s-3.1-.5-3.1-1.4c0-1.1 1.4-2.1 3.1-2.1Zm7.6 0c1.7 0 3.1 1 3.1 2.1 0 .9-1.4 1.4-3.1 1.4s-3.1-.5-3.1-1.4c0-1.1 1.4-2.1 3.1-2.1Z" />
      </>}
    </svg>
  </span>;
}

function Downloads() {
  const { locale, setLocale, t } = useLanguage('downloadHost');
  const { theme, changeTheme } = useTheme();
  const platformLabel = (platform: Platform) => locale === 'ccXH' ? `"${platform.toLowerCase()}"` : platform;
  return <div className="entry host-entry">
    <header className="site-bar"><Brand /><div className="header-actions">
      <a href={home}>{t('joinChat')}</a>
      <LanguageSelect locale={locale} change={setLocale} />
      <ThemeSelect locale={locale} theme={theme} change={changeTheme} />
    </div></header>
    <main className="download-page">
      <div className="entry-heading">
        <span className="brand-mark large" aria-hidden="true"><i /></span>
        <h1>{t('downloadTitle')}</h1>
        <p>{t('downloadIntro')}</p>
      </div>
      <div className="download-grid">
        {downloads.map(item => <section className="download-option" key={item.name}>
          <PlatformIcon platform={item.name} />
          <h2>{platformLabel(item.name)}</h2><p>{item.detail}</p>
          <a className={currentPlatform && currentPlatform !== item.name ? 'primary download-muted' : 'primary'}
            download href={`${home}downloads/${item.file}`}>{t('downloadPlatform', { platform: platformLabel(item.name) })}</a>
        </section>)}
      </div>
      <section className="instructions">
        <h2>{t('startHost')}</h2>
        <p>{t('startInstructions', { port: defaultHostPort })}</p>
        <div className="download-grid launch-grid">
          <div className="launch-platform">
            <h3>{platformLabel('Windows')}</h3>
            <p>{t('windowsLaunch')}</p>
            <pre><code>{'.\\' + downloads[0].file}</code></pre>
          </div>
          <div className="launch-platform">
            <h3>{platformLabel('Linux')}</h3>
            <p>{t('linuxLaunch')}</p>
            <pre><code>{`chmod +x ${downloads[1].file}\n./${downloads[1].file}`}</code></pre>
          </div>
        </div>
        <div className="launch-notes">
          <p>{t('customListen', { option: '--listen 0.0.0.0:9000' })}</p>
          <p>{t('inviteInstructions')}</p>
          <p>{t('keepHostOpen')}</p>
        </div>
      </section>
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<Downloads />);
