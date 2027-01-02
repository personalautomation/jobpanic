// The Hirify queue's window (the user's decision, 2026-12-02), opened from the dashboard's "What to do": the vacancies of
// Hirify's bot's messages not read yet in Telegram, the oldest first. On the left the vacancy to read, as on Hirify (from
// its API: no tab, no page parsed); on the right the side panel's analysis, with ← → through the queue. A vacancy is
// analysed when it is shown. The user decides: "Open the original" (in the analysis: one reveal), "Not mine" or "Later"
// (a list of the browser's own). Decided messages are marked read in the bot's chat as soon as every one before them is
// decided too: Telegram keeps one "read up to" per chat (`readUpTo`).
// Letters offering a job, found by the mail check, are vacancies of the queue too (the user's decision, 2026-12-07): the
// letter on the left, analysed as any vacancy; decided, it leaves the companion's list. The reply (short: yes, interested,
// answers to its questions, the resume) is made as any application by e-mail, after "Accept all changes" (mail-draft.ts).
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useWaited } from '../../lib/use-waited.ts';
import type { AnalysisResult } from '../../../shared/analysis.ts';
import { locale, tr } from '../../../shared/i18n.ts';
import type { HirifySkipped } from '../../../shared/telegram.ts';
import { messageOf } from '../../../shared/problems.ts';
import { ApplicationLink, fmtDate } from '../../lib/ApplicationInfo.tsx';
import { ErrorBanner } from '../../lib/CopyForClaude.tsx';
import { HirifyOriginal, HirifySite } from '../../lib/HirifyOriginal.tsx';
import { type Application, decideMailOffer, addHirifySeen, analysisIds, hirifyItem, hirifyPrepare, hirifyPrepared, hirifyQueue, mailOffers, markHirifyRead, markSessionShown } from '../../lib/companion.ts';
import type { MailOffer } from '../../../shared/mail.ts';
import type { PageCapture } from '../../lib/extract.ts';
import type { HirifyVacancy, Prepared } from '../../../shared/hirify.ts';
import { type Decision, type Decisions, type QueueItem, elsewhere, hirifyPage, itemKey, keepPassed, mailItem, messageOfKey, pageOf, queueDecisions, readUpTo, undecided } from '../../lib/hirify-queue.ts';
import type { Later } from '../../../shared/marks.ts';
import { canonicalUrl } from '../../../shared/urls.ts';
import { decidedPages, vacanciesOf } from '../../lib/dashboard.ts';
import { onDataChanged } from '../../lib/changes.ts';
import { dashboard, prepareFormsNow, rememberedVacancy, syncMemory } from '../../lib/engine-client.ts';
import { likelyAction, linkedByDuplicate } from '../../lib/likely.ts';
import { sentOf, useVacancyStates } from '../../lib/vacancy-state.tsx';
import { laterMarks, setLater as setLaterMark, setOutcome, userMarks } from '../../lib/duplicates.ts';
import { highlight, quotesOf } from '../../lib/highlight.ts';
import { useLang } from '../../lib/lang.ts';
import { duplicateOfRepeat, linkRepeat, useHold } from '../../lib/DecisionBar.tsx';
import { logProblem, withDetails } from '../../lib/problems.ts';
import { loadSettings } from '../../lib/settings.ts';
import { Analysis, type State, appOf } from '../sidepanel/Analysis.tsx';
import { onSentBack } from '../../lib/hirify-back.ts';
import { savedReveal } from '../../lib/original-job.ts';
import { postingKey } from '../../../shared/form-prep.ts';
import { ON_PHONE } from '../../lib/platform.ts';
import { ApplyTab, useSiteOutside } from './ApplyTab.tsx';

/**
 * When the item was first shown in this window, kept in storage.session: a reload of the window (⟳, the window reopened) keeps
 * it, so a vacancy sent since then (from its original's page) is still one sent after it was shown (lib/likely.ts).
 */
async function firstShown(key: string): Promise<string> {
  const k = `hirify-shown:${key}`;
  const got = await browser.storage.session.get(k).catch((e) => (void logProblem('Hirify queue: shown time not read', e), {}));
  const was = (got as Record<string, string | undefined>)[k];
  if (was) return was;
  const now = new Date().toISOString();
  await browser.storage.session.set({ [k]: now }).catch((e) => logProblem('Hirify queue: shown time not kept', e));
  return now;
}

/** The canonical addresses of the vacancies decided anywhere (the dashboard's rule), from the browser's copy. */
async function pagesDecided(): Promise<Set<string>> {
  const [d, m] = await Promise.all([dashboard(false), userMarks()]);
  return decidedPages(vacanciesOf(d, m), m.outcomes);
}

interface Entry {
  vacancy?: HirifyVacancy;
  page?: PageCapture;
  /** The text is the employer's own; otherwise Hirify's retelling (it had no original). */
  original?: boolean;
  /** Its page on Hirify says it is in the archive: "Снята" is suggested (the user, 2026-12-08). */
  archived?: boolean;
  state: State;
}

/** Shown over the window for `ms` before it goes on to the next vacancy (`done`: after the last one); its colour is the tone's (style.css). */
interface Flash {
  tone: 'sent' | 'no' | 'duplicate' | 'gone' | 'later' | 'done';
  icon: string;
  words: string;
  ms: number;
}
const flashOf = (kind: Decision): Flash | null =>
  kind === 'no' ? { tone: kind, icon: '✕', words: tr('Не моё', 'Not mine'), ms: 800 }
  : kind === 'duplicate' ? { tone: kind, icon: '⧉', words: tr('Дубль', 'Duplicate'), ms: 800 }
  : kind === 'gone' ? { tone: kind, icon: '🪦', words: tr('Снята', 'Taken down'), ms: 800 }
  : kind === 'later' ? { tone: kind, icon: '⏸', words: tr('Позже', 'Later'), ms: 800 }
  : null;
const allDone = () => tr('Всё разобрано, поздравляю!', 'All done, congrats!');

/** The phone's tabs (docs/mobile.md). */
type Tab = 'panel' | 'vacancy' | 'apply';

