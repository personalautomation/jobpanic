// Vacancies the user marked "Duplicate" (the user's decision, 2026-12-02: it fits, but an application was sent already,
// so there is nothing to do): in the Hirify queue's window and on the vacancy's page. Kept in the browser by the
// canonical addresses and the analyses' ids of the vacancy (a repeat found by its text has another address); the
// dashboard shows them grey, stage "Duplicate".
import { canonicalUrl } from '../../shared/urls.ts';

const KEY = 'duplicates';
/** "Not mine" (the user's decision, 2026-12-03): set on the vacancy's page; the dashboard shows it as unfit. */
const NOT_MINE = 'notMine';

/** An address by its canonical form, an analysis by its id. */
export const duplicateKey = (k: string) => (/^https?:/.test(k) ? canonicalUrl(k) : k);

/** "Taken down" (the user's decision, 2026-12-04): the vacancy is closed; the dashboard shows it with the stage "gone". */
const GONE = 'gone';

const load = async (key: string): Promise<string[]> => ((await browser.storage.local.get(key))[key] as string[] | undefined) ?? [];
/** All the user's marks, for `vacancies`. */
export const userMarks = async () => {
  const got = await browser.storage.local.get([KEY, NOT_MINE, GONE]);
  const list = (key: string) => (got[key] as string[] | undefined) ?? [];
  return { duplicates: list(KEY), notMine: list(NOT_MINE), gone: list(GONE) };
};
/** Any of the keys (addresses or ids) is in the list of a mark. */
export const isMarked = (list: string[], keys: string[]) => keys.some((k) => !!duplicateKey(k) && list.includes(duplicateKey(k)));
/** The keys whose change changes them, for `storage.onChanged`. */
export const USER_MARKS = [KEY, NOT_MINE, GONE];

/** On: every key is added; off: every one is taken away, so no other key of the vacancy keeps it marked. */
async function set(key: string, keys: string[], on: boolean): Promise<void> {
  const mine = new Set(keys.map(duplicateKey).filter(Boolean)); // a list's address has no key ('')
  const list = (await load(key)).filter((k) => !mine.has(k));
  await browser.storage.local.set({ [key]: on ? [...list, ...mine] : list });
}
export const setDuplicate = (keys: string[], on: boolean) => set(KEY, keys, on);
export const setNotMine = (keys: string[], on: boolean) => set(NOT_MINE, keys, on);
export const setGone = (keys: string[], on: boolean) => set(GONE, keys, on);
