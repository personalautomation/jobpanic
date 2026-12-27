// The user's own outcomes of a vacancy, kept in the browser by the canonical addresses and the analyses' ids of the
// vacancy (a repeat found by its text has another address). One outcome a vacancy (the user's decision, 2026-12-05):
// a new one replaces the old, and the dashboard weighs it by its time against the refusal and the interview
// (lib/dashboard.ts). "Duplicate" (2026-12-02): it fits, but an application was sent already; "Not mine" (2026-12-03);
// "Taken down" (2026-12-04): the vacancy is closed; "Offer" and "Withdrawn" (2026-12-05): once sent. Also the number of
// interview rounds, set by hand (one when only the mark is there).
// With a folder, they are kept in its application instead (`lib/outcome.ts`); here those of vacancies without one, those
// set while the companion was off, and those of the decision bar and the Hirify window (which do not know the folder), until
// the dashboard moves them there.
import type { Later, Outcome, UserOutcome } from '../../shared/marks.ts';
import { changeMarks, userData } from './user-data.ts';
import { type UserMarks, duplicateKey } from './marks-of.ts';

export type { Outcome, UserOutcome, UserMarks };
export { duplicateKey, outcomeOf, roundsOf } from './marks-of.ts';

/** The lists of the older builds, moved into `outcomes` when read; in the order they counted (a key on two keeps the first). */
const OLD = { gone: 'gone', duplicates: 'duplicate', notMine: 'notMine' } as const;

const keysOf = (keys: string[]) => [...new Set(keys.map(duplicateKey).filter(Boolean))]; // a list's address has no key ('')

/** All the user's marks, for `vacancies`. */
export async function userMarks(): Promise<UserMarks> {
  const got = await browser.storage.local.get(Object.keys(OLD));
  const old = Object.keys(OLD).filter((k) => k in got) as (keyof typeof OLD)[];
  if (!old.length) return userData();
  // Older than anything, as they counted: a refusal, an interview or a sending wins over them.
  const of = new Map(old.toReversed().flatMap((k) => ((got[k] as string[]) ?? []).map((key) => [key, OLD[k]] as const)));
  const out = await changeMarks((now) => [...of].filter(([key]) => !now.outcomes[key]).map(([key, kind]) => ({ key, what: 'outcomes', value: { kind, at: '' } })));
  await browser.storage.local.remove(old);
  return out;
}

/** "Later" of the Hirify window, by the vacancy's keys. */
export const laterMarks = async (): Promise<Record<string, Later>> => (await userData()).later;

/** On: "Later" on every key of the vacancy; off: taken away from every key of the page `url` it was put off with. */
export async function setLater(keys: string[], value: Omit<Later, 'at'>, on: boolean): Promise<Record<string, Later>> {
  const mine = keysOf(keys);
  const at = new Date().toISOString();
  const { later } = await changeMarks((now) =>
    on ? mine.map((key) => ({ key, what: 'later', value: { ...value, at } }))
    : Object.entries(now.later).filter(([k, l]) => l.url === value.url || mine.includes(k)).map(([key]) => ({ key, what: 'later', value: null })));
  return later;
}

/** On: the outcome on every key, in place of any other; off: taken away from every key that has it. */
export async function setOutcome(keys: string[], kind: UserOutcome, on: boolean): Promise<void> {
  const at = new Date().toISOString();
  await changeMarks((now) => keysOf(keys).filter((k) => on || now.outcomes[k]?.kind === kind).map((key) => ({ key, what: 'outcomes', value: on ? { kind, at } : null })));
}

/** Takes the vacancy's outcome and rounds away from the browser: they are in its folder now. */
export async function forget(keys: string[]): Promise<void> {
  await changeMarks((now) => (['outcomes', 'rounds'] as const).flatMap((what) => keysOf(keys).filter((k) => k in now[what]).map((key) => ({ key, what, value: null }))));
}
