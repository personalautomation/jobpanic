// The Hirify queue prepared ahead by the companion (the user's decisions, 2026-12-09): the vacancy the window shows and
// the next AHEAD ones not decided are read and analysed, one at a time, so the window shows each one ready; going on in
// the window moves that part of the queue (`cursor`). Not the whole queue: the prompt may change meanwhile. Each is done
// once: done, failed or taken down, it is not done again by itself (a failed one is tried again when the window shows it);
// an analysis made here (`ahead` in its meta.json) whose prompt
// is not the one of now (`prompt`) is made again for every vacancy not decided yet. Nothing is decided by it: the vacancy
// stays unread in Telegram and in the queue, and its analysis is no repeat of itself and stays off the dashboard until
// the window has shown it (shown.json). The master copy is the database (store.ts: an item a row, the window's decisions a
// document; <root>\hirify\*.json before it, read in at the start) and the sessions.
import fs from 'node:fs';
import path from 'node:path';
import { AHEAD, type Decisions, type HirifyDecisions, type Prepared, type QueueItem, decisionsOf, itemKey, letterPage, mailItem } from '../../shared/hirify.ts';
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
import { isMissing, savedSessions } from './vacancy-match.ts';
import { listApplications } from './applications.ts';
import { canonicalUrl } from '../../shared/urls.ts';
import { isRevealed } from './telegram-send.ts';
import { syncUserMarks } from './user-marks.ts';
import { messageOf } from '../../shared/problems.ts';
import { readDoc, store, write, writeDoc } from './store.ts';

// `rootDir`: the root they belong to (its <root>\hirify\ of before the database).
const DECISIONS = 'hirify-decisions';
export const readDecisions = (_rootDir?: string): HirifyDecisions => ({ seen: [], ...readDoc<Partial<HirifyDecisions>>(DECISIONS) });
export const writeDecisions = (_rootDir: string, d: HirifyDecisions) => writeDoc(DECISIONS, d);
export const readPrepared = (_rootDir?: string): Record<string, Prepared> =>
  Object.fromEntries((store().prepare('SELECT key, body FROM hirify_item').all() as { key: string; body: string }[]).map((r) => [r.key, JSON.parse(r.body)]));
const putPrepared = (key: string, p: Prepared) =>
  write(() => store().prepare('INSERT INTO hirify_item (key, body) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET body = excluded.body').run(key, JSON.stringify(p)));
function update(_rootDir: string, key: string, p: Partial<Prepared> & Pick<Prepared, 'messageId' | 'slug'>): void {
  write(() => {
    const row = store().prepare('SELECT body FROM hirify_item WHERE key = ?').get(key) as { body: string } | undefined;
    putPrepared(key, { ...({ status: 'waiting' } as const), ...(row && JSON.parse(row.body)), ...p });
  });
}

/** At the start: <root>\hirify\prepared.json and decisions.json of before the database read in and removed. */
export function importHirify(rootDir: string): void {
  const read = (name: string) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(rootDir, 'hirify', name), 'utf8'));
    } catch (e) {
      if (!isMissing(e)) console.warn(`hirify/${name} not read in: ${(e as Error)?.name ?? 'error'}`);
      return undefined;
    }
  };
  const prepared = read('prepared.json') as Record<string, Prepared> | undefined;
  const decisions = read('decisions.json') as HirifyDecisions | undefined;
  write(() => {
    for (const [key, p] of Object.entries(prepared ?? {})) putPrepared(key, p);
    if (decisions) writeDecisions(rootDir, decisions);
  });
  if (prepared) fs.rmSync(path.join(rootDir, 'hirify', 'prepared.json'));
  if (decisions) fs.rmSync(path.join(rootDir, 'hirify', 'decisions.json'));
}

/** The queue as the window has it: Hirify's vacancies and the letters, by date. */
async function queueOf(s: SavedSettings): Promise<QueueItem[]> {
  const hirify = s.hirifyKey && telegramSetUp() ? (await hirifyQueue()).items : [];
  return [...hirify, ...mailOffers(rootDirOf(s)).map(mailItem)].sort((a, b) => a.at.localeCompare(b.at));
}


