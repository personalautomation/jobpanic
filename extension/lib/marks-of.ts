// Reading the user's marks (lib/duplicates.ts) by a vacancy's keys: pure, for lib/dashboard.ts.
import type { Outcome } from '../../shared/marks.ts';
import { canonicalUrl } from '../../shared/urls.ts';

export interface UserMarks {
  outcomes: Record<string, Outcome>;
  rounds: Record<string, number>;
}

/** An address by its canonical form, an analysis by its id. */
export const duplicateKey = (k: string) => (/^https?:/.test(k) ? canonicalUrl(k) : k);
/** The newest outcome on any of the keys. */
export const outcomeOf = (m: Pick<UserMarks, 'outcomes'>, keys: (string | undefined)[]): Outcome | undefined =>
  keys.map((k) => (k ? m.outcomes[duplicateKey(k)] : undefined)).filter((o): o is Outcome => !!o).sort((a, b) => b.at.localeCompare(a.at))[0];
/** The rounds set by hand on any of the keys (0: none set). */
export const roundsOf = (m: Pick<UserMarks, 'rounds'>, keys: (string | undefined)[]): number =>
  Math.max(0, ...keys.map((k) => (k ? (m.rounds[duplicateKey(k)] ?? 0) : 0)));

