// The user's most likely next step on an analysis shown, highlighted by a pulse (the user's decision, 2026-12-07):
// in the panel's outcomes, its q8 resume link, and the Hirify window's row of actions.
import { failedFilters } from '../../shared/analysis.ts';
import { namesOneJob } from '../../shared/urls.ts';
import type { AnalyzeResponse, Application, RepeatBy } from './companion.ts';
import type { Vacancy } from './dashboard.ts';

export type Likely = 'duplicate' | 'notMine' | 'gone' | 'apply';

/** The page shown is another page of the vacancy analysed before (found by its text): "Дубль" links its address there. */
export const linkedByDuplicate = (d: AnalyzeResponse, url: string): string | undefined => {
  const by = repeatBy(d);
  return by && !by.sameUrl && namesOneJob(url) ? url : undefined;
};

/** How a repeat was found; an older companion does not send it: the match of that analysis among the earlier ones has it. */
export const repeatBy = (d: AnalyzeResponse): RepeatBy | undefined =>
  d.cached ? (d.cachedBy ?? d.previous?.matches.find((m) => m.same && m.sessionId === d.sessionId)) : undefined;

/**
 * `v`: the vacancy's row in the browser, `app`: its application. The user's own outcome first (notMine, duplicate, gone: shown
 * again, likely the same), then sent before or analysed before (a repeat, whatever its address: "Дубль"), a failed filter
 * ("Не моё"), else applying. Null: nothing to suggest.
 */
export function likelyAction(d: AnalyzeResponse, v: Vacancy | null | undefined, app: Application | null): Likely | null {
  if (v?.resolution) return v.resolution === 'notMine' || v.resolution === 'duplicate' || v.resolution === 'gone' ? v.resolution : null;
  if (v?.sent || app?.status === 'applied') return 'duplicate';
  // Analysed before, on this page too: "Дубль" (the user, 2026-12-07, on a repeat that failed filters: "должно подсвечиваться дубль").
  if (d.cached) return 'duplicate';
  if (failedFilters(d.result).length) return 'notMine';
  return 'apply';
}