export function HirifyWindow() {
  useLang();
  const [items, setItems] = useState<Read[] | null>(null);
  const [error, setError] = useState('');
  const [at, setAt] = useState(0);
  /** Where the score's card goes: over the vacancy's top right corner (the user's decision, 2026-12-10). */
  const [scoreSlot, setScoreSlot] = useState<HTMLDivElement | null>(null);
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [skipped, setSkipped] = useState<HirifySkipped[]>([]);
  const [decided, setDecided] = useState<Decisions>({});
  const [later, setLaterState] = useState<Record<string, Later>>({});
  const [live, setLiveMap] = useState<Record<string, Application | null>>({});
  const [markError, setMarkError] = useState('');
  const started = useRef(new Set<string>());
  useWaited('queue', !items && !error && 'load', { opened: true, failed: !!error });

  useEffect(() => {
    void (async () => {
      try {
        const settings = await loadSettings();
        const none: Awaited<ReturnType<typeof hirifyQueue>> = { items: [], unread: 0, skipped: [] };
        const [queue, offers, pages, marks, laterNow] = await Promise.all([
          // Without Telegram (or Hirify) the letters are still shown.
          (settings.hirifyKey ? hirifyQueue(settings) : Promise.resolve(none)).catch((e) => {
            void logProblem('Hirify queue not read', e);
            setError(messageOf(e));
            return none;
          }),
          // An older companion has no such list: the queue is Hirify's alone.
          mailOffers(settings).then((r) => r.offers ?? []).catch((e) => (void logProblem('mail offers not read', e), [] as MailOffer[])),
          // Decided outside this window (sent, an outcome, "not mine at all"): needs nothing here.
          pagesDecided().catch((e) => (void logProblem('Hirify queue: decided vacancies not read', e), new Set<string>())),
          userMarks(),
          laterMarks(),
        ]);
        setLaterState(laterNow);
        setSkipped(queue.skipped ?? []);
        // By date: the letters among Hirify's messages.
        const all: QueueItem[] = [...queue.items, ...offers.map(mailItem)].sort((a, b) => a.at.localeCompare(b.at));
        const kept = await queueDecisions(all, pages, marks.outcomes);
        setDecided(kept);
        // Decided elsewhere meanwhile: out of the companion's list too.
        for (const i of all) if (i.mail && kept[itemKey(i)] && kept[itemKey(i)] !== 'revealed') void forgetOffer(i.mail);
        // Taken down, found last time: not shown again.
        const items = all.map((i) => (kept[itemKey(i)] === 'gone' ? { ...i, gone: true } : i));
        setItems(items);
        // Decided last time while an earlier one was not: marked now, if nothing before them is left.
        now.current = { decided: kept, items };
        void markDecided();
        const visible = items.filter((i) => kept[itemKey(i)] !== 'gone');
        // The vacancy named in the address (a reload, a copied link), else the first one not decided.
        const asked = visible.findIndex((i) => i.slug === new URLSearchParams(location.search).get('job'));
        // Never one of those read before the queue (only to go back to): else the first unread one, else the newest.
        const open = [visible.findIndex((i) => !kept[itemKey(i)] && !i.read), visible.findIndex((i) => !i.read), visible.length - 1].find((n) => n >= 0) ?? 0;
        setAt(Math.max(0, asked >= 0 ? asked : open));
      } catch (e) {
        void logProblem('Hirify queue not read', e);
        setError(messageOf(e));
      }
    })();
  }, []);

  /**
   * The companion prepares the vacancy (read and analysed, one at a time: companion/src/hirify-prepare.ts); the window asks
   * it to take this one first and shows its state until it is done, never analysing it itself. `force`: ↻, analysed again.
   */
  const analyse = useCallback(async (item: QueueItem, force = false) => {
    const key = itemKey(item);
    const set = (e: Partial<Entry>) => setEntries((x) => ({ ...x, [key]: { ...x[key]!, ...e } }));
    const url = pageOf(item);
    const loading = (step: 'page' | 'claude') => set({ state: { kind: 'loading', url, step } });
    setEntries((x) => ({ ...x, [key]: { ...x[key], state: { kind: 'loading', url, step: 'page' } } }));
    try {
      const s = await loadSettings();
      const finished = (p: Prepared | null | undefined) => p?.status === 'done' || p?.status === 'failed' || p?.status === 'gone';
      let r = force ? undefined : await hirifyItem(s, key);
      // Failed before: on the screen it is tried again (the companion does so for the item shown).
      if (!finished(r?.prepared) || r?.prepared?.status === 'failed') {
        await hirifyPrepare(s, key, force);
        let since = Date.now();
        for (;;) {
          await new Promise((ok) => setTimeout(ok, 1500));
          r = await hirifyItem(s, key);
          const p = r.prepared;
          if (p?.read) set(p.read);
          if (finished(p)) break;
          if (p?.status === 'analysing') loading('claude');
          // Not taken up, every 30 s: busy with another one (one at a time: waited for), else said — without the settings, or
          // with nothing on its way (its work stopped: the queue not read, Telegram not answering; the journal says why).
          if (Date.now() - since > 30_000 && (!p || p.status === 'waiting')) {
            since = Date.now();
            const now = await hirifyPrepared(s);
            if (!now.ready) throw withDetails(new Error(tr('У companion нет настроек расширения: откройте их и сохраните.', 'The companion has no settings of the extension: open them and save them.')), { expected: true });
            if (!Object.values(now.prepared).some((x) => x.status === 'reading' || x.status === 'analysing'))
              throw new Error(tr('Companion не готовит эту вакансию: его работа остановилась или её нет в его очереди (журнал companion). Нажмите ↻.', 'The companion is not preparing this vacancy: its work stopped, or it is not in its queue (the companion\'s journal). Press ↻.'));
          }
        }
      }
      const p = r!.prepared!;
      if (p.read) set(p.read);
      if (p.status === 'gone') return gone.current(item);
      if (p.status === 'failed' || !r!.result) throw withDetails(new Error(p.error || tr('Анализ не удался.', 'The analysis failed.')), { logged: true });
      // Made ahead: the companion gives it as new, not as a repeat of itself.
      const data = r!.result;
      set({ state: { kind: 'done', data, page: p.read!.page, link: 'ok', at: await firstShown(key) } });
      // Shown: an attribute of the analysis (its shown.json); the browser's copy gets it, and the dashboard the vacancy.
      // Only when it is on the screen: one moved past while it was being prepared is marked when the window comes back to it.
      if (r!.ahead) unshown.current.set(key, data.sessionId);
      if (current.current === key) markShown(key);
    } catch (e) {
      void logProblem('Hirify queue analysis', e);
      set({ state: { kind: 'error', message: messageOf(e) } });
    }
  }, []);
  const gone = useRef<(item: QueueItem) => void>(() => {});
  /** The key of the item on the screen. */
  const current = useRef('');
  /** Made ahead, its analysis ready and not yet on the screen: by item, its session. */
  const unshown = useRef(new Map<string, string>());
  const markShown = (key: string) => {
    const id = unshown.current.get(key);
    if (!id) return;
    unshown.current.delete(key);
    void loadSettings()
      .then((s) => markSessionShown(s, id))
      .then(() => syncMemory())
      .catch((e) => logProblem('Hirify queue: not marked shown', e));
  };

  /** The queue without the vacancies taken down. */
  const shown = (items ?? []).filter((i) => !i.gone);
  const item = shown[Math.min(at, shown.length - 1)];
  // The vacancy shown is in the address, by Hirify's own id (the slug of hirify.me/jobs/<slug>).
  useEffect(() => {
    if (item && new URLSearchParams(location.search).get('job') !== item.slug) history.replaceState(null, '', `?job=${encodeURIComponent(item.slug)}`);
  }, [item]);
  // The companion prepares the vacancy shown and the next ones: going on here moves that part of the queue.
  useEffect(() => {
    if (item) void loadSettings().then((s) => hirifyPrepare(s, itemKey(item))).catch((e) => logProblem('Hirify queue: position not sent', e));
    // The forms of the vacancies analysed ahead (lib/form-prep.ts): the background takes them in and prepares them.
    if (item) void prepareFormsNow();
  }, [item && itemKey(item)]);
  current.current = item ? itemKey(item) : '';
  useEffect(() => {
    if (item) markShown(itemKey(item));
  }, [item && itemKey(item)]);
  useEffect(() => {
    if (!item || started.current.has(itemKey(item))) return;
    started.current.add(itemKey(item));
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
        const upTo = readUpTo(all ?? [], d); // letters are passed: no message in Telegram
        if (!upTo) return;
        await markHirifyRead(await loadSettings(), upTo, all?.find((i) => i.messageId === upTo)?.title ?? '');
        setMarkError('');
        const rest = Object.fromEntries(Object.entries(now.current.decided).filter(([key]) => !messageOfKey(key) || messageOfKey(key) > upTo)) as Decisions;
        // The read ones stay in the window until it is opened again, shown as read.
        const items = now.current.items?.map((i) => (!i.mail && i.messageId <= upTo ? { ...i, read: true } : i)) ?? null;
        now.current = { decided: rest, items };
        setDecided(rest);
        setItems(items);
      }
    } catch (e) {
      void logProblem('Hirify message not marked read', e);
      setMarkError(messageOf(e));
    } finally {
      marking.current = false;
    }
  };

  /** The decision on vacancies of the queue, kept until their message is marked read. `asRead`: kept as read, whatever the window shows ("Дубль" of a vacancy sent: no outcome of its own). */
  const record = (list: QueueItem[], kind: Decision, asRead = kind === 'seen') => {
    // The reveal does not take the place of a decision made before it.
    const fresh = list.filter((i) => !(kind === 'revealed' && now.current.decided[itemKey(i)]));
    if (!fresh.length) return now.current.decided;
    if (kind !== 'revealed') for (const i of fresh) if (i.mail) void forgetOffer(i.mail);
    const next = { ...now.current.decided, ...Object.fromEntries(fresh.map((i) => [itemKey(i), kind])) };
    now.current = { ...now.current, decided: next };
    setDecided(next);
    // "Read" is the only decision of the window's own (the others are the vacancy's attributes, set by `decide`).
    if (asRead) {
      void loadSettings().then((s) => addHirifySeen(s, fresh.map(itemKey))).catch((e) => logProblem('Hirify queue: read not kept', e));
      void keepPassed(fresh.map((i) => i.slug)).catch((e) => logProblem('Hirify queue: passed not kept', e));
    }
    void markDecided();
    return next;
  };

  // Back from another tab or window, or something changed while this one is in sight ("Apply" opens the original in a new window, which hides nothing here, so focus too):
  // what is decided anywhere now needs nothing here, and the vacancy shown gets its application as it is now.
  const shownRef = useRef<State | undefined>(undefined);
  useEffect(() => {
    // `inSight`: the vacancy shown is left alone, as its being shown is such a change too (q1 no), or a mark set by mistake.
    const again = (inSight: boolean) => {
      if (document.visibilityState !== 'visible' || !now.current.items) return;
      void pagesDecided()
        .then((pages) => {
          const list = elsewhere(now.current.items ?? [], now.current.decided, pages).filter((i) => !i.read && !(inSight && itemKey(i) === current.current));
          if (list.length) record(list, 'elsewhere');
        })
        .catch((e) => logProblem('Hirify queue: decided vacancies not read', e));
      const st = shownRef.current;
      if (st?.kind !== 'done') return;
      void sentOf(analysisIds(st.data))
        .then(({ app: a }) => a && setLiveMap((m) => ({ ...m, [st.data.sessionId]: a })))
        .catch((e) => logProblem('Hirify queue: application not read again', e));
    };
    const back = () => again(false);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    const stop = onDataChanged(() => again(true));
    return () => {
      stop();
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
    };
  }, []);

  // Marked sent in the original's tab, which closed itself and brought this window back (lib/hirify-back.ts; the user's
  // request, 2026-12-10): a green flash with a tick, then on to the next vacancy not decided. When the browser's copy does not
  // have the vacancy shown sent (the original's page was not confirmed as its, or the tab moved on to another job), the
  // window asks instead (the user's decision, 2026-12-10: pessimistic, as letters): "yes" counts it read and goes on, nothing is linked.
  // So for one sent from here (Telegram, a letter, the mark), and, shorter and in its own colour, for a decision (the user's request, 2026-12-27).
  const [flash, setFlash] = useState<Flash | null>(null);
  const flashing = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The vacancy revealed, until this window goes on from it (its decision `revealed` goes once its message is marked read). */
  const [applyingTo, setApplyingTo] = useState('');
  /** Shows it, then the next vacancy not decided, unless the user has gone to another one meanwhile; after the last one, that all is done. */
  const goOn = (item: QueueItem, next: Decisions, f: Flash) => {
    setApplyingTo('');
    setFlash(f);
    clearTimeout(flashing.current);
    flashing.current = setTimeout(() => {
      setFlash(null);
      const after = shown.findIndex((i, n) => n > at && !next[itemKey(i)] && !i.read);
      if (current.current !== itemKey(item)) return;
      if (after >= 0) return setAt(after);
      if (error || undecided(now.current.items ?? [], now.current.decided).length) return;
      setFlash({ tone: 'done', icon: '🎉', words: allDone(), ms: 2500 });
      flashing.current = setTimeout(() => setFlash(null), 2500);
    }, f.ms);
  };
  const [askSent, setAskSent] = useState('');
  const flashAndGo = (item: QueueItem, kind: Decision) => {
    setAskSent('');
    // Back in focus first: `again` may have decided it already, and marked its message read. "Apply" decided it `revealed`: replaced.
    const was = now.current.decided[itemKey(item)];
    const next = (was && was !== 'revealed') || item.read ? now.current.decided : record([item], kind);
    goOn(item, next, { tone: 'sent', icon: '✓', words: tr('Отклик отправлен', 'Application sent'), ms: 1400 });
  };
  // Applied on Hirify itself from this window (lib/HirifyOriginal.tsx): marked sent there, so as one sent in the original's tab.
  const sentHere = (app: Application | null) => {
    const st = item && entries[itemKey(item)]?.state;
    if (app && st?.kind === 'done') setLiveMap((m) => ({ ...m, [st.data.sessionId]: app }));
    if (item) flashAndGo(item, 'elsewhere');
  };
  /** The panel's change of the vacancy shown: just sent from it, on to the next one. */
  const changedHere = (id: string, a: Application | null) => {
    const st = item && entries[itemKey(item)]?.state;
    const before = st?.kind === 'done' && st.data.sessionId === id ? appOf(st, live) : undefined;
    setLiveMap((m) => ({ ...m, [id]: a }));
    if (item && before !== undefined && a?.status === 'applied' && before?.status !== 'applied' && current.current === itemKey(item)) flashAndGo(item, 'elsewhere');
  };
  const sentBack = useRef<(slug: string, url: string) => Promise<void>>(async () => {});
  sentBack.current = async (slug, url) => {
    const st = item && entries[itemKey(item)]?.state;
    if (!item || item.slug !== slug || st?.kind !== 'done') return;
    const got = await sentOf(analysisIds(st.data)).catch((e) => void logProblem('Hirify queue: application not read again', e));
    if (!got) return; // not read: nothing to say
    // Marked on the very link Hirify gave for it, or that link's form (the user's decision, 2026-12-16): this vacancy, no question.
    const links = (await savedReveal(slug).catch(() => undefined))?.links ?? [];
    const onItsLink = !!url && links.some((l) => !!postingKey(l) && postingKey(l) === postingKey(url)); // job-25557.aspx and …/job-25557/apply.aspx
    if (!got.sent) return onItsLink ? flashAndGo(item, 'seen') : setAskSent(itemKey(item));
    if (got.app) setLiveMap((m) => ({ ...m, [st.data.sessionId]: got.app! }));
    flashAndGo(item, 'elsewhere');
  };
  useEffect(() => onSentBack((slug, url) => void sentBack.current(slug, url)), []);

  // Taken down: decided by itself and left out of the window; the one after it takes its place.
  gone.current = (i) => {
    // One before the vacancy shown leaves the list: the index follows, or the window would jump past one.
    const visible = now.current.items?.filter((x) => !x.gone) ?? [];
    const was = visible.findIndex((x) => itemKey(x) === itemKey(i));
    setAt((n) => (was >= 0 && was < Math.min(n, visible.length - 1) ? n - 1 : n));
    record([i], 'gone');
    const items = now.current.items?.map((x) => (itemKey(x) === itemKey(i) ? { ...x, gone: true } : x)) ?? null;
    now.current = { ...now.current, items };
    setItems(items);
  };

  const decide = (kind: Decision) => {
    if (!item || !items) return;
    const st = entries[itemKey(item)]?.state;
    // "Дубль" of a vacancy sent already: no outcome, it would close the application sent (the user's decision, 2027-01-02); the item is kept as read.
    const ofSent = kind === 'duplicate' && (!!shownVacancy?.sent || (st?.kind === 'done' && appOf(st, live)?.status === 'applied'));
    const next = record([item], kind, ofSent || kind === 'seen');
    if (kind === 'revealed') setApplyingTo(itemKey(item));
    // Shown on the dashboard and the vacancy's page too (stage "Duplicate", or "unfit").
    const page = pageOf(item);
    // The vacancy's keys, as its outcome is kept by them.
    const keys = [page, ...(st?.kind === 'done' ? analysisIds(st.data) : [])];
    if (ofSent) {
      // Put off before: "Later" counts over "read".
      void setLaterMark(keys, { title: item.title, url: page }, false).then(setLaterState).catch((e) => logProblem('Hirify later not saved', e));
      if (st?.kind === 'done' && st.link === 'ok' && linkedByDuplicate(st.data, page)) {
        const id = st.data.sessionId;
        void linkRepeat(id, page)
          .then((a) => a && setLiveMap((m) => ({ ...m, [id]: a })))
          .catch((e) => logProblem('repeat address not linked', e));
      }
    } else if (kind === 'duplicate' && st?.kind === 'done' && linkedByDuplicate(st.data, page)) {
      // A repeat from another page: that vacancy is the duplicate, and Hirify's page becomes one of its addresses.
      const id = st.data.sessionId;
      void duplicateOfRepeat(keys, id, page, st.link === 'ok')
        .then((a) => a && setLiveMap((m) => ({ ...m, [id]: a })))
        .catch((e) => logProblem('repeat not marked a duplicate', e));
    } else if (kind === 'duplicate' || kind === 'no' || kind === 'gone') {
      void setOutcome(keys, kind === 'no' ? 'notMine' : kind, true).catch((e) => logProblem('Hirify outcome not saved', e));
    }
    if (kind === 'later') {
      // An attribute of the vacancy, by its keys, as its outcome.
      void setLaterMark(keys, { title: item.title, url: page, ...(st?.kind === 'done' && { id: st.data.clientId ?? st.data.sessionId }) }, true)
        .then(setLaterState)
        .catch((e) => logProblem('Hirify later not saved', e));
    }
    const f = flashOf(kind);
    if (f) goOn(item, next, f);
  };

  // The vacancy shown, analysed and not decided here (a view is no outcome), holds the window (lib/decision.ts).
  const shownState = item ? entries[itemKey(item)]?.state : undefined;
  useWaited('analysis', shownState?.kind === 'loading' && shownState.step, { key: item && itemKey(item), failed: shownState?.kind === 'error' });
  shownRef.current = shownState;
  const outcome = item ? decided[itemKey(item)] : undefined;
  const holdIds = shownState?.kind === 'done' ? analysisIds(shownState.data) : [];
  useHold({
    ids: holdIds,
    reopen: item ? `${location.origin}${location.pathname}?job=${encodeURIComponent(item.slug)}` : location.href,
    site: false,
    active: holdIds.length > 0 && (!outcome || outcome === 'seen'),
    changed: shownState?.kind === 'done' ? live[shownState.data.sessionId] : undefined, // only the shown one decides it
  });
  // Read again for each vacancy shown and each change of its application.
  const shownApp = shownState ? appOf(shownState, live) : null;
  const stateOf = useVacancyStates(shownApp, holdIds[0]);

  /** ← →: a vacancy left once its analysis (or its error) was shown counts as read (the user's decision, 2026-12-02). */
  const go = (n: number) => {
    const state = item && entries[itemKey(item)]?.state;
    if (item && !now.current.decided[itemKey(item)] && !item.read && (state?.kind === 'done' || state?.kind === 'error')) record([item], 'seen');
    setAt(n);
  };

  // The phone (docs/mobile.md): the vacancy and the panel do not fit side by side, so they are tabs; each keeps where
  // it was read to; a new vacancy starts on «Разбор», where its buttons are, all at the top (the user's request, 2026-12-18).
  // «Отклик» (the user's request, 2026-12-18) is where one applies (./ApplyTab.tsx): made when first opened, kept after.
  // The tab chosen belongs to its vacancy: another one shown starts on «Разбор» in the same render (no effect in between).
  const shownKey = item && itemKey(item);
  const [tabOf, setTabOf] = useState<{ key?: string; tab: Tab }>({ tab: 'panel' });
  const tab = tabOf.key === shownKey ? tabOf.tab : 'panel';
  const scrolled = useRef({ panel: 0, vacancy: 0, apply: 0 });
  const [applyingKey, setApplyingKey] = useState<string>();
  /** The vacancy shown on the phone, analysed, not a letter: what «Отклик» is for. */
  const applying = ON_PHONE && !item?.mail && shownState?.kind === 'done' ? shownState : undefined;
  const openedOutside = useRef(new Set<string>());
  const outside = useSiteOutside(applying);
  const switchTab = (to: Tab) => {
    // Once for the vacancy: back on «Отклик» again it is the tab only.
    if (to === 'apply' && outside && shownKey && !openedOutside.current.has(shownKey)) {
      openedOutside.current.add(shownKey);
      window.open(outside, '_blank', 'noopener');
    }
    scrolled.current[tab] = window.scrollY;
    setTabOf({ key: shownKey, tab: to });
  };
  useLayoutEffect(() => {
    if (ON_PHONE) window.scrollTo(0, scrolled.current[tab]);
  }, [tab]);
  useLayoutEffect(() => {
    scrolled.current = { panel: 0, vacancy: 0, apply: 0 };
    // Back to a vacancy shown before: on «Разбор» again.
    setTabOf({ tab: 'panel' });
    setApplyingKey(undefined);
    if (ON_PHONE) window.scrollTo(0, 0);
  }, [shownKey]);

  // «Отклик» is made (its reveal paid) only while it is shown on a vacancy analysed; then kept for switching back.
  useEffect(() => {
    if (tab === 'apply' && applying) setApplyingKey(shownKey ?? undefined);
  }, [tab, !!applying, shownKey]);
  if (error && !items?.length) return <main className="app"><ErrorBanner message={error} /></main>;
  if (!items) return <main className="app"><p className="muted">{tr('Читаю очередь Hirify в Telegram…', 'Reading the Hirify queue in Telegram…')}</p></main>;
  if (!shown.length) return <main className="app"><p>{!error && <b>🎉 {allDone()} </b>}{tr('В очереди Hirify ничего нет: все сообщения бота прочитаны.', 'The Hirify queue is empty: every message of the bot is read.')}</p><SkippedList skipped={skipped} /><LaterList later={later} setLater={setLaterState} /></main>;

  const entry = item && entries[itemKey(item)];
  // Whether its message is read in Telegram is not shown: the read ones are just the earlier part of the queue (the user, 2026-12-08).
  const decision = item ? decided[itemKey(item)] : undefined;
  // The choice made before, highlighted on its button (the user's request, 2026-12-08): this window's, else the vacancy's
  // outcome (kept after its message is marked read and its decision dropped), else the list "Later".
  const shownVacancy = entry?.state.kind === 'done' ? stateOf(entry.state.data.sessionId, entry.state.data.clientId) : undefined;
  const chosen: Decision | undefined = decision === 'duplicate' || decision === 'no' || decision === 'later' || decision === 'gone' ? decision
    : shownVacancy?.resolution === 'duplicate' ? 'duplicate' : shownVacancy?.resolution === 'notMine' ? 'no' : shownVacancy?.resolution === 'gone' ? 'gone'
    : item && later[canonicalUrl(pageOf(item))] ? 'later' : undefined;
  // Its likely next step pulses, while no button's choice is made here (lib/likely.ts; in Hirify's archive "Снята").
  // A reveal, a view or a sending elsewhere is none (after a reload of the window they come back as decisions). Sent since it
  // was shown (back from the original's page): `next`, "Следующая" pulses (the user, 2026-12-09).
  const likely = !chosen && entry?.state.kind === 'done' ? likelyAction(entry.state.data, shownVacancy, appOf(entry.state, live), entry.state.at, entry.archived) : null;
  const left = undecided(shown, decided).length;
  /** Earlier vacancies not decided (of its own message too): until they are, this one's message is not marked read. */
  const waiting = item?.mail ? 0 : undecided(items, decided).filter((i) => !i.mail && i.messageId <= (item?.messageId ?? 0) && i !== item).length;
  /** What a decision does to it, for the buttons' tooltips. */
  const then = item?.read ? tr('отметить и к следующей (в Telegram ничего не меняется)', 'mark it and go on (nothing changes in Telegram)')
    : item?.mail ? tr('убрать из очереди и перейти к следующей (в Gmail ничего не меняется)', 'out of the queue, on to the next one (nothing changes in Gmail)')
    : tr('пометить прочитанным в Telegram и перейти к следующей', 'mark it read in Telegram and go to the next one');
  /** A decision's button: ✓ in the icon's place once it is made, as on the vacancy's page. */
  const choice = (d: Decision, icon: string, text: string, title: string) => (
    <button className={likely === (d === 'no' ? 'notMine' : d) ? 'pulse' : undefined} aria-pressed={chosen === d} onClick={() => void decide(d)} title={title}>{chosen === d ? '✓' : icon} {text}</button>
  );
  const label = (d: Decision) =>
    d === 'gone' ? tr('снята с Hirify', 'taken down from Hirify') : d === 'duplicate' ? tr('⧉ дубль: уже подавался', '⧉ duplicate: applied already') : d === 'seen' ? tr('👁 прочитана', '👁 read') :
    d === 'no' ? tr('✕ не моё', '✕ not mine') : d === 'later' ? tr('⏸ позже', '⏸ later') : d === 'revealed' ? tr('↗ раскрыта', '↗ revealed') : tr('✓ решена вне окна', '✓ decided elsewhere');

  // Sent (the vacancy's state decides; the application only gives the date): said at the top, plainly, over any decision's
  // label and the message's date (the user's request, 2026-12-17); a mark still waiting has no date yet.
  const sentAt = entry?.state.kind === 'done' && appOf(entry.state, live)?.appliedAt;
  const stamp = shownVacancy?.sent
    ? <b className="hirify-sent">📨 {tr('Отклик отправлен', 'Application sent')}{sentAt && ` ${fmtDate(sentAt)}`}</b>
    : <span className="muted small">{fmtDate(item!.at)}</span>;

  return (
    <div className={`hirify-page${ON_PHONE ? ` phone show-${tab}` : ''}`}>
      {ON_PHONE && (
        <nav className="phone-tabs">
          <button aria-pressed={tab === 'panel'} onClick={() => switchTab('panel')}>{tr('Разбор', 'Analysis')}</button>
          <button aria-pressed={tab === 'vacancy'} onClick={() => switchTab('vacancy')}>{tr('Вакансия', 'Vacancy')}</button>
          <button aria-pressed={tab === 'apply'} className={likely === 'apply' && tab !== 'apply' ? 'pulse' : undefined} onClick={() => switchTab('apply')}>{tr('Отклик', 'Apply')}</button>
        </nav>
      )}
      {flash && (
        <div key={flash.tone} className={`sent-flash ${flash.tone}`} style={{ '--ms': `${flash.ms}ms` } as CSSProperties} role="status">
          <div className="sent-tick">{flash.icon}</div>
          <div className="sent-words">{flash.words}</div>
        </div>
      )}
      {/* The score's card goes here: over the vacancy's top right corner (the user's decision, 2026-12-10); on the phone under the tabs (docs/mobile.md). */}
      <div ref={setScoreSlot} className="score-slot" />
      <article className="hirify-vacancy">
        {item?.mail ? (
          <LetterView o={item.mail} text={entry?.page?.description ?? item.mail.text} result={entry?.state.kind === 'done' ? entry.state.data.result : undefined} />
        ) : entry?.vacancy ? (
          <VacancyView v={entry.vacancy} text={entry.page?.description ?? ''} original={!!entry.original} slug={item!.slug} result={entry.state.kind === 'done' ? entry.state.data.result : undefined} />
        ) : entry?.page ? (
          // The API does not give it: Hirify's own page, as on the site.
          <iframe className="hirify-frame" src={hirifyPage(item!.slug)} title={item!.title} />
        ) : (
          <>
            <h1>{item?.title}</h1>
            <a href={hirifyPage(item!.slug)} target="_blank" rel="noreferrer">{tr('Открыть на hirify.me', 'Open on hirify.me')}</a>
          </>
        )}
      </article>
      {ON_PHONE && (
        <section className="hirify-apply app">
          {item?.mail ? (
            <p className="muted">{tr('Письмо: откликаются ответом на него.', 'A letter: one applies by answering it.')}</p>
          ) : entry?.state.kind !== 'done' ? (
            <p className="muted">{tr('Отклик — когда вакансия разобрана.', 'Applying comes once the vacancy is analysed.')}</p>
          ) : applyingKey === shownKey && (
            <ApplyTab
              key={entry.state.data.clientId ?? entry.state.data.sessionId}
              d={entry.state.data}
              page={entry.state.page}
              app={shownApp}
              onRevealed={() => void decide('revealed')}
              setLive={(id, a) => setLiveMap((m) => ({ ...m, [id]: a }))}
              onSent={sentHere}
            />
          )}
        </section>
      )}
      <aside className="app">
        <div className="row hirify-nav">
          <button disabled={at === 0} aria-label={tr('Предыдущая', 'Previous')} onClick={() => go(Math.min(at, shown.length - 1) - 1)}>←{!ON_PHONE && ` ${tr('Предыдущая', 'Previous')}`}</button>
          <span className="muted">{ON_PHONE
            // Short: what is left first, so that a narrow screen cuts the rest.
            ? tr(`осталось ${left} · ${shown.indexOf(item!) + 1}/${shown.length}`, `left ${left} · ${shown.indexOf(item!) + 1}/${shown.length}`)
            : tr(`${shown.indexOf(item!) + 1} из ${shown.length} · не разобрано: ${left}`, `${shown.indexOf(item!) + 1} of ${shown.length} · left: ${left}`)}</span>
          <button className={likely === 'next' && at < shown.length - 1 ? 'pulse' : undefined} disabled={at >= shown.length - 1} aria-label={tr('Следующая', 'Next')} onClick={() => go(Math.min(at, shown.length - 1) + 1)}>{!ON_PHONE && `${tr('Следующая', 'Next')} `}→</button>
        </div>
        <div className="row hirify-nav hirify-actions">
          {/* A choice on a button is said by its highlight; a reveal by the contacts shown beside "Apply". */}
          {decision ? (
            <span>
              {!shownVacancy?.sent && decision !== chosen && decision !== 'revealed' ? label(decision) : stamp}
              {waiting > 0 && !item?.read && <span className="muted small"> · {tr(`в Telegram пометится, когда решите ещё ${waiting}: из этого сообщения бота и более ранних (сообщение помечается целиком)`, `marked read in Telegram once ${waiting} more are decided: of this bot message and earlier ones (a message is marked as a whole)`)}</span>}
            </span>
          ) : <span>{stamp}</span>}
          {item && !item.mail && <HirifySite url={hirifyPage(item.slug)} />}
          {!ON_PHONE && !item?.mail && entry?.state.kind === 'done' && entry.state.data.source?.status !== 'found' && (
            <HirifyOriginal key={entry.state.data.clientId ?? entry.state.data.sessionId} d={entry.state.data} page={entry.state.page} onRevealed={() => void decide('revealed')} onSent={sentHere} inRow inPlace pulse={likely === 'apply'} />
          )}
          <span>
            {choice('duplicate', '⧉', tr('Дубль', 'Duplicate'), `${tr('Уже подавался на неё', 'Applied to it already')}: ${then}`)}{' '}
            {choice('no', '✕', tr('Не моё', 'Not mine'), `${tr('Не подходит', 'Not a fit')}: ${then}`)}{' '}
            {((entry?.archived && entry.state.kind !== 'loading') || chosen === 'gone') && <>{choice('gone', '🪦', tr('Снята', 'Taken down'), `${entry?.archived ? tr('Вакансия закрыта (в архиве Hirify)', 'The vacancy is closed (in Hirify\'s archive)') : tr('Вакансия закрыта', 'The vacancy is closed')}: ${then}`)}{' '}</>}
            {choice('later', '⏸', tr('Позже', 'Later'), item?.mail || item?.read ? tr('В список «Отложенные» и к следующей', 'To the "Later" list and on to the next one') : tr('В список «Отложенные» и к следующей; в Telegram пометить прочитанным', 'To the "Later" list and on to the next one; marked read in Telegram'))}
          </span>
        </div>
        {item && askSent === itemKey(item) && (
          <div className="banner warn">
            {tr('Отклик отправлен на эту вакансию? Не подтверждено, что во вкладке отмечена именно она.', 'Was the application sent to this vacancy? It is not confirmed that the tab marked this one.')}{' '}
            <button onClick={() => flashAndGo(item, 'seen')}>✓ {tr('Да, к следующей', 'Yes, next one')}</button>{' '}
            <button onClick={() => setAskSent('')}>{tr('Нет', 'No')}</button>
          </div>
        )}
        {/* Applying is under way after a reveal: not done until it is sent or passed, here or elsewhere. */}
        {!left && !error && (applyingTo !== shownKey || shownVacancy?.sent || shownVacancy?.resolution) && <div className="banner source">🎉 {allDone()}</div>}
        {error && <ErrorBanner small message={`${tr('Очередь Hirify не прочитана, показаны только письма', 'The Hirify queue was not read, only the letters are shown')}: ${error}`} />}
        {markError && <ErrorBanner small message={`${tr('Telegram не пометил прочитанным', 'Telegram did not mark it read')}: ${markError}`} />}
        {entry && (
          <Analysis
            state={entry.state}
            onForce={() => void analyse(item!, true)}
            live={live}
            setLive={changedHere}
            stateOf={stateOf}
            noOriginal
            archived={entry.archived}
            scoreSlot={scoreSlot}
          />
        )}
        {entry?.state.kind === 'error' && (
          <p className="small">
            <a href="#" title={tr('Проанализировать заново: новый платный вызов', 'Analyse again: a new paid call')} onClick={(e) => (e.preventDefault(), void analyse(item!, true))}>↻ {tr('Проанализировать заново', 'Analyse again')}</a>
          </p>
        )}
        <SkippedList skipped={skipped} />
        <LaterList later={later} setLater={setLaterState} />
      </aside>
    </div>
  );
}

