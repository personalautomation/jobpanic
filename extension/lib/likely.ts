// The user's most likely next step on an analysis shown, highlighted by a pulse (the user's decision, 2026-12-07):
// in the panel's outcomes, its q8 resume link, and the Hirify window's row of actions.
import { failedFilters } from '../../shared/analysis.ts';
import { namesOneJob } from '../../shared/urls.ts';
import type { AnalyzeResponse, Application } from './companion.ts';
import type { Vacancy } from './dashboard.ts';

export type Likely = 'duplicate' | 'notMine' | 'gone' | 'apply';

/** The page shown (`url`) is another page of the vacancy analysed before (found by its text): "Дубль" links its address there. */
export const linkedByDuplicate = (d: AnalyzeResponse, url: string): boolean => !!d.cached && d.cachedBy?.sameUrl === false && namesOneJob(url);

/**
 * `v`: the vacancy's row in the browser, `app`: its application. The user's own outcome first (notMine, duplicate, gone: shown
 * again, likely the same), then sent before or a repeat found on another page ("Дубль"; this very page sent: nothing), a failed filter
 * ("Не моё"), else applying. A repeat of this very page not sent is no duplicate: the Hirify window analyses each vacancy it shows, so
 * coming back to one is a repeat by its address (the user, 2026-12-08). Null: nothing to suggest.
 */
export function likelyAction(d: AnalyzeResponse, v: Vacancy | null | undefined, app: Application | null): Likely | null {
  if (v?.resolution) return v.resolution === 'notMine' || v.resolution === 'duplicate' || v.resolution === 'gone' ? v.resolution : null;
  const sent = v?.sent || app?.status === 'applied';
  // This very page was applied to (a repeat by its address, of a vacancy sent): it is no duplicate, nothing to do (the user, 2026-12-08).
  if (sent && d.cached && d.cachedBy?.sameUrl) return null;
  // Sent, or analysed before on another page: "Дубль" (the user, 2026-12-07, also over a failed filter: "должно подсвечиваться дубль").
  if (sent || (d.cached && d.cachedBy?.sameUrl === false)) return 'duplicate';
  if (failedFilters(d.result).length) return 'notMine';
  return 'apply';
}
