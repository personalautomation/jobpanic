// The Hirify queue's window (the user's decision, 2026-12-02), opened from the dashboard's "What to do": the vacancies of
// Hirify's bot's messages not read yet in Telegram, the oldest first. On the left the vacancy to read, as on Hirify (from
// its API: no tab, no page parsed); on the right the side panel's analysis, with ← → through the queue. A vacancy is
// analysed when it is shown. The user decides: "Open the original" (in the analysis: one reveal), "Not mine" or "Later"
// (a list of the browser's own). Decided messages are marked read in the bot's chat as soon as every one before them is
// decided too: Telegram keeps one "read up to" per chat (`readUpTo`).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AnalysisResult } from '../../../shared/analysis.ts';
import { locale, tr } from '../../../shared/i18n.ts';
import type { HirifyQueueItem } from '../../../shared/telegram.ts';
import { messageOf } from '../../lib/action.ts';
import { analyzePage } from '../../lib/analyze-page.ts';
import { ApplicationLink, fmtDate } from '../../lib/ApplicationInfo.tsx';
import { type Application, hirifyQueue, markHirifyRead } from '../../lib/companion.ts';
import type { PageCapture } from '../../lib/extract.ts';
import { HirifyGone, type HirifyVacancy, readHirifyVacancy } from '../../lib/hirify.ts';
import { type Decision, type Decisions, type Later, loadDecisions, loadLater, readUpTo, saveDecisions, saveLater } from '../../lib/hirify-queue.ts';
import { allowFramesHere } from '../../lib/frame-rules.ts';
import { highlight, quotesOf } from '../../lib/highlight.ts';
import type { Original } from '../../lib/HirifyOriginal.tsx';
import { openSourceTab, toFront } from '../../lib/source.ts';
import { hostOf } from '../../../shared/urls.ts';
import { useLang } from '../../lib/lang.ts';
import { logProblem } from '../../lib/problems.ts';
import { loadSettings } from '../../lib/settings.ts';
import { Analysis, type State } from '../sidepanel/App.tsx';

interface Entry {
  vacancy?: HirifyVacancy;
  page?: PageCapture;
  state: State;
  /** The page found by "Open the original", shown on the left next to Hirify's text. */
  original?: Original;
  /** Which of the two the left side shows. */
  left?: 'hirify' | 'original';
}

const hirifyPage = (slug: string) => `https://hirify.me/jobs/${slug}`;

