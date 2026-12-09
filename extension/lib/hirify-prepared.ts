// The browser's side of the Hirify queue the companion prepares ahead (companion/src/hirify-prepare.ts; the user's
// decisions, 2026-12-09). The master copy is the companion's; the browser keeps only a copy of the analyses made ahead
// and not shown yet, so that the dashboard leaves them out without the companion too.
import type { Prepared } from '../../shared/hirify.ts';
import type { AnalyzeResponse } from './companion.ts';
import { decidedPages, vacancies } from './dashboard.ts';
import { userMarks } from './duplicates.ts';
import { type Dashboard, dashboard } from './engine-client.ts';

const UNSEEN = 'hirifyUnseen';
/** The copy of the companion's list (`/hirify/prepared`'s `unseen`). */
export const unseenIds = async (): Promise<Set<string>> => new Set(((await browser.storage.local.get(UNSEEN))[UNSEEN] as string[] | undefined) ?? []);
export const keepUnseen = (ids: string[]) => browser.storage.local.set({ [UNSEEN]: ids });

/** The dashboard without the analyses made ahead and not shown yet (the user's decision, 2026-12-09). */
export const hideUnseen = <T extends Pick<Dashboard, 'analyses'>>(d: T, unseen: Set<string>): T =>
  unseen.size ? { ...d, analyses: d.analyses.filter((a) => !unseen.has(a.id) && !(a.clientId && unseen.has(a.clientId))) } : d;

/** An analysis made ahead, as the window shows it: new, never a repeat of itself (no "Duplicate" suggested). */
export function asNew(data: AnalyzeResponse, p: Pick<Prepared, 'own' | 'sessionId'> | null | undefined): AnalyzeResponse {
  return p?.own && p.sessionId === data.sessionId && data.cached ? { ...data, cached: false, cachedAt: undefined, cachedBy: undefined } : data;
}

/** The canonical addresses of the vacancies decided anywhere (the dashboard's rule), from the browser's copy. */
export async function pagesDecided(): Promise<Set<string>> {
  const [d, m, unseen] = await Promise.all([dashboard(false), userMarks(), unseenIds()]);
  return decidedPages(vacancies({ ...hideUnseen(d, unseen), ...m }), m.outcomes);
}
