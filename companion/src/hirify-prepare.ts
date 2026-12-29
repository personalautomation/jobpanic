// The Hirify queue prepared ahead by the companion (the user's decisions, 2026-12-09): the vacancy the window shows and
// the next AHEAD ones not decided are read and analysed, one at a time, so the window shows each one ready; going on in
// the window moves that part of the queue (`cursor`), filled again in batches: once AHEAD_LOW or fewer are ready ahead.
// Not the whole queue: the prompt may change meanwhile. Each is done
// once: done or taken down, it is not done again by itself; a failed one of these is tried again by the timer, up to
// RETRIES times in all (a slow network or Hirify; the user's request, 2026-12-29), and whenever the window shows it;
// an analysis made here (`ahead` in its meta) whose prompt is not the one of now (`prompt`) is made again for every vacancy not decided yet. Nothing is decided by it: the vacancy
// stays unread in Telegram and in the queue, and its analysis is no repeat of itself and stays off the dashboard until
// the window has shown it (`shown.json` of session-docs.ts). The master copy is the database (store.ts: an item a row,
// the window's decisions a document) and the sessions.
import { AHEAD, AHEAD_LOW, type AheadStatus, type Decisions, type HirifyDecisions, type Prepared, type QueueItem, decisionsOf, itemKey, letterPage, mailItem } from '../../shared/hirify.ts';
import { HirifyGone, readHirifyVacancy } from './hirify-vacancy.ts';
import { inLang } from './lang.ts';
import { tr } from '../../shared/i18n.ts';
import { mailOffers } from './mail-state.ts';
import { readRules } from './prompt.ts';
import { useUserConfig } from './user-config.ts';
import { promptPrintOf } from './prompt-print.ts';
import { type SavedSettings, savedSettings } from './saved-settings.ts';
import { hirifyQueue, telegramSetUp } from './telegram.ts';
import { masterCvDirOf, rootDirOf, sessionsDirOf } from './routes/common.ts';
import { analyzeVacancy } from './routes/analysis.ts';
import { savedSessions } from './vacancy-match.ts';
import { listApplications } from './applications.ts';
import { vacancyKey } from '../../shared/urls.ts';
import { isRevealed } from './telegram-send.ts';
import { userMarks } from './user-marks.ts';
import { messageOf } from '../../shared/problems.ts';
import { put, readDoc, store, write, writeDoc } from './store.ts';

const DECISIONS = 'hirify-decisions';
export const readDecisions = (): HirifyDecisions => ({ seen: [], ...readDoc<Partial<HirifyDecisions>>(DECISIONS) });
export const writeDecisions = (d: HirifyDecisions) => writeDoc(DECISIONS, d);
export const readPrepared = (): Record<string, Prepared> =>
  Object.fromEntries((store().prepare('SELECT key, body FROM hirify_item').all() as { key: string; body: string }[]).map((r) => [r.key, JSON.parse(r.body)]));
const putPrepared = (key: string, p: Prepared) =>
  put('hirify_item', { key, body: JSON.stringify(p) });
function update(key: string, p: Partial<Prepared> & Pick<Prepared, 'messageId' | 'slug'>): void {
  write(() => {
    const row = store().prepare('SELECT body FROM hirify_item WHERE key = ?').get(key) as { body: string } | undefined;
    putPrepared(key, { ...({ status: 'waiting' } as const), ...(row && JSON.parse(row.body)), ...p });
  });
}

/** The queue as the window has it: Hirify's vacancies and the letters, by date. */
async function queueOf(s: SavedSettings): Promise<QueueItem[]> {
  const hirify = s.hirifyKey && telegramSetUp() ? (await hirifyQueue()).items : [];
  rootDirOf(s); // the database's root
  return [...hirify, ...mailOffers().map(mailItem)].sort((a, b) => a.at.localeCompare(b.at));
}


