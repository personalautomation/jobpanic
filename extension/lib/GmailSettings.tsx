import { useCallback, useEffect, useState } from 'react';
import type { GmailStatus } from '../../shared/gmail.ts';
import { tr } from '../../shared/i18n.ts';
import { messageOf } from '../../shared/problems.ts';
import { ErrorBanner } from './CopyForClaude.tsx';
import { CompanionOffline, gmailLogin, gmailLogout, gmailStatus } from './companion.ts';
import { useCompanionBack } from './companion-back.ts';
import { logProblem } from './problems.ts';
import { loadSettings } from './settings.ts';

const link = (href: string, text: string) => <a href={href} target="_blank" rel="noreferrer">{text}</a>;

/**
 * Gmail with an API key: the user's own Google login, kept by the companion (the browser never holds its tokens). Shown only with
 * the provider `api`; by the subscription Gmail goes through Claude's connector. Acts at once, not on "Save".
 */
export function GmailSettings() {
  const [status, setStatus] = useState<GmailStatus | null>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');

  const run = useCallback(async (call: () => Promise<GmailStatus | void>, failed: string) => {
    setBusy(true);
    setError('');
    try {
      const s = await call();
      if (s) setStatus(s);
      setOffline(false);
    } catch (e) {
      setOffline(e instanceof CompanionOffline);
      if (!(e instanceof CompanionOffline)) {
        void logProblem(failed, e);
        setError(messageOf(e));
      }
    } finally {
      setBusy(false);
    }
  }, []);
  const read = useCallback(() => run(async () => gmailStatus(await loadSettings()), 'gmail status not read'), [run]);
  useEffect(() => void read(), [read]);
  useCompanionBack(offline, read);
  // Back from Google's tab: connected or not.
  useEffect(() => {
    const seen = () => void (document.visibilityState === 'visible' && read());
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, [read]);
  const connect = (client: { clientId?: string; clientSecret?: string } = {}) =>
    run(async () => {
      const s = await loadSettings();
      const { url } = await gmailLogin(s, client);
      setClientSecret('');
      await browser.tabs.create({ url });
      return gmailStatus(s);
    }, 'gmail login not started');

  const setup = (
    <>
      <ol className="hint">
        <li>{link('https://console.cloud.google.com/projectcreate', tr('Создайте проект Google Cloud', 'Create a Google Cloud project'))}{tr(' (бесплатно, любое имя).', ' (free, any name).')}</li>
        <li>{link('https://console.cloud.google.com/apis/library/gmail.googleapis.com', tr('Включите в нём Gmail API', 'Enable the Gmail API in it'))}.</li>
        <li>
          {link('https://console.cloud.google.com/auth/overview', tr('Настройте Google Auth Platform', 'Set up the Google Auth Platform'))}
          {tr(': Audience «External», затем Audience → Publish app. Без публикации Google не пустит («Access blocked», 403), пока ваш адрес не добавлен там же в Test users, и доступ будет пропадать каждые 7 дней. Проверка Google (verification) для себя не нужна.', ': Audience “External”, then Audience → Publish app. Unpublished, Google refuses the login (“Access blocked”, 403) until your address is added there under Test users, and the access is lost every 7 days. For yourself Google’s verification is not needed.')}
        </li>
        <li>{link('https://console.cloud.google.com/auth/clients', tr('Создайте клиент', 'Create a client'))}{tr(' типа «Desktop app» и вставьте его Client ID и Client secret.', ' of the type “Desktop app” and paste its Client ID and Client secret.')}</li>
        <li>{tr('Google предупредит, что приложение не проверено: это ваше приложение, Advanced → Go to…, и отметьте доступ к Gmail.', 'Google will warn that the app is not verified: it is your own, Advanced → Go to…, and tick the access to Gmail.')}</li>
      </ol>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input placeholder="Client ID" aria-label="Client ID" value={clientId} onChange={(e) => setClientId(e.target.value.trim())} />
        <input type="password" autoComplete="off" placeholder="Client secret" aria-label="Client secret" value={clientSecret} onChange={(e) => setClientSecret(e.target.value.trim())} />
        <button type="button" className="primary" disabled={busy || !clientId || !clientSecret} onClick={() => void connect({ clientId, clientSecret })}>{tr('Подключить Gmail', 'Connect Gmail')}</button>
      </div>
    </>
  );

  let body;
  if (offline) body = <div className="hint">{tr('Вход в Gmail хранится у companion, а он недоступен.', 'The Gmail login is kept by the companion, which is unavailable.')}</div>;
  else if (!status) body = <div className="hint">{busy ? tr('Проверяю…', 'Checking…') : ''}</div>;
  else if (status.state === 'no-setup') body = setup;
  else
    body = (
      <>
        <div className="row" style={{ justifyContent: 'flex-start' }}>
          {status.state === 'ready' ? (
            <>
              <span>✅ {tr('Подключён', 'Connected')}: <b>{status.email}</b></span>
              <button type="button" disabled={busy} onClick={() => void run(async () => gmailLogout(await loadSettings()), 'gmail logout failed')}>{tr('Отключить', 'Disconnect')}</button>
            </>
          ) : (
            <button type="button" className="primary" disabled={busy} onClick={() => void connect()}>{tr('Подключить Gmail', 'Connect Gmail')}</button>
          )}
        </div>
        <details className="small">
          <summary>{tr('Другой клиент Google', 'Another Google client')}</summary>
          {setup}
        </details>
      </>
    );

  return (
    <section className="telegram">
      <h3>Gmail</h3>
      <div className="hint">
        {tr(
          'С ключом API почта идёт через Gmail API с вашим собственным входом в Google, без подписки Claude. Пока Gmail не подключён, проверка писем и отправка по почте не работают. Доступ хранится только у companion в WSL; каждое изменение в почте видно в «🔍 Аудит».',
          'With an API key the mail goes through the Gmail API with your own Google login, without the Claude subscription. Until Gmail is connected, the letters’ check and sending by e-mail do not work. The access is kept only by the companion in WSL; every change in the mailbox is in “🔍 Audit”.',
        )}
      </div>
      {body}
      {error && <ErrorBanner small message={error} />}
    </section>
  );
}
