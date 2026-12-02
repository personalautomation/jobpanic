import { useEffect, useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import type { TelegramContact, TelegramSent } from '../../shared/telegram.ts';
import { messageOf } from './action.ts';
import { type Application, telegramContacts, telegramSend } from './companion.ts';
import { logProblem } from './problems.ts';
import { loadSettings } from './settings.ts';

/**
 * "Send" in Telegram, once the changes of the resume are accepted: the resume with its caption, from the user's own
 * account, to the vacancy's Telegram contacts the user ticks (those for the application are ticked at first; a contact
 * already sent to cannot be ticked). One that went out marks the application as sent.
 */
export function TelegramSend({ sessionId, onChange }: { sessionId: string; onChange: (a: Application) => void }) {
  const [contacts, setContacts] = useState<TelegramContact[] | null>(null);
  const [sent, setSent] = useState<TelegramSent[]>([]);
  const [text, setText] = useState('');
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ to: string; error: string }[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const r = await telegramContacts(await loadSettings(), sessionId);
        if (!live) return;
        setContacts(r.contacts);
        setSent(r.sent);
        setText(r.caption);
        const done = new Set(r.sent.map((s) => s.to.toLowerCase()));
        setTicked(new Set(r.contacts.filter((c) => c.apply && !done.has(`@${c.username}`.toLowerCase())).map((c) => c.username)));
      } catch (e) {
        void logProblem('telegram contacts not read', e, { sessionId });
        if (live) setError(messageOf(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [sessionId]);

  if (error && !contacts) return <div className="muted small">Telegram: {error}</div>;
  if (!contacts?.length) return null;
  const isSent = (c: TelegramContact) => sent.some((s) => s.to.toLowerCase() === `@${c.username}`.toLowerCase());
  const send = async () => {
    setBusy(true);
    setError('');
    setFailed([]);
    try {
      const r = await telegramSend(await loadSettings(), sessionId, [...ticked]);
      setSent((s) => [...s, ...r.sent]);
      setFailed(r.failed);
      setTicked(new Set());
      onChange(r.application);
    } catch (e) {
      void logProblem('telegram application not sent', e, { sessionId });
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="telegram-send">
      <div className="row">
        <button className="primary" disabled={busy || !ticked.size} onClick={() => void send()} title={tr('Отправить резюме с этой подписью от вашего аккаунта Telegram отмеченным контактам', 'Send the resume with this caption from your Telegram account to the ticked contacts')}>
          {busy ? tr('Отправляю…', 'Sending…') : `✈ ${tr('Отправить в Telegram', 'Send in Telegram')}`}
        </button>
      </div>
      {contacts.map((c) => (
        <label key={c.username} className="small" title={c.quote}>
          <input
            type="checkbox"
            disabled={busy || isSent(c)}
            checked={isSent(c) || ticked.has(c.username)}
            onChange={(e) => setTicked((t) => {
              const n = new Set(t);
              if (e.target.checked) n.add(c.username);
              else n.delete(c.username);
              return n;
            })}
          />{' '}
          <a href={`https://t.me/${c.username}`} target="_blank" rel="noreferrer">@{c.username}</a>
          {isSent(c) ? ` ✓ ${tr('отправлено', 'sent')}` : !c.apply && <span className="muted"> · {tr('не для откликов', 'not for applications')}</span>}
        </label>
      ))}
      <pre className="caption small">{text}</pre>
      {failed.map((f) => <div key={f.to} className="no small">⚠ {f.to}: {f.error}</div>)}
      {error && <div className="no small">⚠ {error}</div>}
    </div>
  );
}
