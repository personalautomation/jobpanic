// The Hirify queue (the user's decision, 2026-12-02): the vacancies of Hirify's bot's messages not read yet in Telegram,
// the oldest first. Each is analysed from Hirify's API (no tab), then the user decides: "Open the original" (one reveal),
// "Not mine" or "Later". Any decision marks its message read in the bot's chat (with those before it: Telegram keeps
// one "read up to" per chat, so the queue goes strictly in order); "Later" keeps it in a list of the browser's own.
import { useCallback, useEffect, useRef, useState } from 'react';
import { renderReport } from '../../../shared/analysis.ts';
import { tr } from '../../../shared/i18n.ts';
import type { HirifyQueue as Queue, HirifyQueueItem } from '../../../shared/telegram.ts';
import { messageOf } from '../../lib/action.ts';
import { type AnalyzeStep, analyzePage } from '../../lib/analyze-page.ts';
import { ApplicationLink, fmtDate } from '../../lib/ApplicationInfo.tsx';
import { type AnalyzeResponse, hirifyQueue, markHirifyRead } from '../../lib/companion.ts';
import type { PageCapture } from '../../lib/extract.ts';
import { readHirifyVacancy } from '../../lib/hirify.ts';
import { HirifyOriginal } from '../../lib/HirifyOriginal.tsx';
import { logProblem } from '../../lib/problems.ts';
import { loadSettings } from '../../lib/settings.ts';

const LATER = 'hirifyLater';
interface Later { slug: string; title: string; id: string; at: string }
const loadLater = async (): Promise<Later[]> => ((await browser.storage.local.get(LATER))[LATER] as Later[] | undefined) ?? [];
const saveLater = (list: Later[]) => browser.storage.local.set({ [LATER]: list });

const hirifyPage = (slug: string) => `https://hirify.me/jobs/${slug}`;

interface Current {
  item: HirifyQueueItem;
  step?: AnalyzeStep | 'read';
  page?: PageCapture;
  d?: AnalyzeResponse;
  error?: string;
  /** Its message is marked read: only "Next" is left. */
  done?: boolean;
}

