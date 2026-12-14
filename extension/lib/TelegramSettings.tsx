import { useCallback, useEffect, useState } from 'react';
import { ErrorBanner } from './CopyForClaude.tsx';
import { tr } from '../../shared/i18n.ts';
import type { TelegramLogin, TelegramStatus } from '../../shared/telegram.ts';
import { messageOf } from '../../shared/problems.ts';
import { CompanionOffline, telegramLogin, telegramLogout, telegramStatus } from './companion.ts';
import { useCompanionBack } from './companion-back.ts';
import { logProblem } from './problems.ts';
import { loadSettings } from './settings.ts';

/**
 * The Telegram part of the settings: the login to the user's own account, kept by the companion (the browser never
 * holds the session, the code or the password). Acts at once, not on "Save".
 */
export function TelegramSettings() {
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [apiId, setApiId] = useState('');
  const [apiHash, setApiHash] = useState('');
  const [value, setValue] = useState('');

  const run = useCallback(async (call: () => Promise<TelegramStatus>, failed: string) => {
    setBusy(true);
    setError('');
    try {
      setStatus(await call());
      setOffline(false);
      setValue('');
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
  const read = useCallback(() => run(async () => telegramStatus(await loadSettings()), 'telegram status not read'), [run]);
  useEffect(() => void read(), [read]);
  useCompanionBack(offline, read);
  const login = (l: TelegramLogin) => run(async () => telegramLogin(await loadSettings(), l), 'telegram login failed');

  const setup = (
    <>
      <div className="hint">
        {tr('Создайте приложение на ', 'Create an app at ')}
        <a href="https://my.telegram.org/apps" target="_blank" rel="noreferrer">my.telegram.org/apps</a>
        {tr(
          ' (любое название, платформа Desktop) и вставьте его api_id и api_hash. Они хранятся только у companion в WSL.',
          ' (any name, platform Desktop) and paste its api_id and api_hash. They are kept only by the companion in WSL.',
        )}
      </div>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input inputMode="numeric" placeholder="api_id" value={apiId} onChange={(e) => setApiId(e.target.value.trim())} />
        <input type="password" autoComplete="off" placeholder="api_hash" value={apiHash} onChange={(e) => setApiHash(e.target.value.trim())} />
        <button type="button" disabled={busy || !apiId || !apiHash} onClick={() => void login({ step: 'setup', apiId: Number(apiId), apiHash })}>{tr('Сохранить', 'Save')}</button>
      </div>
    </>
  );
  const ask = (label: string, step: 'phone' | 'code' | 'password', hint = '') => (
    <>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input
          type={step === 'password' ? 'password' : 'text'}
          autoComplete="off"
          inputMode={step === 'password' ? undefined : 'tel'}
          placeholder={label}
          aria-label={label}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button
          type="button"
          className="primary"
          disabled={busy || !value}
          onClick={() => void login(step === 'phone' ? { step, phone: value } : step === 'code' ? { step, code: value } : { step, password: value })}
        >
          {step === 'phone' ? tr('Получить код', 'Get the code') : tr('Войти', 'Sign in')}
        </button>
      </div>
      {hint && <div className="hint">{hint}</div>}
    </>
  );

  let body;
  if (offline) body = <div className="hint">{tr('Вход в Telegram хранится у companion, а он недоступен.', 'The Telegram login is kept by the companion, which is unavailable.')}</div>;
  else if (!status) body = <div className="hint">{busy ? tr('Проверяю…', 'Checking…') : ''}</div>;
  else
    switch (status.state) {
      case 'no-bridge':
        body = <div className="hint">{tr(`Мост к Telegram не собран. В WSL: ~/jobpanic/companion/tg-bridge/build.sh (ждём ${status.bridge}).`, `The Telegram bridge is not built. In WSL: ~/jobpanic/companion/tg-bridge/build.sh (expected at ${status.bridge}).`)}</div>;
        break;
      case 'no-setup':
        body = setup;
        break;
      case 'phone':
        body = ask(tr('Номер телефона, +351…', 'Phone number, +351…'), 'phone');
        break;
      case 'code':
        body = ask(tr('Код из Telegram', 'The code from Telegram'), 'code', tr('Код пришёл в Telegram на другом вашем устройстве (или по SMS).', 'The code came to Telegram on another device of yours (or by SMS).'));
        break;
      case 'password':
        body = ask(tr('Облачный пароль', 'Cloud password'), 'password', status.hint ? `${tr('Подсказка', 'Hint')}: ${status.hint}` : '');
        break;
      case 'ready':
        body = (
          <div className="row" style={{ justifyContent: 'flex-start' }}>
            <span>✅ {tr('Вход выполнен', 'Signed in')}: <b>{status.name}</b>{status.username && ` (@${status.username})`}</span>
            <button type="button" disabled={busy} onClick={() => void run(async () => telegramLogout(await loadSettings()), 'telegram logout failed')}>{tr('Выйти', 'Sign out')}</button>
          </div>
        );
        break;
      default:
        body = <div className="hint">{tr('Telegram в неожиданном состоянии', 'Telegram is in an unexpected state')}: {status.what}</div>;
    }

  return (
    <section className="telegram">
      <h3>Telegram</h3>
      <div className="hint">
        {tr(
          'Вход в ваш собственный аккаунт: сообщения уходят от вас, не от бота. JobPanic только читает чаты и отправляет одно — отклик с резюме контакту вакансии, по вашей кнопке. Каждая отправка видна в «🔍 Аудит». Сессия называется JobPanic в Настройки → Устройства Telegram.',
          'A login to your own account: messages come from you, not from a bot. JobPanic only reads chats and sends one thing, the application with the resume to the vacancy’s contact, on your click. Every sending is in “🔍 Audit”. The session is called JobPanic in Telegram’s Settings → Devices.',
        )}
      </div>
      {body}
      {status && status.state !== 'no-setup' && status.state !== 'no-bridge' && (
        <details className="small">
          <summary>{tr('Другие api_id и api_hash', 'Other api_id and api_hash')}</summary>
          {setup}
        </details>
      )}
      {error && <ErrorBanner small message={error} />}
    </section>
  );
}