export function HirifyWindow() {
  useLang();
  const [items, setItems] = useState<Read[] | null>(null);
  const [error, setError] = useState('');
  const [at, setAt] = useState(0);
  const [entries, setEntries] = useState<Record<number, Entry>>({});
  const [decided, setDecided] = useState<Decisions>({});
  const [later, setLater] = useState<Later[]>([]);
  const [live, setLiveMap] = useState<Record<string, Application | null>>({});
  const [markError, setMarkError] = useState('');
  const started = useRef(new Set<number>());
  const known = useRef(entries);
  known.current = entries;

  useEffect(() => {
    void allowFramesHere();
    void (async () => {
      try {
        const [queue, stored] = await Promise.all([hirifyQueue(await loadSettings()), loadDecisions()]);
        // A decision of a message read meanwhile (here or in Telegram) is done with.
        const kept = Object.fromEntries(Object.entries(stored).filter(([id]) => queue.items.some((i) => i.messageId === Number(id)))) as Decisions;
        void saveDecisions(kept);
        setDecided(kept);
        // Taken down, found last time: not shown again.
        const items = queue.items.map((i) => (kept[i.messageId] === 'gone' ? { ...i, gone: true } : i));
        setItems(items);
        // Decided last time while an earlier one was not: marked now, if nothing before them is left.
        now.current = { decided: kept, items };
        void markDecided();
        const first = queue.items.filter((i) => kept[i.messageId] !== 'gone').findIndex((i) => !kept[i.messageId]);
        setAt(Math.max(0, first));
      } catch (e) {
        void logProblem('Hirify queue not read', e);
        setError(messageOf(e));
      }
    })();
    void loadLater().then(setLater);
  }, []);

  const analyse = useCallback(async (item: HirifyQueueItem, force = false) => {
    const set = (e: Partial<Entry>) => setEntries((x) => ({ ...x, [item.messageId]: { ...x[item.messageId]!, ...e } }));
    const url = hirifyPage(item.slug);
    setEntries((x) => ({ ...x, [item.messageId]: { ...x[item.messageId], state: { kind: 'loading', url, step: 'page' } } }));
    try {
      const had = known.current[item.messageId];
      // Read once: each read is one of the day's allowance.
      const read = had?.page ? { vacancy: had.vacancy, page: had.page } : await readHirifyVacancy((await loadSettings()).hirifyKey, item.slug);
      set(read);
      const { data, link } = await analyzePage(read.page, (step) => set({ state: { kind: 'loading', url, step } }), force);
      set({ state: { kind: 'done', data, page: read.page, link } });
    } catch (e) {
      if (e instanceof HirifyGone) return gone.current(item);
      void logProblem('Hirify queue analysis', e);
      set({ state: { kind: 'error', message: messageOf(e) } });
    }
  }, []);
  const gone = useRef<(item: HirifyQueueItem) => void>(() => {});

  /** The queue without the vacancies taken down. */
  const shown = (items ?? []).filter((i) => !i.gone);
  const item = shown[Math.min(at, shown.length - 1)];
  useEffect(() => {
    if (!item || started.current.has(item.messageId)) return;
    started.current.add(item.messageId);
    void analyse(item);
  }, [item, analyse]);

  /** The decisions and the queue as they are now: a decision made while Telegram answers the one before must not be lost. */
  const now = useRef({ decided, items });
  now.current = { decided, items };
  const marking = useRef(false);

  /** Marks read what may be marked (every message before it decided), one call at a time, until nothing is left. */
  const markDecided = async () => {
    if (marking.current) return;
    marking.current = true;
    try {
      for (;;) {
        const { decided: d, items: all } = now.current;
        const upTo = readUpTo(all ?? [], d);
        if (!upTo) return;
        await markHirifyRead(await loadSettings(), upTo, all?.find((i) => i.messageId === upTo)?.title ?? '');
        setMarkError('');
        const rest = Object.fromEntries(Object.entries(now.current.decided).filter(([id]) => Number(id) > upTo)) as Decisions;
        // The read ones stay in the window until it is opened again, shown as read.
        const items = now.current.items?.map((i) => (i.messageId <= upTo ? { ...i, read: true } : i)) ?? null;
        now.current = { decided: rest, items };
        setDecided(rest);
        void saveDecisions(rest);
        setItems(items);
      }
    } catch (e) {
      void logProblem('Hirify message not marked read', e);
      setMarkError(messageOf(e));
    } finally {
      marking.current = false;
    }
  };

  /** The decision on a vacancy of the queue, kept until its message is marked read. */
  const record = (i: HirifyQueueItem, kind: Decision) => {
    const next = { ...now.current.decided, [i.messageId]: kind };
    now.current = { ...now.current, decided: next };
    setDecided(next);
    void saveDecisions(next);
    void markDecided();
    return next;
  };

  // Taken down: decided by itself and left out of the window; the one after it takes its place.
  gone.current = (i) => {
    record(i, 'gone');
    const items = now.current.items?.map((x) => (x.messageId === i.messageId ? { ...x, gone: true } : x)) ?? null;
    now.current = { ...now.current, items };
    setItems(items);
  };

  const decide = (kind: Decision) => {
    if (!item || !items) return;
    const next = record(item, kind);
    if (kind === 'later') {
      const d = entries[item.messageId]?.state;
      const id = d?.kind === 'done' ? (d.data.clientId ?? d.data.sessionId) : '';
      const list = [...later.filter((l) => l.slug !== item.slug), { slug: item.slug, title: item.title, id, at: new Date().toISOString() }];
      setLater(list);
      void saveLater(list);
    }
    if (kind !== 'revealed') {
      const after = shown.findIndex((i, n) => n > at && !next[i.messageId] && !i.read);
      if (after >= 0) setAt(after);
    }
  };

  const setLeft = (i: HirifyQueueItem, left: Entry['left']) => setEntries((x) => ({ ...x, [i.messageId]: { ...x[i.messageId]!, left } }));

  /** The original in a tab of its own; a confirmed one gets its panel, linked to this analysis, as from the side panel. */
  const openInChrome = async (e: Entry) => {
    const o = e.original!;
    const id = e.state.kind === 'done' ? (e.state.data.clientId ?? e.state.data.sessionId) : '';
    try {
      if (o.source?.status === 'found' && id && e.page) await openSourceTab(o.url, id, o.source.similarity, e.page.url);
      else await toFront(await browser.tabs.create({ url: o.url }));
    } catch (err) {
      void logProblem('original not opened in a tab', err);
    }
  };

  /** ← →: a vacancy left once its analysis (or its error) was shown counts as read (the user's decision, 2026-12-02). */
  const go = (n: number) => {
    const state = item && entries[item.messageId]?.state;
    if (item && !now.current.decided[item.messageId] && !item.read && (state?.kind === 'done' || state?.kind === 'error')) record(item, 'seen');
    setAt(n);
  };

  if (error) return <main className="app"><div className="banner error">{error}</div></main>;
  if (!items) return <main className="app"><p className="muted">{tr('Читаю очередь Hirify в Telegram…', 'Reading the Hirify queue in Telegram…')}</p></main>;
  if (!shown.length) return <main className="app"><p>{tr('В очереди Hirify ничего нет: все сообщения бота прочитаны.', 'The Hirify queue is empty: every message of the bot is read.')}</p><LaterList later={later} setLater={setLater} /></main>;

  const entry = item && entries[item.messageId];
  const decision = item && (decided[item.messageId] ?? (item.read ? 'read' : undefined));
  const left = shown.filter((i) => !decided[i.messageId] && !i.read).length;
  /** Earlier vacancies not decided: until they are, this one's message is not marked read. */
  const waiting = items.filter((i) => i.messageId < (item?.messageId ?? 0) && !i.read && !decided[i.messageId]).length;
  const label = (d: Decision | 'read') =>
    d === 'gone' ? tr('снята с Hirify', 'taken down from Hirify') : d === 'duplicate' ? tr('⧉ дубль: уже подавался', '⧉ duplicate: applied already') : d === 'seen' ? tr('👁 прочитана', '👁 read') :
    d === 'no' ? tr('✕ не моё', '✕ not mine') : d === 'later' ? tr('⏸ позже', '⏸ later') : d === 'revealed' ? tr('↗ раскрыта', '↗ revealed') : tr('✓ прочитано в Telegram', '✓ read in Telegram');

  return (
    <div className="hirify-page">
      <article className="hirify-vacancy">
        {entry?.original && (
          <div className="row hirify-tabs" role="tablist">
            <button role="tab" className={`chip ${entry.left !== 'original' ? 'active' : ''}`} aria-selected={entry.left !== 'original'} onClick={() => setLeft(item!, 'hirify')}>Hirify</button>
            <button role="tab" className={`chip ${entry.left === 'original' ? 'active' : ''}`} aria-selected={entry.left === 'original'} onClick={() => setLeft(item!, 'original')}>
              {tr('Оригинал', 'Original')} · {hostOf(entry.original.url)}
            </button>
            <button className="linklike" title={entry.original.url} onClick={() => void openInChrome(entry)}>↗ {tr('Открыть во вкладке Chrome', 'Open in a Chrome tab')}</button>
          </div>
        )}
        {entry?.original && entry.left === 'original' ? (
          <iframe key={entry.original.url} className="hirify-frame" src={entry.original.url} title={tr('Оригинал вакансии', 'The original posting')} />
        ) : entry?.vacancy ? (
          <VacancyView v={entry.vacancy} slug={item!.slug} result={entry.state.kind === 'done' ? entry.state.data.result : undefined} />
        ) : entry?.page ? (
          // The API does not give it: Hirify's own page, as on the site.
          <iframe className="hirify-frame" src={hirifyPage(item!.slug)} title={item!.title} />
        ) : (
          <>
            <h1>{item?.title}</h1>
            <a href={hirifyPage(item!.slug)} target="_blank" rel="noreferrer">{tr('Открыть на hirify.me', 'Open on hirify.me')}</a>
          </>
        )
        }
      </article>
      <aside className="app">
        <div className="row hirify-nav">
          <button disabled={at === 0} onClick={() => go(Math.min(at, shown.length - 1) - 1)}>← {tr('Предыдущая', 'Previous')}</button>
          <span className="muted">{tr(`${shown.indexOf(item!) + 1} из ${shown.length} · не разобрано: ${left}`, `${shown.indexOf(item!) + 1} of ${shown.length} · left: ${left}`)}</span>
          <button disabled={at >= shown.length - 1} onClick={() => go(Math.min(at, shown.length - 1) + 1)}>{tr('Следующая', 'Next')} →</button>
        </div>
        <div className="row hirify-nav">
          {decision ? (
            <span>
              {label(decision)}
              {decision !== 'read' && waiting > 0 && <span className="muted small"> · {tr(`в Telegram пометится, когда решите предыдущие (${waiting})`, `marked read in Telegram once the earlier ones are decided (${waiting})`)}</span>}
            </span>
          ) : <span className="muted small">{fmtDate(item!.at)}</span>}
          <span>
            <button disabled={!entry || entry.state.kind === 'loading'} onClick={() => void decide('duplicate')} title={tr('Уже подавался на неё: пометить прочитанным в Telegram и перейти к следующей', 'Applied to it already: mark it read in Telegram and go to the next one')}>⧉ {tr('Дубль', 'Duplicate')}</button>{' '}
            <button disabled={!entry || entry.state.kind === 'loading'} onClick={() => void decide('no')} title={tr('Не подходит: пометить прочитанным в Telegram и перейти к следующей', 'Not a fit: mark it read in Telegram and go to the next one')}>✕ {tr('Не моё', 'Not mine')}</button>{' '}
            <button disabled={!entry || entry.state.kind === 'loading'} onClick={() => void decide('later')} title={tr('В список «Отложенные» и к следующей; в Telegram пометить прочитанным', 'To the "Later" list and on to the next one; marked read in Telegram')}>⏸ {tr('Позже', 'Later')}</button>
          </span>
        </div>
        {markError && <div className="banner error small">{tr('Telegram не пометил прочитанным', 'Telegram did not mark it read')}: {markError}</div>}
        {entry && (
          <Analysis
            state={entry.state}
            onForce={() => void analyse(item!, true)}
            live={live}
            setLive={(id, a) => setLiveMap((m) => ({ ...m, [id]: a }))}
            onRevealed={() => void decide('revealed')}
            // The found page goes to the left, and the left switches to it.
            onOriginal={(original) => setEntries((x) => ({ ...x, [item!.messageId]: { ...x[item!.messageId]!, original, left: 'original' } }))}
          />
        )}
        <LaterList later={later} setLater={setLater} />
      </aside>
    </div>
  );
}

