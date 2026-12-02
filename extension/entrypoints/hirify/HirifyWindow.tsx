// The Hirify queue's window (the user's decision, 2026-12-02), opened from the dashboard's "What to do": the vacancies of
// Hirify's bot's messages not read yet in Telegram, the oldest first. On the left the vacancy to read, as on Hirify (from
// its API: no tab, no page parsed); on the right the side panel's analysis, with ← → through the queue. A vacancy is
// analysed when it is shown. The user decides: "Open the original" (in the analysis: one reveal), "Not mine" or "Later"
// (a list of the browser's own). Decided messages are marked read in the bot's chat as soon as every one before them is
// decided too: Telegram keeps one "read up to" per chat (`readUpTo`).
import { useCallback, useEffect, useRef, useState } from 'react';
import { locale, tr } from '../../../shared/i18n.ts';
import type { HirifyQueueItem } from '../../../shared/telegram.ts';
import { messageOf } from '../../lib/action.ts';
import { analyzePage } from '../../lib/analyze-page.ts';
import { ApplicationLink, fmtDate } from '../../lib/ApplicationInfo.tsx';
import { type Application, hirifyQueue, markHirifyRead } from '../../lib/companion.ts';
import type { PageCapture } from '../../lib/extract.ts';
import { type HirifyVacancy, readHirifyVacancy } from '../../lib/hirify.ts';
import { type Decision, type Decisions, type Later, loadDecisions, loadLater, readUpTo, saveDecisions, saveLater } from '../../lib/hirify-queue.ts';
import { useLang } from '../../lib/lang.ts';
import { logProblem } from '../../lib/problems.ts';
import { loadSettings } from '../../lib/settings.ts';
import { Analysis, type State } from '../sidepanel/App.tsx';

interface Entry {
  vacancy?: HirifyVacancy;
  page?: PageCapture;
  state: State;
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
  const [marking, setMarking] = useState('');
  const started = useRef(new Set<number>());
  const known = useRef(entries);
  known.current = entries;

