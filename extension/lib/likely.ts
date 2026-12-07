// The user's most likely next step on an analysis shown, highlighted by a pulse (the user's decision, 2026-12-07):
// in the panel's outcomes, its q8 resume link, and the Hirify window's row of actions.
import { failedFilters } from '../../shared/analysis.ts';
import { namesOneJob } from '../../shared/urls.ts';
import type { AnalyzeResponse, Application, RepeatBy } from './companion.ts';
import type { Vacancy } from './dashboard.ts';

export type Likely = 'duplicate' | 'notMine' | 'apply';

/** The page shown is another page of the vacancy analysed before (found by its text): "Дубль" links its address there. */
export const linkedByDuplicate = (d: AnalyzeResponse, url: string): string | undefined => {
  const by = repeatBy(d);
  return by && !by.sameUrl && namesOneJob(url) ? url : undefined;
};

/** How a repeat was found; an older companion does not send it: the match of that analysis among the earlier ones has it. */
export const repeatBy = (d: AnalyzeResponse): RepeatBy | undefined =>
  d.cached ? (d.cachedBy ?? d.previous?.matches.find((m) => m.same && m.sessionId === d.sessionId)) : undefined;

/**
 * `v`: the vacancy's row in the browser, `app`: its application. Its own outcome first (shown again, it is likely the same),
 * then sent before (nothing to do: "Дубль"), a failed filter ("Не моё"), another page of a vacancy analysed before (a repeat
 * by its text from another address: "Дубль"; the same address is only this page again), else applying. Null: nothing to suggest.
 */
export function likelyAction(d: AnalyzeResponse, v: Vacancy | null | undefined, app: Application | null): Likely | null {
  if (v?.resolution) return v.resolution === 'notMine' ? 'notMine' : v.resolution === 'duplicate' ? 'duplicate' : null;
  if (v?.sent || app?.status === 'applied') return 'duplicate';
  if (failedFilters(d.result).length) return 'notMine';
  const by = repeatBy(d);
  if (by && !by.sameUrl) return 'duplicate';
  return 'apply';
}