/** The bot's unread messages without a vacancy, whole: one the code missed is seen. */
function SkippedList({ skipped }: { skipped: HirifySkipped[] }) {
  if (!skipped.length) return null;
  return (
    <details className="small">
      <summary className="muted">{tr(`Сообщения бота без вакансий: ${skipped.length}`, `The bot's messages without a vacancy: ${skipped.length}`)}</summary>
      {skipped.map((m) => (
        <div key={m.messageId}>
          <div className="muted">{fmtDate(m.at)}</div>
          <p style={{ whiteSpace: 'pre-wrap' }}>{m.text}</p>
        </div>
      ))}
    </details>
  );
}

/** `gone`: taken down from Hirify, not shown. */
type Read = QueueItem & { gone?: boolean };

/** A letter decided: out of the companion's list (a failure only means it is offered again next time). */
const forgetOffer = async (o: MailOffer) =>
  decideMailOffer(await loadSettings(), o.threadId).catch((e) => logProblem('mail offer not marked decided', e));

/** A letter offering a job: who wrote it, its subject, and its text with the analysis's quotes marked (as Hirify's). */
function LetterView({ o, text, result }: { o: MailOffer; text: string; result?: AnalysisResult }) {
  return (
    <>
      <h1>{o.subject}</h1>
      <div className="company">✉ {o.from}</div>
      <p className="muted small">
        {fmtDate(o.at)} · <a href={o.url} target="_blank" rel="noreferrer">{tr('Открыть в Gmail', 'Open in Gmail')}</a>
      </p>
      <Highlighted text={text} result={result} />
    </>
  );
}