/**
 * The decisions of the items, from the vacancies' attributes as the companion has them (`decisionsOf`): the window's "read",
 * the outcomes and "Later" of vacancies without a folder (user-marks.ts), the reveal (hirify.json of
 * the analysis), taken down, and a page of any folder (it was sent, set an outcome or opened a resume: decided here, even
 * though the extension may count it not decided; then the window shows it, prepared when it is on the screen).
 */
function decidedNow(s: SavedSettings, items: QueueItem[], prepared: Record<string, Prepared>, pages: Set<string>): Decisions {
  rootDirOf(s); // the database's root
  const { outcomes, later } = userMarks();
  const revealed = new Set(items.filter((i) => {
    const id = prepared[itemKey(i)]?.sessionId;
    return !!id && isRevealed(sessionsDirOf(s), id);
  }).map(itemKey));
  const gone = new Set(items.filter((i) => prepared[itemKey(i)]?.status === 'gone').map(itemKey));
  return decisionsOf(items, { seen: new Set(readDecisions().seen), outcomes, later, revealed, gone, pages });
}

const isOpen = (decided: Decisions) => (i: QueueItem) => !i.read && !decided[itemKey(i)];
/** Never done, or to do again. */
const isNew = (p: Prepared | undefined) => !p || p.status === 'waiting';

const RETRIES = 4;
/** Failed a while ago and not too often: worth another try by itself. */
const isRetry = (p: Prepared | undefined) => p?.status === 'failed' && (p.tries ?? 0) < RETRIES && Date.now() - Date.parse(p.failedAt ?? '1970-01-01') > 10 * 60_000;

/** The item the window shows and the next AHEAD ones not decided. */
function nearOf(items: QueueItem[], d: { decided: Decisions; cursor?: string }): { shown?: QueueItem; next: QueueItem[] } {
  const open = isOpen(d.decided);
  // Without a cursor (the window not opened since the start) or one that left the queue: from the first one open, as the
  // window opens (never the messages read before, shown first only to go back to).
  const cursor = items.findIndex((i) => itemKey(i) === d.cursor);
  const at = cursor >= 0 ? cursor : items.findIndex(open);
  const shown = cursor >= 0 ? items[at] : undefined;
  return { shown, next: at < 0 ? [] : items.slice(at).filter((i) => i !== shown && open(i)).slice(0, AHEAD) };
}

/**
 * What to work on, in order: the item shown and the next AHEAD ones not decided (never done, asked again, or failed a while ago), then
 * every item not decided whose analysis made here has another prompt than now. The next ones never done only as a batch:
 * once AHEAD_LOW or fewer are ready ahead, or while a batch begun is not finished (`batch.on`, kept by the caller).
 */
export function plan(items: QueueItem[], d: { decided: Decisions; cursor?: string }, prepared: Record<string, Prepared>, stale: (p: Prepared | undefined) => boolean, forced: Set<string>, batch: { on: boolean }): QueueItem[] {
  const open = isOpen(d.decided);
  const { shown, next } = nearOf(items, d);
  // How many are ready one after another from the one shown (a failed one counts: `isRetry`); -1: all.
  const ready = next.findIndex((i) => isNew(prepared[itemKey(i)]));
  batch.on = ready >= 0 && (batch.on || ready <= AHEAD_LOW);
  const near = [...(shown ? [shown] : []), ...next];
  // The one shown is prepared even when read or decided (it is on the screen); analysed again for a new prompt only when not decided, or when that analysis had failed.
  const needs = (i: QueueItem) => {
    const p = prepared[itemKey(i)];
    return forced.has(itemKey(i)) || (isNew(p) && (i === shown || batch.on)) || (open(i) && isRetry(p)) || (open(i) && stale(p));
  };
  const later = items.filter((i) => open(i) && !near.includes(i) && stale(prepared[itemKey(i)]));
  return [...near.filter(needs), ...later];
}

/**
 * Analysed again, what Hirify gave kept: ↻ in the window, or a failed item the window shows. The window and this queue
 * are kept simple (the user's decision, 2026-12-09): an extra paid analysis now and then (a failed item shown again while
 * a run goes on, a moment's gap read as "stopped") is accepted; such corner cases are not fixed.
 */
