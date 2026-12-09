// The Hirify queue prepared ahead by the companion (the user's decisions, 2026-12-09): the vacancies not decided (Hirify's
// and the letters offering a job) are read and analysed one at a time, at the start, every 15 minutes and when the window
// asks for one first, so the window shows each one ready. Each is done once: done, failed or taken down, it is not done
// again, unless the prompt it was analysed with changed (`prompt`, the fingerprint of the rules, resumes, questions and
// language). Nothing is decided by it: the vacancy stays unread in Telegram and in the queue, and its analysis is no
// repeat of itself and stays off the dashboard until the window has shown it (shared/hirify.ts). The master copy of the
// queue's state is here, on the disk (<root>\hirify\); the browser keeps only what it shows.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { RESULT_JSON_SCHEMA } from '../../shared/analysis.ts';
import { type HirifyDecisions, type Prepared, type QueueItem, itemKey, letterPage, mailItem } from '../../shared/hirify.ts';
import { buildPromptFrom } from '../../shared/prompt.ts';
import { HirifyGone, readHirifyVacancy } from './hirify-vacancy.ts';
import { inLang } from './lang.ts';
import { mailOffers } from './mail-state.ts';
import { readRules } from './prompt.ts';
import { type SavedSettings, savedSettings } from './saved-settings.ts';
import { hirifyQueue, telegramSetUp } from './telegram.ts';
import { VERSION } from './version.ts';
import { masterCvDirOf, rootDirOf, sessionsDirOf } from './routes/common.ts';
import { analyzeVacancy } from './routes/analysis.ts';
import { findSession } from './vacancy-match.ts';

const dir = (rootDir: string) => path.join(rootDir, 'hirify');
const readJson = <T,>(file: string, empty: T): T => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return empty;
  }
};
/** By a rename: a write cut off never leaves half a file. */
function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

export const readDecisions = (rootDir: string): HirifyDecisions => ({ decided: {}, seen: [], ...readJson<Partial<HirifyDecisions>>(path.join(dir(rootDir), 'decisions.json'), {}) });
export const writeDecisions = (rootDir: string, d: HirifyDecisions) => writeJson(path.join(dir(rootDir), 'decisions.json'), d);
export const readPrepared = (rootDir: string): Record<string, Prepared> => readJson(path.join(dir(rootDir), 'prepared.json'), {});
const writePrepared = (rootDir: string, p: Record<string, Prepared>) => writeJson(path.join(dir(rootDir), 'prepared.json'), p);
function update(rootDir: string, key: string, p: Partial<Prepared> & Pick<Prepared, 'messageId' | 'slug'>): void {
  const all = readPrepared(rootDir);
  all[key] = { ...({ status: 'waiting' } as const), ...all[key], ...p };
  writePrepared(rootDir, all);
}

const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16);
const SCHEMA = JSON.stringify(RESULT_JSON_SCHEMA);
const NO_PAGE = { url: '', pageTitle: '', title: '', company: '', header: '', description: '', source: 'page' as const };

/** What the model gets now besides the vacancy: the system prompt (rules, resumes, language) and the questions' schema. */
async function promptNow(s: SavedSettings): Promise<string> {
  return hash(buildPromptFrom(await readRules(masterCvDirOf(s)), NO_PAGE, s.uiLanguage).system + SCHEMA);
}
/** Of an analysis saved: the prompt it got (its prompt-system.md), with the schema of now (the session does not keep it). */
const promptOf = (sessionsDir: string, id: string): string | undefined => {
  const at = findSession(sessionsDir, id);
  try {
    return at ? hash(fs.readFileSync(path.join(at, 'prompt-system.md'), 'utf8') + SCHEMA) : undefined;
  } catch {
    return undefined;
  }
};

/** The items to prepare: in the queue, not read in Telegram, not decided in the window. */
async function queueOf(s: SavedSettings): Promise<QueueItem[]> {
  const hirify = s.hirifyKey && telegramSetUp() ? (await hirifyQueue()).items : [];
  return [...hirify, ...mailOffers(rootDirOf(s)).map(mailItem)];
}

/** Whether the background works on it: never done, or done here with another prompt than now (`force`: asked again). */
function needs(p: Prepared | undefined, prompt: string, force: boolean): boolean {
  if (force || !p || p.status === 'waiting') return true;
  if (p.status === 'reading' || p.status === 'analysing') return false; // on its way (this process: one at a time)
  return p.status === 'done' && !!p.own && !!p.prompt && p.prompt !== prompt;
}