  useEffect(() => {
    void (async () => {
      try {
        const [queue, stored] = await Promise.all([hirifyQueue(await loadSettings()), loadDecisions()]);
        // A decision of a message read meanwhile (here or in Telegram) is done with.
        const kept = Object.fromEntries(Object.entries(stored).filter(([id]) => queue.items.some((i) => i.messageId === Number(id)))) as Decisions;
        void saveDecisions(kept);
        setDecided(kept);
        setItems(queue.items);
        const first = queue.items.findIndex((i) => !kept[i.messageId]);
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
      const read = had?.vacancy && had.page ? { vacancy: had.vacancy, page: had.page } : await readHirifyVacancy((await loadSettings()).hirifyKey, item.slug);
      set(read);
      const { data, link } = await analyzePage(read.page, (step) => set({ state: { kind: 'loading', url, step } }), force);
      set({ state: { kind: 'done', data, page: read.page, link } });
    } catch (e) {
      void logProblem('Hirify queue analysis', e);
      set({ state: { kind: 'error', message: messageOf(e) } });
    }
  }, []);

  const item = items?.[at];
  useEffect(() => {
    if (!item || started.current.has(item.messageId)) return;
    started.current.add(item.messageId);
    void analyse(item);
  }, [item, analyse]);

  const decide = async (kind: Decision) => {
    if (!item || !items) return;
    const next = { ...decided, [item.messageId]: kind };
    setDecided(next);
    void saveDecisions(next);
    if (kind === 'later') {
      const d = entries[item.messageId]?.state;
      const id = d?.kind === 'done' ? (d.data.clientId ?? d.data.sessionId) : '';
      const list = [...later.filter((l) => l.slug !== item.slug), { slug: item.slug, title: item.title, id, at: new Date().toISOString() }];
      setLater(list);
      void saveLater(list);
    }
    const upTo = readUpTo(items, next);
    if (upTo) {
      setMarking('');
      try {
        await markHirifyRead(await loadSettings(), upTo, items.find((i) => i.messageId === upTo)?.title ?? '');
        const rest = Object.fromEntries(Object.entries(next).filter(([id]) => Number(id) > upTo)) as Decisions;
        setDecided(rest);
        void saveDecisions(rest);
        // The read ones stay in the window until it is opened again, shown as decided.
        setItems((all) => all && all.map((i) => (i.messageId <= upTo ? { ...i, read: true } : i)));
      } catch (e) {
        void logProblem('Hirify message not marked read', e);
        setMarking(messageOf(e));
      }
    }
    if (kind !== 'revealed') {
      const after = items.findIndex((i, n) => n > at && !next[i.messageId] && !i.read);
      if (after >= 0) setAt(after);
    }
  };

  if (error) return <main className="app"><div className="banner error">{error}</div></main>;
  if (!items) return <main className="app"><p className="muted">{tr('Читаю очередь Hirify в Telegram…', 'Reading the Hirify queue in Telegram…')}</p></main>;
  if (!items.length) return <main className="app"><p>{tr('В очереди Hirify ничего нет: все сообщения бота прочитаны.', 'The Hirify queue is empty: every message of the bot is read.')}</p><LaterList later={later} setLater={setLater} /></main>;

  const entry = item && entries[item.messageId];
  const decision = item && (decided[item.messageId] ?? (item.read ? 'read' : undefined));
  const left = items.filter((i) => !decided[i.messageId] && !i.read).length;
  const label = (d: Decision | 'read') =>
    d === 'no' ? tr('✕ не моё', '✕ not mine') : d === 'later' ? tr('⏸ позже', '⏸ later') : d === 'revealed' ? tr('↗ раскрыта', '↗ revealed') : tr('✓ прочитано в Telegram', '✓ read in Telegram');

  return (
    <div className="hirify-page">
      <article className="hirify-vacancy">
        {entry?.vacancy ? <VacancyView v={entry.vacancy} slug={item!.slug} /> : <p className="muted">{item?.title}</p>}
      </article>
      <aside className="app">
        <div className="row hirify-nav">
          <button disabled={at === 0} onClick={() => setAt(at - 1)}>← {tr('Предыдущая', 'Previous')}</button>
          <span className="muted">{tr(`${at + 1} из ${items.length} · не разобрано: ${left}`, `${at + 1} of ${items.length} · left: ${left}`)}</span>
          <button disabled={at >= items.length - 1} onClick={() => setAt(at + 1)}>{tr('Следующая', 'Next')} →</button>
        </div>
        <div className="row hirify-nav">
          {decision ? <span>{label(decision)}</span> : <span className="muted small">{fmtDate(item!.at)}</span>}
          <span>
            <button disabled={!entry || entry.state.kind === 'loading'} onClick={() => void decide('no')} title={tr('Не подходит: пометить прочитанным в Telegram и перейти к следующей', 'Not a fit: mark it read in Telegram and go to the next one')}>✕ {tr('Не моё', 'Not mine')}</button>{' '}
            <button disabled={!entry || entry.state.kind === 'loading'} onClick={() => void decide('later')} title={tr('В список «Отложенные» и к следующей; в Telegram пометить прочитанным', 'To the "Later" list and on to the next one; marked read in Telegram')}>⏸ {tr('Позже', 'Later')}</button>
          </span>
        </div>
        {marking && <div className="banner error small">{tr('Telegram не пометил прочитанным', 'Telegram did not mark it read')}: {marking}</div>}
        {entry && (
          <Analysis
            state={entry.state}
            onForce={() => void analyse(item!, true)}
            live={live}
            setLive={(id, a) => setLiveMap((m) => ({ ...m, [id]: a }))}
            onRevealed={() => void decide('revealed')}
          />
        )}
        <LaterList later={later} setLater={setLater} />
      </aside>
    </div>
  );
}

type Read = HirifyQueueItem & { read?: boolean };

/** The vacancy as Hirify shows it, from its API. */
function VacancyView({ v, slug }: { v: HirifyVacancy; slug: string }) {
  const en = locale().startsWith('en');
  const names = (list?: { name?: string; name_en?: string }[]) => (list ?? []).map((x) => (en ? x.name_en || x.name : x.name || x.name_en)).filter(Boolean).join(', ');
  const salary = v.salary && (v.salary.from || v.salary.to)
    ? `${[v.salary.from, v.salary.to].filter(Boolean).map((n) => n!.toLocaleString(locale())).join(' – ')} ${v.salary.currency ?? ''}`.trim()
    : '';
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
      <div className="text">{v.description}</div>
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
