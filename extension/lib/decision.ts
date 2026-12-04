// A vacancy analysed must get an outcome before its tab is closed (the user's decision, 2026-12-04): sent, not mine,
// a duplicate (applied before), taken down, or "later" (only for this time: the next analysis asks again); "the same
// vacancy as another one" (joined) lets this tab go as "later" does: the vacancy it joined has the outcome, or is asked
// for. Chrome lets no extension forbid closing a tab, so: the page's own "Leave site?" (its words cannot be changed, and
// it comes only after a click on the page), and a tab closed all the same opens the vacancy's page (or the Hirify window)
// again, which asks the same. The model's "not mine at all" needs no answer.
import { type Vacancy, isDecided, vacancies } from './dashboard.ts';
import type { Dashboard } from './engine-client.ts';
import { userMarks } from './duplicates.ts';

/** A tab held until the vacancy has its outcome: the analysis, and the page to open when the tab is closed all the same. */
export interface Hold {
  ids: string[];
  /** The ids and canonical addresses the browser's marks are kept by: for an analysis the browser has no row of. */
  keys: string[];
  reopen: string;
}

const holdKey = (tabId: number) => `hold:${tabId}`;

export const getHold = async (tabId: number): Promise<Hold | undefined> => (await browser.storage.session.get(holdKey(tabId)))[holdKey(tabId)] as Hold | undefined;

/** The dashboard's row of the analysis; none when it is not known yet (then it has no outcome either). */
export async function rowOf(data: Dashboard, ids: string[]): Promise<Vacancy | undefined> {
  const list = vacancies({ ...data, ...(await userMarks()) });
  return list.find((v) => ids.some((id) => id && v.ids.includes(id)));
}

/** By its row; without one (not in the browser's copy yet, or never: `unsaved`), by the user's marks on its keys. */
export async function decided(data: Dashboard, hold: Pick<Hold, 'ids' | 'keys'>): Promise<boolean> {
  const row = await rowOf(data, hold.ids);
  if (row) return isDecided(row);
  const marks = await userMarks();
  return [marks.duplicates, marks.notMine, marks.gone].some((list) => hold.keys.some((k) => k && list.includes(k)));
}

/** The vacancy's page that asks for the outcome. */
export const decidePage = (id: string) => `${browser.runtime.getURL('/vacancy.html')}?id=${encodeURIComponent(id)}&decide=1`;

/** `page`: the tab shows a site (not one of ours, which keeps its own "Leave site?"): the guard goes into it. */
export async function holdTab(tabId: number, hold: Hold, page: boolean): Promise<void> {
  await browser.storage.session.set({ [holdKey(tabId)]: hold });
  if (page) await guardPage(tabId, true);
}

export async function releaseTab(tabId: number, page: boolean): Promise<void> {
  await browser.storage.session.remove(holdKey(tabId));
  if (page) await guardPage(tabId, false);
}

/**
 * "Leave site?" in the page itself, on or off. Not after a click or Enter on the page in the last seconds: that is a
 * link or a form (to apply), not closing the tab. Best effort: a page that refuses scripts has none.
 */
export const guardPage = (tabId: number, on: boolean) =>
  browser.scripting
    .executeScript({ target: { tabId }, world: 'MAIN', args: [on], func: guard })
    .then(() => undefined, () => undefined);

function guard(on: boolean) {
  const w = window as unknown as { __jobpanicHold?: boolean; __jobpanicGuard?: boolean };
  w.__jobpanicHold = on;
  if (w.__jobpanicGuard) return;
  w.__jobpanicGuard = true;
  let last = 0;
  const touch = () => void (last = Date.now());
  addEventListener('pointerdown', touch, true);
  addEventListener('submit', touch, true);
  addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && touch(), true);
  addEventListener('beforeunload', (e) => {
    if (!w.__jobpanicHold || Date.now() - last < 5000) return;
    e.preventDefault();
    e.returnValue = '';
  });
}