/** ↻ in the window: analysed again, what Hirify gave kept. */
export function requeue(rootDir: string, key: string): void {
  const p = readPrepared(rootDir)[key];
  if (p && p.status !== 'reading' && p.status !== 'analysing') update(rootDir, key, { messageId: p.messageId, slug: p.slug, status: 'waiting', error: undefined });
}

/** The work on its way: one at a time. */
let running: Promise<void> | undefined;
/** Asked first by the window (its vacancy shown), and those asked to be analysed again (↻). */
const first: string[] = [];
const forced = new Set<string>();

/** One item: read, then analysed (a repeat of an earlier analysis costs nothing). */
async function prepare(s: SavedSettings, i: QueueItem, prompt: string, force: boolean): Promise<void> {
  const rootDir = rootDirOf(s);
  const key = itemKey(i);
  const tag = { messageId: i.messageId, slug: i.slug };
  const had = readPrepared(rootDir)[key];
  try {
    let read = had?.read;
    if (!read) {
      update(rootDir, key, { ...tag, status: 'reading', startedAt: new Date().toISOString(), error: undefined });
      read = i.mail ? { page: letterPage(i.mail) } : await readHirifyVacancy(s.hirifyKey, i.slug);
    }
    update(rootDir, key, { ...tag, status: 'analysing', read, startedAt: new Date().toISOString(), error: undefined });
    // Analysed again: with the prompt of now, never the repeat of the one made before.
    const again = force || (had?.status === 'done' && had.own);
    const { body } = await analyzeVacancy(read.page, s, { force: again });
    if (body.error || !body.sessionId) throw new Error(body.error ?? 'no session');
    const own = !body.cached;
    update(rootDir, key, {
      ...tag, status: 'done', sessionId: body.sessionId, own, analysedAt: own ? new Date().toISOString() : String(body.cachedAt ?? ''),
      prompt: own ? prompt : promptOf(sessionsDirOf(s), body.sessionId), commit: VERSION.commit, startedAt: undefined,
    });
  } catch (e) {
    if (e instanceof HirifyGone) return update(rootDir, key, { ...tag, status: 'gone', startedAt: undefined });
    // Only its kind in the journal: an analysis's error can quote the page or the model (its cause is in the session's error.txt).
    console.warn(`hirify prepare ${key}: failed (${(e as Error)?.name ?? 'error'})`);
    update(rootDir, key, { ...tag, status: 'failed', error: e instanceof Error ? e.message : String(e), startedAt: undefined });
  }
}

/** Prepares the queue, one item at a time, until nothing is left. `key`: shown in the window, first; `force`: analysed again. */
export function prepareHirify(key?: string, force = false): Promise<void> {
  if (key) {
    first.unshift(key);
    if (force) forced.add(key);
  }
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
    // Out of the queue: forgotten (an analysis never shown then comes to the dashboard).
    writePrepared(rootDir, Object.fromEntries(Object.entries(before).filter(([k]) => keys.has(k))));
    for (;;) {
      const prompt = await promptNow(s);
      const { decided } = readDecisions(rootDir);
      const prepared = readPrepared(rootDir);
      const open = (i: QueueItem) => !i.read && !decided[itemKey(i)];
      // Asked by the window first (shown, so prepared even when read or decided), then the queue's order.
      let asked: string | undefined;
      while (first.length && !asked) {
        const k = first.shift()!;
        if (!items.some((i) => itemKey(i) === k)) items = await queueOf(s); // new since the queue was read
        if (items.some((i) => itemKey(i) === k) && needs(prepared[k], prompt, forced.has(k))) asked = k;
        else forced.delete(k);
      }
      const next = asked ? items.find((i) => itemKey(i) === asked) : items.find((i) => open(i) && needs(prepared[itemKey(i)], prompt, false));
      if (!next) return;
      const k = itemKey(next);
      const force = forced.delete(k);
      await prepare(s, next, prompt, force);
    }
  });
}

/** At the start (a minute after it) and every 15 minutes. */
export function startPreparing(): void {
  setTimeout(() => void prepareHirify(), 60_000).unref();
  setInterval(() => void prepareHirify(), 15 * 60_000).unref();
}
