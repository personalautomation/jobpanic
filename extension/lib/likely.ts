// The user's most likely next step on an analysis shown, highlighted by a pulse (the user's decision, 2026-12-07):
// in the panel's outcomes, its q8 resume link, and the Hirify window's row of actions.
import { failedFilters } from '../../shared/analysis.ts';
import { ownLinks } from '../../shared/match.ts';
import { canonicalUrl, namesOneJob } from '../../shared/urls.ts';
import type { AnalyzeResponse, Application } from './companion.ts';
import type { Vacancy } from './dashboard.ts';

/** `next`: sent, nothing to do on it: the Hirify window's "Следующая" (the user, 2026-12-09); the panel has no button for it. */
export type Likely = 'duplicate' | 'notMine' | 'gone' | 'broken' | 'apply' | 'next';

/** The page shown (`url`) is another page of the vacancy analysed before (found by its text): "Дубль" links its address there. */
// Not when the page is an address kept apart (another vacancy's too).
export const linkedByDuplicate = (d: AnalyzeResponse, url: string): boolean =>
  !!d.cached && d.cachedBy?.sameUrl === false && namesOneJob(url) && ownLinks([url], d.apart).length > 0;

/**
 * "Дубль" in the panel's banner: the page shown is another page of a vacancy sent already, not among its addresses yet. It only
 * links the address (the user's decision, 2027-01-02): the outcome would close the application sent.
 */
export const canLinkToSent = (d: AnalyzeResponse, app: Application | null, url: string): boolean =>
  app?.status === 'applied' && linkedByDuplicate(d, url) && !app.urls?.some((u) => canonicalUrl(u) === canonicalUrl(url));

/**
 * `v`: the vacancy's row in the browser, `app`: its application, `shownAt`: when this panel or window showed the analysis. The user's
 * own outcome first (notMine, duplicate, gone, broken: shown again, likely the same), then sent before or a repeat from another page ("Дубль";
 * but not sent since it was shown, nor this very page sent: `next`, nor a repeat of a vacancy in work: a folder, not sent; a repeat of
 * this very page never applied to is as a fresh analysis), a failed filter ("Не моё"), else applying. `archived`: Hirify says the vacancy is in its archive: "Снята" before the
 * rest, unless it was sent (its process may go on). Null: nothing to suggest.
 */
export function likelyAction(d: AnalyzeResponse, v: Vacancy | null | undefined, app: Application | null, shownAt = '', archived = false): Likely | null {
  if (v?.outcome) return v.outcome === 'notMine' || v.outcome === 'duplicate' || v.outcome === 'gone' || v.outcome === 'broken' ? v.outcome : null;
  const sent = v?.sent || app?.status === 'applied';
  // Sent since it was shown (e.g. from the original opened from the Hirify window, then back to it; the time of the click or
  // of the waiting mark), or this very page was applied to (a repeat by its address): no duplicate, nothing to do (the user,
  // 2026-12-08). Sent before it was shown, also to a fresh analysis (Hirify bringing back a vacancy sent elsewhere): "Дубль".
  // The later of the two: either may be the stale copy (the panel's `previous.application`, the browser's row).
  const sentAt = [app?.appliedAt ?? '', v?.appliedAt ?? ''].sort().at(-1)!;
  if (sent && ((shownAt && sentAt >= shownAt) || (d.cached && d.cachedBy?.sameUrl))) return 'next';
  if (archived && !sent) return 'gone';
  // Sent, or a repeat found from another page: "Дубль" (the user, 2026-12-07, on a repeat that failed filters: "должно подсвечиваться дубль").
  // A repeat of this very page, never applied to, is as a fresh analysis (the user, 2026-12-09): "Дубль" means applied already.
  // Not a repeat of a vacancy in work (its folder made, not sent): the same vacancy come back to, no duplicate (the user,
  // 2026-12-08: the original opened from Hirify, its resume made, was offered as "Дубль"); then a failed filter, else applying.
  if (sent || (d.cached && !d.cachedBy?.sameUrl && (!app || app.noFolder))) return 'duplicate';
  if (failedFilters(d.result).length) return 'notMine';
  return 'apply';
}