/**
 * The decisions of the items, from the vacancies' attributes as the companion has them (`decisionsOf`): the window's "read",
 * the outcomes and "Later" of vacancies without a folder (user-marks.ts, the browser's copy), the reveal (hirify.json of
 * the analysis), taken down, and a page of any folder (it was sent, set an outcome or opened a resume: decided here, even
 * though the extension may count it not decided; then the window shows it, prepared when it is on the screen).
 */
function decidedNow(s: SavedSettings, items: QueueItem[], prepared: Record<string, Prepared>, pages: Set<string>): Decisions {
  const rootDir = rootDirOf(s);
  let marks: ReturnType<typeof syncUserMarks> = null;
  try {
    marks = syncUserMarks(rootDir);
  } catch {} // damaged: only what is known otherwise
  const revealed = new Set(items.filter((i) => {
    const id = prepared[itemKey(i)]?.sessionId;
    return !!id && isRevealed(sessionsDirOf(s), id);
  }).map(itemKey));
  const gone = new Set(items.filter((i) => prepared[itemKey(i)]?.status === 'gone').map(itemKey));
  return decisionsOf(items, { seen: new Set(readDecisions(rootDir).seen), outcomes: marks?.outcomes ?? {}, later: marks?.later ?? {}, revealed, gone, pages });
}

/**
 * What to work on, in order: the item shown and the next AHEAD ones not decided (never done, or asked again), then
 * every item not decided whose analysis made here has another prompt than now.
 */
export function plan(items: QueueItem[], d: { decided: Decisions; cursor?: string }, prepared: Record<string, Prepared>, stale: (p: Prepared | undefined) => boolean, forced: Set<string>): QueueItem[] {
  const open = (i: QueueItem) => !i.read && !d.decided[itemKey(i)];
  // Without a cursor (the window not opened since the start) or one that left the queue: from the first one open, as the
  // window opens (never the messages read before, shown first only to go back to).
  const cursor = items.findIndex((i) => itemKey(i) === d.cursor);
  const at = cursor >= 0 ? cursor : items.findIndex(open);
  const shown = cursor >= 0 ? items[at] : undefined;
  const near = at < 0 ? [] : [...(shown ? [shown] : []), ...items.slice(at).filter((i) => i !== shown && open(i)).slice(0, AHEAD)];
  // The one shown is prepared even when read or decided (it is on the screen); analysed again for a new prompt only when not decided.
  const needs = (i: QueueItem) => {
    const p = prepared[itemKey(i)];
    return forced.has(itemKey(i)) || !p || p.status === 'waiting' || (open(i) && stale(p));
  };
  const later = items.filter((i) => open(i) && !near.includes(i) && stale(prepared[itemKey(i)]));
  return [...near.filter(needs), ...later];
}

/**
 * Analysed again, what Hirify gave kept: ↻ in the window, or a failed item the window shows. The window and this queue
 * are kept simple (the user's decision, 2026-12-09): an extra paid analysis now and then (a failed item shown again while
 * a run goes on, a moment's gap read as "stopped") is accepted; such corner cases are not fixed.
 */
export function requeue(rootDir: string, key: string): void {
  const p = readPrepared(rootDir)[key];
  if (p && p.status !== 'reading' && p.status !== 'analysing') update(rootDir, key, { messageId: p.messageId, slug: p.slug, status: 'waiting', error: undefined });
}

/** One item: read, then analysed (a repeat of an earlier analysis costs nothing; `again`: never a repeat). */
async function prepare(s: SavedSettings, i: QueueItem, again: boolean): Promise<void> {
  const rootDir = rootDirOf(s);
  const key = itemKey(i);
  const tag = { messageId: i.messageId, slug: i.slug };
  try {
    let read = readPrepared(rootDir)[key]?.read;
    if (!read) {
      update(rootDir, key, { ...tag, status: 'reading', error: undefined });
      read = i.mail ? { page: letterPage(i.mail) } : await readHirifyVacancy(s.hirifyKey, i.slug);
    }
    update(rootDir, key, { ...tag, status: 'analysing', read, error: undefined });
    const { body } = await analyzeVacancy(read.page, s, { force: again, ahead: true });
    if (body.error || !body.sessionId) throw new Error(body.error ?? tr('Анализ не сохранился.', 'The analysis was not saved.'));
    update(rootDir, key, { ...tag, status: 'done', sessionId: body.sessionId });
  } catch (e) {
    if (e instanceof HirifyGone) return update(rootDir, key, { ...tag, status: 'gone' });
    // Only its kind in the journal: an analysis's error can quote the page or the model (its cause is in the session's error.txt).
    console.warn(`hirify prepare ${key}: failed (${(e as Error)?.name ?? 'error'})`);
    update(rootDir, key, { ...tag, status: 'failed', error: messageOf(e) });
  }
}

