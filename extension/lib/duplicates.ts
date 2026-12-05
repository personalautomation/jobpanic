// The user's own outcomes of a vacancy, kept in the browser by the canonical addresses and the analyses' ids of the
// vacancy (a repeat found by its text has another address). One outcome a vacancy (the user's decision, 2026-12-05):
// a new one replaces the old, and the dashboard weighs it by its time against the refusal and the interview
// (lib/dashboard.ts). "Duplicate" (2026-12-02): it fits, but an application was sent already; "Not mine" (2026-12-03);
// "Taken down" (2026-12-04): the vacancy is closed; "Offer" and "Withdrawn" (2026-12-05): once sent. Also the number of
// interview rounds, set by hand (one when only the mark is there).
// With a folder, they are kept in its application.json instead (`lib/outcome.ts`); here only those of vacancies without one,
// and those set while the companion was off, until they are moved there.
import type { Outcome, UserOutcome } from '../../shared/marks.ts';
import { canonicalUrl } from '../../shared/urls.ts';

export type { Outcome, UserOutcome };
export interface UserMarks {
  outcomes: Record<string, Outcome>;
  rounds: Record<string, number>;
}

const OUTCOMES = 'outcomes';
const ROUNDS = 'interviewRounds';
/** The lists of the older builds, moved into `outcomes` when read. */
const OLD = { duplicates: 'duplicate', notMine: 'notMine', gone: 'gone' } as const;

/** An address by its canonical form, an analysis by its id. */
export const duplicateKey = (k: string) => (/^https?:/.test(k) ? canonicalUrl(k) : k);
const keysOf = (keys: string[]) => [...new Set(keys.map(duplicateKey).filter(Boolean))]; // a list's address has no key ('')

/** All the user's marks, for `vacancies`. */
export async function userMarks(): Promise<UserMarks> {
  const got = await browser.storage.local.get([OUTCOMES, ROUNDS, ...Object.keys(OLD)]);
  const outcomes = { ...((got[OUTCOMES] as Record<string, Outcome> | undefined) ?? {}) };
  const old = Object.keys(OLD).filter((k) => k in got);
  if (old.length) {
    // "Taken down" was also set after sending, so it counts as newer than the application; the others were not.
    const at = new Date().toISOString();
    for (const k of old) for (const key of (got[k] as string[]) ?? []) outcomes[key] ??= { kind: OLD[k as keyof typeof OLD], at: k === 'gone' ? at : '' };
    await browser.storage.local.set({ [OUTCOMES]: outcomes });
    await browser.storage.local.remove(old);
  }
  return { outcomes, rounds: (got[ROUNDS] as Record<string, number> | undefined) ?? {} };
}

/** The newest outcome on any of the keys. */
export const outcomeOf = (m: Pick<UserMarks, 'outcomes'>, keys: (string | undefined)[]): Outcome | undefined =>
  keys.map((k) => (k ? m.outcomes[duplicateKey(k)] : undefined)).filter((o): o is Outcome => !!o).sort((a, b) => b.at.localeCompare(a.at))[0];
/** The rounds set by hand on any of the keys (0: none set). */
export const roundsOf = (m: Pick<UserMarks, 'rounds'>, keys: (string | undefined)[]): number =>
  Math.max(0, ...keys.map((k) => (k ? (m.rounds[duplicateKey(k)] ?? 0) : 0)));

/** The keys whose change changes them, for `storage.onChanged`. */
export const USER_MARKS = [OUTCOMES, ROUNDS];

/** On: the outcome on every key, in place of any other; off: taken away from every key that has it. */
export async function setOutcome(keys: string[], kind: UserOutcome, on: boolean): Promise<void> {
  const { outcomes } = await userMarks();
  const at = new Date().toISOString();
  for (const k of keysOf(keys)) {
    if (on) outcomes[k] = { kind, at };
    else if (outcomes[k]?.kind === kind) delete outcomes[k];
  }
  await browser.storage.local.set({ [OUTCOMES]: outcomes });
}

/** Takes the vacancy's outcome and rounds away from the browser: they are in its folder now. */
export async function forget(keys: string[]): Promise<void> {
  const { outcomes, rounds } = await userMarks();
  for (const k of keysOf(keys)) delete outcomes[k], delete rounds[k];
  await browser.storage.local.set({ [OUTCOMES]: outcomes, [ROUNDS]: rounds });
}

export async function setRounds(keys: string[], n: number): Promise<void> {
  const { rounds } = await userMarks();
  for (const k of keysOf(keys)) {
    if (n > 0) rounds[k] = n;
    else delete rounds[k];
  }
  await browser.storage.local.set({ [ROUNDS]: rounds });
}
