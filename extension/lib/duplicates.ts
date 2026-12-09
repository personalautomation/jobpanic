// The user's own outcomes of a vacancy, kept in the browser by the canonical addresses and the analyses' ids of the
// vacancy (a repeat found by its text has another address). One outcome a vacancy (the user's decision, 2026-12-05):
// a new one replaces the old, and the dashboard weighs it by its time against the refusal and the interview
// (lib/dashboard.ts). "Duplicate" (2026-12-02): it fits, but an application was sent already; "Not mine" (2026-12-03);
// "Taken down" (2026-12-04): the vacancy is closed; "Offer" and "Withdrawn" (2026-12-05): once sent. Also the number of
// interview rounds, set by hand (one when only the mark is there).
// With a folder, they are kept in its application.json instead (`lib/outcome.ts`); here those of vacancies without one, those
// set while the companion was off, and those of the decision bar and the Hirify window (which do not know the folder), until
// the dashboard moves them there.
import type { Later, Outcome, UserOutcome } from '../../shared/marks.ts';
import { changed, laterOf } from './user-data.ts';

import { type UserMarks, duplicateKey } from './marks-of.ts';

export type { Outcome, UserOutcome, UserMarks };
export { duplicateKey, outcomeOf, roundsOf } from './marks-of.ts';

const OUTCOMES = 'outcomes';
const ROUNDS = 'interviewRounds';
const LATER = 'later';
/** The lists of the older builds, moved into `outcomes` when read; in the order they counted (a key on two keeps the first). */
const OLD = { gone: 'gone', duplicates: 'duplicate', notMine: 'notMine' } as const;

const keysOf = (keys: string[]) => [...new Set(keys.map(duplicateKey).filter(Boolean))]; // a list's address has no key ('')

/** All the user's marks, for `vacancies`. */
export async function userMarks(): Promise<UserMarks> {
  const got = await browser.storage.local.get([OUTCOMES, ROUNDS, ...Object.keys(OLD)]);
  const outcomes = { ...((got[OUTCOMES] as Record<string, Outcome> | undefined) ?? {}) };
  const old = Object.keys(OLD).filter((k) => k in got);
  if (old.length) {
    // Older than anything, as they counted: a refusal, an interview or a sending wins over them.
    for (const k of old) for (const key of (got[k] as string[]) ?? []) outcomes[key] ??= { kind: OLD[k as keyof typeof OLD], at: '' };
    await browser.storage.local.set({ [OUTCOMES]: outcomes });
    await browser.storage.local.remove(old);
    await changed();
  }
  return { outcomes, rounds: (got[ROUNDS] as Record<string, number> | undefined) ?? {} };
}

/** "Later" of the Hirify window, by the vacancy's keys (lib/user-data.ts turns the older list into it on the first sync). */
export async function laterMarks(): Promise<Record<string, Later>> {
  const got = await browser.storage.local.get([LATER, 'hirifyLater']);
  return { ...laterOf(got.hirifyLater as unknown[] | undefined), ...((got[LATER] as Record<string, Later> | undefined) ?? {}) };
}

/** On: "Later" on every key of the vacancy; off: taken away from every key of the page `url` it was put off with. */
export async function setLater(keys: string[], value: Omit<Later, 'at'>, on: boolean): Promise<Record<string, Later>> {
  const later = await laterMarks();
  if (on) for (const k of keysOf(keys)) later[k] = { ...value, at: new Date().toISOString() };
  else for (const [k, l] of Object.entries(later)) if (l.url === value.url || keysOf(keys).includes(k)) delete later[k];
  await browser.storage.local.set({ [LATER]: later });
  await changed();
  return later;
}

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
  await changed();
}

/** Takes the vacancy's outcome and rounds away from the browser: they are in its folder now. */
export async function forget(keys: string[]): Promise<void> {
  const { outcomes, rounds } = await userMarks();
  const mine = keysOf(keys).filter((k) => k in outcomes || k in rounds);
  if (!mine.length) return; // nothing kept here: no write, no tick in every open page, no copy to the disk
  for (const k of mine) delete outcomes[k], delete rounds[k];
  await browser.storage.local.set({ [OUTCOMES]: outcomes, [ROUNDS]: rounds });
  await changed();
}