function requeue(key: string): void {
  const p = readPrepared()[key];
  if (p && p.status !== 'reading' && p.status !== 'analysing') update(key, { messageId: p.messageId, slug: p.slug, status: 'waiting', error: undefined });
}

/** One item: read, then analysed (a repeat of an earlier analysis costs nothing; `again`: never a repeat). */
async function prepare(s: SavedSettings, i: QueueItem, again: boolean): Promise<void> {
  rootDirOf(s); // the database's root
  const key = itemKey(i);
  const tag = { messageId: i.messageId, slug: i.slug };
  let hopeless = false;
  try {
    let read = readPrepared()[key]?.read;
    if (!read) {
      update(key, { ...tag, status: 'reading', error: undefined });
      read = i.mail ? { page: letterPage(i.mail) } : await readHirifyVacancy(s.hirifyKey, i.slug);
    }
    // Said here, not where it is read: an item kept from before it was said is analysed too. Kept so for the window and what it opens.
    if (!i.mail) read = { ...read, page: { ...read.page, source: 'hirify' } };
    update(key, { ...tag, status: 'analysing', read, error: undefined });
    const { status, body } = await analyzeVacancy(read.page, s, { force: again, ahead: true });
    hopeless = status === 400; // the text is too short, and it is kept
    if (body.error || !body.sessionId) throw new Error(body.error ?? tr('Анализ не сохранился.', 'The analysis was not saved.'));
    update(key, { ...tag, status: 'done', sessionId: body.sessionId, tries: undefined, failedAt: undefined, again: undefined });
  } catch (e) {
    if (e instanceof HirifyGone) return update(key, { ...tag, status: 'gone' });
    // Only its kind in the journal: an analysis's error can quote the page or the model (its cause is in the session's error.txt).
    console.warn(`hirify prepare ${key}: failed (${(e as Error)?.name ?? 'error'})`);
    update(key, { ...tag, status: 'failed', error: messageOf(e), tries: hopeless ? RETRIES : (readPrepared()[key]?.tries ?? 0) + 1, failedAt: new Date().toISOString(), again });
  }
}

/** The work on its way: one at a time. */
let running: Promise<void> | undefined;
/** Asked to be analysed again (↻). */
const forced = new Set<string>();
/** The queue as last read, and why it could not be: for the settings page. */
let lastQueue: { at: string; items: QueueItem[] } | undefined;
let lastError: AheadStatus['error'];
async function readQueue(s: SavedSettings): Promise<QueueItem[]> {
  try {
    const items = await queueOf(s);
    lastQueue = { at: new Date().toISOString(), items };
    lastError = undefined;
    return items;
  } catch (e) {
    lastError = { at: new Date().toISOString(), text: messageOf(e) };
    throw e;
  }
}

/** The state shown on the settings page, from the queue as last read (asks neither Telegram nor Hirify). */
export function aheadStatus(): AheadStatus {
  const s = savedSettings();
  const base = { settings: !!s, hirifyKey: !!s?.hirifyKey, telegram: telegramSetUp(), readAt: lastQueue?.at, error: lastError };
  if (!s || !lastQueue) return { ...base, open: 0, ready: 0, next: 0, failed: 0 };
  rootDirOf(s); // the database's root
  const { items } = lastQueue;
  const prepared = readPrepared();
  const decided = decidedNow(s, items, prepared, folderPages(rootDirOf(s)));
  const { next } = nearOf(items, { decided, cursor: readDecisions().cursor });
  const open = items.filter(isOpen(decided));
  const statusOf = (i: QueueItem) => prepared[itemKey(i)]?.status;
  const now = running && items.find((i) => statusOf(i) === 'reading' || statusOf(i) === 'analysing');
  return {
    ...base,
    ...(now && { now: { title: now.title, status: statusOf(now) as 'reading' | 'analysing' } }),
    open: open.length, ready: next.filter((i) => statusOf(i) === 'done').length, next: next.length,
    failed: open.filter((i) => statusOf(i) === 'failed').length,
  };
}

