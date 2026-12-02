import { useEffect, useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import type { TelegramContact, TelegramSent } from '../../shared/telegram.ts';
import { messageOf } from './action.ts';
import { type Application, telegramContacts, telegramSend } from './companion.ts';
import { storeApplication } from './engine-client.ts';
import { logProblem } from './problems.ts';
import { loadSettings } from './settings.ts';

/**
 * "Send" in Telegram, once the changes of the resume are accepted: the resume with its caption, from the user's own
 * account, to the vacancy's Telegram contacts the user ticks (private accounts for the application are ticked at first;
 * a channel, or a contact already sent to, cannot be ticked). One that went out marks the application as sent; one
 * Telegram did not confirm is shown so, for the user to check the chat.
 */
export function TelegramSend({ sessionId, onChange }: { sessionId: string; onChange: (a: Application) => void }) {
  const [contacts, setContacts] = useState<TelegramContact[] | null>(null);
  const [telegramError, setTelegramError] = useState('');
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
        setTelegramError(r.telegramError);
        setSent(r.sent);
        setText(r.caption);
        const done = new Set(r.sent.map((s) => s.to.toLowerCase()));
        setTicked(new Set(r.contacts.filter((c) => c.apply && c.chat === 'private' && !done.has(`@${c.username}`.toLowerCase())).map((c) => c.username)));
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
  // A confirmed sending wins over an unconfirmed one before it.
  const sentTo = (c: TelegramContact) => {
    const mine = sent.filter((s) => s.to.toLowerCase() === `@${c.username}`.toLowerCase());
    return mine.find((s) => !s.unconfirmed) ?? mine[0];
  };
  const kind = (c: TelegramContact) =>
    c.chat === 'group' ? tr('группа', 'group')
    : c.chat === 'channel' ? tr('канал, не для откликов', 'channel, not for applications')
    : c.chat === 'missing' ? tr('такого имени в Telegram нет', 'no such name in Telegram')
    : c.chat === 'unknown' && !telegramError ? tr('не удалось проверить', 'could not be checked')
    : '';
  const send = async () => {
    setBusy(true);
    setError('');
    setFailed([]);
    try {
      const r = await telegramSend(await loadSettings(), sessionId, [...ticked]);
      setSent((s) => [...s, ...r.sent]);
      setFailed(r.failed);
      setTicked(new Set());
      void storeApplication(r.application);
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
      {telegramError && <div className="muted small">Telegram: {telegramError} {tr('Пока не видно, кто из контактов человек, группа или канал.', 'Until then it does not show which contacts are people, groups or channels.')}</div>}
      {contacts.map((c) => {
        const done = sentTo(c);
        return (
        <label key={c.username} className="small" title={c.quote}>
          <input
            type="checkbox"
            disabled={busy || (!!done && !done.unconfirmed) || c.chat === 'channel'}
            checked={(!!done && !done.unconfirmed) || ticked.has(c.username)}
            onChange={(e) => setTicked((t) => {
              const n = new Set(t);
              if (e.target.checked) n.add(c.username);
              else n.delete(c.username);
              return n;
            })}
          />{' '}
          <a href={`https://t.me/${c.username}`} target="_blank" rel="noreferrer">@{c.username}</a>
          {kind(c) && <span className="muted"> · {kind(c)}</span>}
          {done?.unconfirmed ? <span className="no"> ⚠ {tr('не подтверждено: проверьте чат; если не дошло, отметьте и отправьте ещё раз', 'not confirmed: check the chat; if it did not arrive, tick and send again')}</span>
            : done ? ` ✓ ${tr('отправлено', 'sent')}`
            : !c.apply && c.chat !== 'channel' && <span className="muted"> · {tr('не для откликов', 'not for applications')}</span>}
        </label>
        );
      })}
      <pre className="caption small">{text}</pre>
      {failed.map((f) => <div key={f.to} className="no small">⚠ {f.to}: {f.error}</div>)}
      {error && <div className="no small">⚠ {error}</div>}
    </div>
  );
}