/** The text with the analysis's quotes marked: red against the vacancy, green for it. */
function Highlighted({ text, result }: { text: string; result?: AnalysisResult }) {
  const pieces = useMemo(() => highlight(text, result ? quotesOf(result) : []), [text, result]);
  return <div className="text">{pieces.map((p, i) => (p.tone ? <mark key={i} className={p.tone}>{p.text}</mark> : p.text))}</div>;
}

/**
 * The vacancy as Hirify shows it, from its API.
 * `text`: the description as the model got it (the employer's own when `original`), so that its quotes are found in it.
 * From Hirify: the facts it took out of the text, the skills, the salary against its market, and its retelling (folded).
 */
function VacancyView({ v, text, original, slug, result }: { v: HirifyVacancy; text: string; original: boolean; slug: string; result?: AnalysisResult }) {
  const en = locale().startsWith('en');
  const names = (list?: { name?: string; name_en?: string }[]) => (list ?? []).map((x) => (en ? x.name_en || x.name : x.name || x.name_en)).filter(Boolean).join(', ');
  const num = (n: number) => n.toLocaleString(locale());
  const [min, max] = [v.salary?.min, v.salary?.max];
  const salary = min || max ? `${min && max ? `${num(min)} – ${num(max)}` : min ? `${tr('от', 'from')} ${num(min)}` : `${tr('до', 'up to')} ${num(max!)}`} ${v.salary?.currency ?? ''}`.trim() : '';
  const m = v.salary_stats?.primary;
  const period = m?.period === 'year' ? tr('в год', 'a year') : m?.period === 'month' ? tr('в месяц', 'a month') : '';
  const market = m?.sufficient && m.median ? `${tr('медиана рынка', 'market median')} ${num(m.median)} ${m.currency ?? ''} ${period}${m.p25 && m.p75 ? ` (${num(m.p25)} – ${num(m.p75)})` : ''}`.replace(/\s+/g, ' ').trim() : '';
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
      {salary && <div className="salary">{salary}{market && <span className="muted small"> · {market}</span>}</div>}
      <div className="facts">{facts.join(' · ')}</div>
      {!!v.skills?.length && <div className="skills">{v.skills.map((s) => <span key={s} className="chip">{s}</span>)}</div>}
      {original && v.description && (
        <details className="retelling">
          <summary>{tr('Пересказ Hirify', 'Hirify\'s retelling')}</summary>
          <div className="text">{v.description}</div>
        </details>
      )}
      <div className="muted small source">{original ? tr('Текст работодателя', 'The employer\'s text') : tr('Пересказ Hirify: текста работодателя у Hirify нет', 'Hirify\'s retelling: Hirify has no text of the employer')}</div>
      <Highlighted text={text} result={result} />
      <p className="muted small">
        {v.created_at && `${tr('Опубликована', 'Published')} ${fmtDate(v.created_at)} · `}
        <a href={hirifyPage(slug)} target="_blank" rel="noreferrer">{tr('Открыть на hirify.me', 'Open on hirify.me')}</a>
      </p>
    </>
  );
}