export function HirifyQueue() {
  const [key, setKey] = useState('');
  const [queue, setQueue] = useState<Queue | null>(null);
  const [error, setError] = useState('');
  const [current, setCurrent] = useState<Current | null>(null);
  const [later, setLater] = useState<Later[]>([]);
  const [marking, setMarking] = useState(false);
  /** The queue as it is now, for the next one after a decision. */
  const now = useRef<Queue | null>(null);
  now.current = queue;

  const load = useCallback(async () => {
    setError('');
    try {
      setQueue(await hirifyQueue(await loadSettings()));
    } catch (e) {
      void logProblem('Hirify queue not read', e);
      setError(messageOf(e));
    }
  }, []);

  useEffect(() => {
    void loadSettings().then((s) => {
      setKey(s.hirifyKey);
      if (s.hirifyKey) void load();
    });
    void loadLater().then(setLater);
  }, [load]);

  const analyse = useCallback(async (item: HirifyQueueItem) => {
    const set = (c: Partial<Current>) => setCurrent((x) => (x?.item.messageId === item.messageId ? { ...x, ...c } : x));
    setCurrent({ item, step: 'read' });
    try {
      const page = await readHirifyVacancy(key, item.slug);
      set({ page });
      set({ d: await analyzePage(page, (step) => set({ step })), step: undefined });
    } catch (e) {
      void logProblem('Hirify queue analysis', e);
      set({ error: messageOf(e), step: undefined });
    }
  }, [key]);

  /** Marks the vacancy's message read; false when Telegram refused (the queue stays as it was). */
  const markRead = async (c: Current): Promise<boolean> => {
    setMarking(true);
    try {
      await markHirifyRead(await loadSettings(), c.item.messageId, c.item.title);
      setQueue((q) => q && { unread: Math.max(0, q.unread - 1), items: q.items.filter((i) => i.messageId > c.item.messageId) });
      return true;
    } catch (e) {
      void logProblem('Hirify message not marked read', e);
      setCurrent({ ...c, error: messageOf(e) });
      return false;
    } finally {
      setMarking(false);
    }
  };

  const next = (after: number) => {
    setCurrent(null);
    const item = now.current?.items.find((i) => i.messageId > after);
    if (item) void analyse(item);
  };

  const decide = async (c: Current, kind: 'no' | 'later') => {
    if (!(await markRead(c))) return;
    if (kind === 'later') {
      const list = [...later.filter((l) => l.slug !== c.item.slug), { slug: c.item.slug, title: c.item.title, id: c.d ? (c.d.clientId ?? c.d.sessionId) : '', at: new Date().toISOString() }];
      setLater(list);
      void saveLater(list);
    }
    next(c.item.messageId);
  };

  const forget = (slug: string) => {
    const list = later.filter((l) => l.slug !== slug);
    setLater(list);
    void saveLater(list);
  };

  if (!key) return null;
  const items = queue?.items ?? [];
  const id = current?.d && (current.d.clientId ?? current.d.sessionId);
  const stepText = (s: Current['step']) =>
    s === 'read' ? tr('Читаю вакансию в Hirify…', 'Reading the vacancy in Hirify…')
    : s === 'repeat' ? tr('Ищу среди разобранных…', 'Looking among the analysed…')
    : tr('Claude разбирает вакансию…', 'Claude analyses the vacancy…');

  return (
    <section>
      <h2>Hirify</h2>
      <div className="row actions">
        {queue ? <span>{tr(`В очереди: ${items.length}`, `In the queue: ${items.length}`)}</span> : !error && <span className="muted">{tr('Читаю очередь…', 'Reading the queue…')}</span>}
        {!current && items.length > 0 && <button className="primary" onClick={() => void analyse(items[0]!)}>▶ {tr('Разобрать следующую', 'Go through the next one')}</button>}
        <button title={tr('Перечитать очередь: непрочитанные сообщения бота Hirify в Telegram', 'Read the queue again: the Hirify bot\'s unread messages in Telegram')} onClick={() => void load()}>↻</button>
      </div>
      {error && <div className="banner error small">{error}</div>}
      {current && (
        <div className="card">
          <div>
            <b>{current.item.title}</b> <span className="muted small">{fmtDate(current.item.at)}</span>{' '}
            <a href={hirifyPage(current.item.slug)} target="_blank" rel="noreferrer" className="small">{tr('на Hirify', 'on Hirify')}</a>
            {id && <> · <ApplicationLink id={id}>{tr('страница вакансии', 'the vacancy\'s page')}</ApplicationLink></>}
          </div>
          {current.step && <div className="muted"><span className="spinner-inline" /> {stepText(current.step)}</div>}
          {current.error && <div className="banner error small">{current.error}</div>}
          {current.d && current.page && (
            <>
              {/* The report's only markup: **the answer**. */}
              <div className="text report">{renderReport(current.d).split('**').map((t, i) => (i % 2 ? <b key={i}>{t}</b> : t))}</div>
              <HirifyOriginal d={current.d} page={current.page} onRevealed={() => void markRead(current).then((ok) => ok && setCurrent((x) => x && { ...x, done: true }))} />
            </>
          )}
          <div className="row actions">
            {current.done ? (
              <button className="primary" onClick={() => next(current.item.messageId)}>{tr('Следующая', 'Next')} →</button>
            ) : (
              <>
                <button disabled={marking || !!current.step} onClick={() => void decide(current, 'no')} title={tr('Пометить прочитанным в Telegram и перейти к следующей', 'Mark it read in Telegram and go to the next one')}>✕ {tr('Не моё', 'Not mine')}</button>
                <button disabled={marking || !!current.step} onClick={() => void decide(current, 'later')} title={tr('В список «Отложенные», в Telegram пометить прочитанным', 'To the "Later" list; marked read in Telegram')}>⏸ {tr('Позже', 'Later')}</button>
                {current.error && !current.step && <button onClick={() => void analyse(current.item)}>↻ {tr('Ещё раз', 'Again')}</button>}
              </>
            )}
          </div>
        </div>
      )}
      {later.length > 0 && (
        <details className="card small">
          <summary>{tr(`Отложенные: ${later.length}`, `Later: ${later.length}`)}</summary>
          {later.map((l) => (
            <div key={l.slug} className="row">
              <a href={hirifyPage(l.slug)} target="_blank" rel="noreferrer">{l.title}</a>
              {l.id && <ApplicationLink id={l.id}>{tr('разбор', 'analysis')}</ApplicationLink>}
              <button className="linklike" title={tr('Убрать из списка', 'Remove from the list')} onClick={() => forget(l.slug)}>✕</button>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
