import { useEffect, useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import type { TelegramMessage, TelegramThread } from '../../shared/telegram.ts';
import { messageOf } from '../../shared/problems.ts';
import { telegramThreads, telegramWith } from './companion.ts';
import { logProblem } from './problems.ts';
import { loadSettings } from './settings.ts';

/**
 * The latest messages of the chats linked to the vacancy and of the private chats with its linked contacts, read when the
 * page opens and again after a link changes (`links`). Reading only: no "read" marks. They go into the page's timeline.
 * With `to` (usernames), the private chats with those contacts instead: under the "Send" button (TelegramSend.tsx).
 */
export function useTelegramThreads(id: string, links: string | null, to?: string[]): { threads: TelegramThread[]; error: string; loading: boolean } {
  const [threads, setThreads] = useState<TelegramThread[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!links) return setThreads([]);
    let live = true;
    setError('');
    setLoading(true);
    void (async () => {
      try {
        const s = await loadSettings();
        const r = await (to ? telegramWith(s, id, to) : telegramThreads(s, id));
        if (live) setThreads(r.threads);
      } catch (e) {
        void logProblem('telegram messages not read', e, { sessionId: id });
        if (live) setError(messageOf(e));
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [id, links]);
  return { threads, error, loading };
}

/** Above the timeline: what is being read, and the chats that could not be. */
export function TelegramState({ threads, error, loading }: ReturnType<typeof useTelegramThreads>) {
  return (
    <>
      {loading && <div className="muted small">✈ {tr('Читаю переписку в Telegram…', 'Reading the correspondence in Telegram…')}</div>}
      {error && <div className="muted small">✈ Telegram: {error}</div>}
      {threads.filter((t) => t.error).map((t) => <div key={`${t.chatId} ${t.username}`} className="no small">✈ {t.title}: {t.error}</div>)}
    </>
  );
}

/** One message in the timeline, marked as Telegram's, with its chat. */
export function TelegramItem({ message, thread }: { message: TelegramMessage; thread: TelegramThread }) {
  const chat = thread.username ? <a href={`https://t.me/${thread.username}`} target="_blank" rel="noreferrer">{thread.title}</a> : thread.title;
  return (
    <div className={`tg-message ${message.out ? 'out' : 'in'}`}>
      <div className="small">
        <span className="source">✈ Telegram</span> · {chat}
        <span className="muted"> · {message.out ? tr('вы', 'you') : message.from || thread.title}</span>
      </div>
      <div className="text">{message.text}</div>
    </div>
  );
}