/** `read`: marked read in Telegram in this window; `gone`: taken down from Hirify, not shown. */
type Read = HirifyQueueItem & { read?: boolean; gone?: boolean };

/** The vacancy as Hirify shows it, from its API. */
function VacancyView({ v, slug, result }: { v: HirifyVacancy; slug: string; result?: AnalysisResult }) {
  const pieces = useMemo(() => highlight(v.description ?? '', result ? quotesOf(result) : []), [v.description, result]);
  const en = locale().startsWith('en');
  const names = (list?: { name?: string; name_en?: string }[]) => (list ?? []).map((x) => (en ? x.name_en || x.name : x.name || x.name_en)).filter(Boolean).join(', ');
  const [min, max] = [v.salary?.min, v.salary?.max];
  const salary = min || max ? `${min && max ? `${min.toLocaleString(locale())} – ${max.toLocaleString(locale())}` : min ? `${tr('от', 'from')} ${min.toLocaleString(locale())}` : `${tr('до', 'up to')} ${max!.toLocaleString(locale())}`} ${v.salary?.currency ?? ''}`.trim() : '';
  const facts = [
    [...(v.cities ?? []).map((c) => c.replace(/_/g, ' ')), names(v.regions)].filter(Boolean).join(', '),
    (v.work_format ?? []).join(', '),
    v.work_type,
    (v.grades ?? []).join(', '),
    v.english_level && `English ${v.english_level.toUpperCase()}`,
    names(v.specializations),
  ].filter(Boolean);
  return (
    <>
      <h1>{v.title}</h1>
      <div className="company">{v.company_masked ? tr('Компания скрыта', 'Company hidden') : v.company}</div>
      {salary && <div className="salary">{salary}</div>}
      <div className="facts">{facts.join(' · ')}</div>
      {!!v.skills?.length && <div className="skills">{v.skills.map((s) => <span key={s} className="chip">{s}</span>)}</div>}
      {/* The analysis's quotes: red against the vacancy, green for it. */}
      <div className="text">{pieces.map((p, i) => (p.tone ? <mark key={i} className={p.tone}>{p.text}</mark> : p.text))}</div>
      <p className="muted small">
        {v.created_at && `${tr('Опубликована', 'Published')} ${fmtDate(v.created_at)} · `}
        <a href={hirifyPage(slug)} target="_blank" rel="noreferrer">{tr('Открыть на hirify.me', 'Open on hirify.me')}</a>
      </p>
    </>
  );
}

function LaterList({ later, setLater }: { later: Later[]; setLater: (l: Later[]) => void }) {
  if (!later.length) return null;
  const forget = (slug: string) => {
    const list = later.filter((l) => l.slug !== slug);
    setLater(list);
    void saveLater(list);
  };
  return (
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
  );
}
