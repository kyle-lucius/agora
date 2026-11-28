import { createRoot } from 'react-dom/client';
import { Brand, home } from './brand';
import { LanguageSelect, useLanguage } from './language';
import './style.css';

const downloads = [
  { name: 'Windows', file: 'agora-host-windows-amd64.exe', detail: 'x86-64 · .exe', mark: 'W' },
  { name: 'Linux', file: 'agora-host-linux-amd64', detail: 'x86-64 · ELF', mark: 'L' },
];

function Downloads() {
  const { locale, setLocale, t } = useLanguage('downloadHost');
  return <div className="entry">
    <header className="site-bar"><Brand /><div className="header-actions">
      <a href={home}>{t('joinChat')}</a>
      <LanguageSelect locale={locale} change={setLocale} />
    </div></header>
    <main className="download-page">
      <div className="entry-heading">
        <span className="brand-mark large" aria-hidden="true"><i /></span>
        <h1>{t('downloadTitle')}</h1>
        <p>{t('downloadIntro')}</p>
      </div>
      <div className="download-grid">
        {downloads.map(item => <section className="download-option" key={item.name}>
          <span className="avatar" aria-hidden="true">{item.mark}</span>
          <h2>{item.name}</h2><p>{item.detail}</p>
          <a className="primary" download href={`${home}downloads/${item.file}`}>{t('downloadPlatform', { platform: item.name })}</a>
        </section>)}
      </div>
      <section className="instructions">
        <h2>{t('startHost')}</h2>
        <p>{t('startInstructions')}</p>
        <h3>Windows PowerShell</h3>
        <pre><code>{'.\\agora-host-windows-amd64.exe'}</code></pre>
        <h3>Linux</h3>
        <pre><code>{'chmod +x agora-host-linux-amd64\n./agora-host-linux-amd64'}</code></pre>
        <p>{t('customListen', { option: '--listen 0.0.0.0:8081' })}</p>
        <p>{t('inviteInstructions')}</p>
      </section>
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<Downloads />);
