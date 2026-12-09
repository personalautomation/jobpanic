// The Hirify queue prepared in the background (the user's decision, 2026-12-09): the vacancies not decided are read and
// analysed ahead, so the window shows each one ready at once. Nothing is decided by it: a vacancy stays unread, in the
// queue (even with q1 "no"), and its analysis is no repeat of an earlier one (no "Duplicate" suggested) and stays off
// the dashboard until the window has shown it (`unseen`).
import { analyzePage } from './analyze-page.ts';
import { type AnalyzeResponse, CompanionOffline, hirifyQueue, mailOffers } from './companion.ts';
import { decidedPages, vacancies } from './dashboard.ts';
import { userMarks } from './duplicates.ts';
import { type Dashboard, dashboard } from './engine-client.ts';
import type { PageCapture } from './extract.ts';
import { HirifyGone, type HirifyVacancy, readHirifyVacancy } from './hirify.ts';
import { type QueueItem, itemKey, letterPage, loadDecisions, mailItem, settled, undecided } from './hirify-queue.ts';
import { logProblem } from './problems.ts';
import { loadSettings } from './settings.ts';

/**
 * What the background prepared for one item of the queue, by `itemKey`: the id of the bot's message in Telegram and the
 * vacancy's slug (a letter: 0 and its thread). Each item is tried once: done, failed or left to the window, it is never
 * analysed again by the background (the user's decision, 2026-12-09).
 */
export interface Prefetched {
  /** The bot's message in Hirify's chat in Telegram (0: a letter). */
  messageId?: number;
  slug?: string;
  /** What Hirify gave (the window reads it from here: a read is one of the day's allowance). */
  read?: { vacancy?: HirifyVacancy; page: PageCapture; original?: boolean; archived?: boolean };
  /** Taken down from Hirify. */
  gone?: true;
  /** Analysed (or found a repeat of an analysis made before: then no ids). */
  done?: true;
  /** The ids of the analysis made here: shown as new, and hidden on the dashboard until `seen`. */
  ids?: string[];
  /** Shown in the window. */
  seen?: true;
  /** Its analysis failed: left to the window, never tried again here. */
  failed?: true;
  /** Only Hirify's page has it (a worker cannot parse a page): left to the window. */
  pageOnly?: true;
  /** When an analysis of it started (the background's or the window's): the other one waits for it, not a second call. */
  started?: string;
}

/** An analysis started this long ago and not done was cut off (the worker stopped, the window closed). */
const CUT_OFF_MS = 10 * 60_000;
export const inProgress = (p: Prefetched | undefined, now = Date.now()) => !!p?.started && !p.done && now - Date.parse(p.started) < CUT_OFF_MS;

/** Waits until the analysis started elsewhere is done (or cut off). */
export async function waitDone(key: string): Promise<void> {
  if (!inProgress((await loadPrefetch())[key])) return;
  await new Promise<void>((resolve) => {
    const done = () => (browser.storage.local.onChanged.removeListener(check), clearTimeout(t), resolve());
    const check = (c: Record<string, { newValue?: unknown }>) => {
      const p = (c[KEY]?.newValue as Record<string, Prefetched> | undefined)?.[key];
      if (c[KEY] && !inProgress(p)) done();
    };
    const t = setTimeout(done, CUT_OFF_MS);
    browser.storage.local.onChanged.addListener(check);
  });
}

const KEY = 'hirifyPrefetch';
export const loadPrefetch = async (): Promise<Record<string, Prefetched>> => ((await browser.storage.local.get(KEY))[KEY] as Record<string, Prefetched> | undefined) ?? {};
let writes: Promise<unknown> = Promise.resolve();
/** One write after another (each reads the whole list and writes it back): none lost. */
export function putPrefetch(key: string, p: Prefetched): Promise<void> {
  const next = writes.then(async () => {
    const all = await loadPrefetch();
    await browser.storage.local.set({ [KEY]: { ...all, [key]: { ...all[key], ...p } } });
  });
  writes = next.catch(() => {});
  return next;
}