/**
 * The vacancies put off ("Later": their attribute), one line each, by the page they were put off with; named by the analysis
 * (the bot's message may begin with "A new source company appeared"), else by the title kept with the mark (the message's first line, a letter's subject).
 */
function LaterList({ later, setLater }: { later: Record<string, Later>; setLater: (l: Record<string, Later>) => void }) {
  const list = [...new Map(Object.values(later).map((l) => [l.url, l])).values()].sort((a, b) => a.at.localeCompare(b.at));
  const [names, setNames] = useState<Record<string, string>>({});
  const ids = list.flatMap((l) => l.id ?? []).join(' ');
  useEffect(() => {
    for (const id of ids.split(' ').filter((x) => x && !names[x]))
      void rememberedVacancy(id).then(
        (v) => v?.title && setNames((n) => ({ ...n, [id]: [v.title, v.company].filter(Boolean).join(' · ') })),
        (e) => logProblem('Hirify later not named', e),
      );
  }, [ids]);
  if (!list.length) return null;
  const forget = (l: Later) => void setLaterMark([l.url], l, false).then(setLater).catch((e) => logProblem('Hirify later not taken away', e));
  return (
    <details className="card small">
      <summary>{tr(`Отложенные: ${list.length}`, `Later: ${list.length}`)}</summary>
      {list.map((l) => (
        <div key={l.url} className="row">
          <a href={l.url} target="_blank" rel="noreferrer">{(l.id && names[l.id]) || l.title}</a>
          {l.id && <ApplicationLink id={l.id}>{tr('разбор', 'analysis')}</ApplicationLink>}
          <button className="linklike" title={tr('Убрать из списка', 'Remove from the list')} onClick={() => forget(l)}>✕</button>
        </div>
      ))}
    </details>
  );
}