/** The pages of the folders (one with a linked letter only, `noFolder`, is still to be decided); a list's address finds none. */
const folderPages = (rootDir: string) =>
  new Set(listApplications(rootDir).filter(({ app }) => !app.noFolder || app.status === 'applied' || app.outcome).flatMap(({ app }) => app.urls.map(vacancyKey)).filter(Boolean));

/** Moved meanwhile: the plan is made again after the item on its way. */
let moved = false;

/**
 * The window shows `key` (the cursor; `force`: ↻, analysed again): it and the next ones are prepared, one at a time.
 * Without a key (the start, the timer, new settings): what the cursor names, and what the prompt made stale.
 */
export function prepareHirify(key?: string, force = false): Promise<void> {
  const s = savedSettings();
  if (s && key) {
    rootDirOf(s); // the database's root
    writeDecisions({ ...readDecisions(), cursor: key });
    if (force) {
      forced.add(key);
      requeue(key);
    } else if (readPrepared()[key]?.status === 'failed') requeue(key); // on the screen: tried again (once a run), as a repeat if it can be, unless it was being made again
  }
  moved = true;
  if (running) return running;
  running = run()
    .catch((e) => console.warn(`hirify prepare: ${(e as Error)?.name ?? 'error'}`))
    .finally(() => {
      running = undefined;
    });
  return running;
}

async function run(): Promise<void> {
  const s = savedSettings();
  if (!s) return;
  await inLang(s.uiLanguage, async () => {
    const rootDir = rootDirOf(s);
    // Cut off with the process before (one at a time here): to do again.
    const before = readPrepared();
    for (const [k, p] of Object.entries(before)) if (p.status === 'reading' || p.status === 'analysing') putPrepared(k, { ...p, status: 'waiting' });
    let items = await readQueue(s);
    const keys = new Set(items.map(itemKey));
    // Out of the queue: forgotten (its analysis stays a session: shown or not, it is the vacancy's).
    write(() => Object.keys(before).filter((k) => !keys.has(k)).forEach((k) => store().prepare('DELETE FROM hirify_item WHERE key = ?').run(k)));
    const d = readDecisions();
    writeDecisions({ ...d, seen: d.seen.filter((k) => keys.has(k)) }); // a letter decided is out of the queue: its "read" too
    const tried = new Set<string>();
    const batch = { on: false };
    let pages = new Set<string>(); // once a run and when the window moved; read on the first pass: `moved` is set by every start
    for (;;) {
      if (moved) {
        moved = false;
        pages = folderPages(rootDir);
        const d = readDecisions();
        if (d.cursor && !items.some((i) => itemKey(i) === d.cursor)) items = await readQueue(s); // new since it was read
      }
      useUserConfig(s); // works outside a request
      const prompt = promptPrintOf(await readRules(masterCvDirOf(s)), s.uiLanguage);
      // The analyses made here, by id: their prompt's fingerprint.
      const ahead = new Map(savedSessions(sessionsDirOf(s)).filter((x) => x.ahead).map((x) => [x.id, x.prompt]));
      const stale = (p: Prepared | undefined) => {
        const was = p?.status === 'done' && p.sessionId ? ahead.get(p.sessionId) : undefined;
        return was !== undefined && was !== prompt;
      };
      const now = readPrepared();
      const next = plan(items, { cursor: readDecisions().cursor, decided: decidedNow(s, items, now, pages) }, now, stale, forced, batch).find((i) => !tried.has(itemKey(i)) || forced.has(itemKey(i)));
      if (!next) return;
      const k = itemKey(next);
      tried.add(k); // once per run: a failure of the model does not loop
      await prepare(s, next, forced.delete(k) || stale(now[k]) || !!now[k]?.again);
    }
  });
}

/** At the start (a minute after it) and every 15 minutes: the part the cursor names, and what a new prompt made stale. */
export function startPreparing(): void {
  setTimeout(() => void prepareHirify(), 60_000).unref();
  setInterval(() => void prepareHirify(), 15 * 60_000).unref();
}
