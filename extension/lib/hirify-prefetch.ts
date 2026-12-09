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

/** What the background prepared for one item of the queue (by `itemKey`). */
export interface Prefetched {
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
}

const KEY = 'hirifyPrefetch';
export const loadPrefetch = async (): Promise<Record<string, Prefetched>> => ((await browser.storage.local.get(KEY))[KEY] as Record<string, Prefetched> | undefined) ?? {};
export async function putPrefetch(key: string, p: Prefetched): Promise<void> {
  const all = await loadPrefetch();
  await browser.storage.local.set({ [KEY]: { ...all, [key]: { ...all[key], ...p } } });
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

/** Reads and analyses the queue's vacancies not decided, one by one. Runs in the background worker. */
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
    await browser.storage.local.set({ [KEY]: kept });
    const todo = undecided(all, settled(all, await loadDecisions(), await pagesDecided()));
    for (const i of todo) {
      const key = itemKey(i);
      const had = (await loadPrefetch())[key];
      if (had?.done || had?.gone) continue;
      try {
        const read = had?.read ?? (i.mail ? { page: letterPage(i.mail) } : await readHirifyVacancy(s.hirifyKey, i.slug, false));
        // Only Hirify's page has it: the window reads it (a worker cannot parse a page).
        if (!read) continue;
        if (!i.mail) await putPrefetch(key, { read });
        const { data } = await analyzePage(read.page);
        await putPrefetch(key, { done: true, ...(!data.cached && { ids: [data.sessionId, data.clientId ?? ''].filter(Boolean) }) });
      } catch (e) {
        if (e instanceof HirifyGone) await putPrefetch(key, { gone: true });
        else if (e instanceof CompanionOffline) return;
        else void logProblem('Hirify prefetch: vacancy not analysed', e);
      }
    }
  } finally {
    running = false;
  }
}