/** The work on its way: one at a time. */
let running: Promise<void> | undefined;
/** Asked to be analysed again (↻). */
const forced = new Set<string>();
/** Moved meanwhile: the plan is made again after the item on its way. */
let moved = false;

/**
 * The window shows `key` (the cursor; `force`: ↻, analysed again): it and the next ones are prepared, one at a time.
 * Without a key (the start, the timer, new settings): what the cursor names, and what the prompt made stale.
 */
export function prepareHirify(key?: string, force = false): Promise<void> {
  const s = savedSettings();
  if (s && key) {
    const rootDir = rootDirOf(s);
    writeDecisions(rootDir, { ...readDecisions(rootDir), cursor: key });
    if (force) {
      forced.add(key);
      requeue(rootDir, key);
    } else if (readPrepared(rootDir)[key]?.status === 'failed') requeue(rootDir, key); // on the screen: tried again (once a run), as a repeat if it can be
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
    const before = readPrepared(rootDir);
    for (const p of Object.values(before)) if (p.status === 'reading' || p.status === 'analysing') p.status = 'waiting';
    let items = await queueOf(s);
    const keys = new Set(items.map(itemKey));
    // Out of the queue: forgotten (its analysis stays a session: shown or not, it is the vacancy's).
    write(() => Object.keys(before).filter((k) => !keys.has(k)).forEach((k) => store().prepare('DELETE FROM hirify_item WHERE key = ?').run(k)));
    const d = readDecisions(rootDir);
    writeDecisions(rootDir, { ...d, seen: d.seen.filter((k) => keys.has(k)) }); // a letter decided is out of the queue: its "read" too
    const tried = new Set<string>();
    // The pages of the folders: once a run and when the window moved.
    const folderPages = () => new Set(listApplications(rootDir).flatMap(({ app }) => app.urls.map(canonicalUrl)).filter(Boolean)); // a list's address has none
    let pages = new Set<string>(); // read on the first pass: `moved` is set by every start
    for (;;) {
      if (moved) {
        moved = false;
        pages = folderPages();
        const d = readDecisions(rootDir);
        if (d.cursor && !items.some((i) => itemKey(i) === d.cursor)) items = await queueOf(s); // new since it was read
      }
      useUserConfig(s); // works outside a request
      const prompt = promptPrintOf(await readRules(masterCvDirOf(s)), s.uiLanguage);
      // The analyses made here, by id: their prompt's fingerprint.
      const ahead = new Map(savedSessions(sessionsDirOf(s)).filter((x) => x.ahead).map((x) => [x.id, x.prompt]));
      const stale = (p: Prepared | undefined) => {
        const was = p?.status === 'done' && p.sessionId ? ahead.get(p.sessionId) : undefined;
        return was !== undefined && was !== prompt;
      };
      const now = readPrepared(rootDir);
      const next = plan(items, { cursor: readDecisions(rootDir).cursor, decided: decidedNow(s, items, now, pages) }, now, stale, forced).find((i) => !tried.has(itemKey(i)) || forced.has(itemKey(i)));
      if (!next) return;
      const k = itemKey(next);
      tried.add(k); // once per run: a failure of the model does not loop
      await prepare(s, next, forced.delete(k) || stale(now[k]));
    }
  });
}

/** At the start (a minute after it) and every 15 minutes: the part the cursor names, and what a new prompt made stale. */
export function startPreparing(): void {
  setTimeout(() => void prepareHirify(), 60_000).unref();
  setInterval(() => void prepareHirify(), 15 * 60_000).unref();
}
