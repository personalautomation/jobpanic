import { useEffect, useState } from 'react';
import { tr } from '../../../shared/i18n.ts';
import type { TelegramThread } from '../../../shared/telegram.ts';
import { fmtDate } from '../../lib/ApplicationInfo.tsx';
import { messageOf } from '../../lib/action.ts';
import { telegramThreads } from '../../lib/companion.ts';
import { logProblem } from '../../lib/problems.ts';
import { loadSettings } from '../../lib/settings.ts';

/**
 * The correspondence in Telegram: the latest messages of the chats linked to the vacancy and of the private chats with its
 * linked contacts, read when the page opens (and again after a link changes). Reading only: no "read" marks.
 */
export function TelegramThreads({ id, links }: { id: string; links: string }) {
  const [threads, setThreads] = useState<TelegramThread[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setError('');
    void (async () => {
      try {
        const r = await telegramThreads(await loadSettings(), id);
        if (live) setThreads(r.threads);
      } catch (e) {
        void logProblem('telegram messages not read', e, { sessionId: id });
        if (live) setError(messageOf(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [id, links]);
  if (error) return <div className="muted small">Telegram: {error}</div>;
  if (!threads) return <div className="muted small">{tr('Читаю переписку в Telegram…', 'Reading the correspondence in Telegram…')}</div>;
  return (
    <section className="telegram-threads">
      <h3>✈ {tr('Переписка в Telegram', 'Correspondence in Telegram')}</h3>
      {threads.map((t) => (
        <details key={`${t.chatId} ${t.username ?? ''}`} open={threads.length === 1}>
          <summary>
            <b>{t.title}</b>
            {t.username && <> · <a href={`https://t.me/${t.username}`} target="_blank" rel="noreferrer">@{t.username}</a></>}
            <span className="muted small"> · {t.error ? tr('не прочитан', 'not read') : t.messages.length ? `${t.messages.length} · ${fmtDate(t.messages.at(-1)!.at, 'numeric')}` : tr('сообщений нет', 'no messages')}</span>
          </summary>
          {t.error && <div className="no small">⚠ {t.error}</div>}
          <ol className="messages">
            {t.messages.map((m) => (
              <li key={m.id} className={m.out ? 'out' : 'in'}>
                <div className="muted small">{m.out ? tr('Вы', 'You') : m.from || t.title} · {fmtDate(m.at, 'numeric')}</div>
                <div className="text">{m.text}</div>
              </li>
            ))}
          </ol>
        </details>
      ))}
    </section>
  );
}
