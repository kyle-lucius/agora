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
        <path fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"
          d="M12 2.5a4.2 4.2 0 0 1 4.2 4.2v2c1.5 1.6 2.7 4.1 2.8 6.6l-1.4.5v2c0 1.3-.6 2.2-1.8 2.8H8.2c-1.2-.6-1.8-1.5-1.8-2.8v-2L5 15.3c.1-2.5 1.3-5 2.8-6.6v-2A4.2 4.2 0 0 1 12 2.5ZM8 19l-2 2m10-2 2 2m-7.5-14h.01m3 0h.01m-3 2.5 1.5.8 1.5-.8" />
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
      <section className="download-intro">
        <div className="entry-heading">
          <h1>{t('downloadTitle')}</h1>
          <p>{t('downloadIntro')}</p>
        </div>
        <div className="download-options">
          {downloads.map(item => <section className="download-option" key={item.name}>
            <PlatformIcon platform={item.name} />
            <div className="download-release"><h2>{platformLabel(item.name)}</h2><p>{item.detail}</p></div>
            <a className={currentPlatform && currentPlatform !== item.name ? 'primary download-muted' : 'primary'}
              download href={`${home}downloads/${item.file}`}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" />
              </svg>
              {t('downloadPlatform', { platform: platformLabel(item.name) })}
            </a>
          </section>)}
        </div>
      </section>
      <section className="instructions">
        <h2>{t('startHost')}</h2>
        <p>{t('startInstructions', { port: defaultHostPort })}</p>
        <div className="launch-list">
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