/** The ids of the analyses made ahead and not shown yet. */
export const unseenIds = async (): Promise<Set<string>> =>
  new Set(Object.values(await loadPrefetch()).flatMap((p) => (p.seen ? [] : (p.ids ?? []))));

/** The dashboard without the analyses made ahead and not shown yet (the user's decision, 2026-12-09). */
export const hideUnseen = <T extends Pick<Dashboard, 'analyses'>>(d: T, unseen: Set<string>): T =>
  unseen.size ? { ...d, analyses: d.analyses.filter((a) => !unseen.has(a.id) && !(a.clientId && unseen.has(a.clientId))) } : d;

/** An analysis made ahead, as the window shows it: new, not a repeat of itself. */
export function asNew(data: AnalyzeResponse, p: Prefetched | undefined): AnalyzeResponse {
  const own = p?.ids?.some((id) => id === data.sessionId || id === data.clientId);
  return own && data.cached ? { ...data, cached: false, cachedAt: undefined, cachedBy: undefined } : data;
}

/** The canonical addresses of the vacancies decided anywhere (the dashboard's rule), from the browser's copy. */
export async function pagesDecided(): Promise<Set<string>> {
  const [d, m, unseen] = await Promise.all([dashboard(false), userMarks(), unseenIds()]);
  return decidedPages(vacancies({ ...hideUnseen(d, unseen), ...m }), m.outcomes);
}

let running = false;

/** Reads and analyses the queue's vacancies not decided, one by one, never two at once. Runs in the background worker. */
export async function prefetchHirify(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const s = await loadSettings();
    let all: QueueItem[];
    try {
      const [queue, offers] = await Promise.all([s.hirifyKey ? hirifyQueue(s).then((q) => q.items) : [], mailOffers(s).then((r) => r.offers ?? [])]);
      all = [...queue, ...offers.map(mailItem)];
    } catch (e) {
      if (!(e instanceof CompanionOffline)) void logProblem('Hirify prefetch: queue not read', e);
      return;
    }
    const keys = new Set(all.map(itemKey));
    // Out of the queue: forgotten (an analysis never shown then comes to the dashboard).
    const kept = Object.fromEntries(Object.entries(await loadPrefetch()).filter(([k]) => keys.has(k)));
    writes = writes.then(() => browser.storage.local.set({ [KEY]: kept })).catch(() => {});
    await writes;
    const todo = undecided(all, settled(all, await loadDecisions(), await pagesDecided()));
    for (const i of todo) {
      const key = itemKey(i);
      const had = (await loadPrefetch())[key];
      // Tried once already, or the window analyses it now.
      if (had?.done || had?.gone || had?.failed || had?.pageOnly || inProgress(had)) continue;
      const tag = { messageId: i.messageId, slug: i.slug };
      await putPrefetch(key, { ...tag, started: new Date().toISOString() });
      try {
        const read = had?.read ?? (i.mail ? { page: letterPage(i.mail) } : await readHirifyVacancy(s.hirifyKey, i.slug, false));
        if (!read) {
          await putPrefetch(key, { pageOnly: true, started: undefined });
          continue;
        }
        if (!i.mail) await putPrefetch(key, { read });
        const { data } = await analyzePage(read.page);
        await putPrefetch(key, { done: true, ...(!data.cached && { ids: [data.sessionId, data.clientId ?? ''].filter(Boolean) }) });
      } catch (e) {
        if (e instanceof HirifyGone) await putPrefetch(key, { gone: true, started: undefined });
        else if (e instanceof CompanionOffline) return void (await putPrefetch(key, { started: undefined })); // tried again next time
        else {
          await putPrefetch(key, { failed: true, started: undefined });
          void logProblem('Hirify prefetch: vacancy not analysed', e);
        }
      }
    }
  } finally {
    running = false;
  }
}
