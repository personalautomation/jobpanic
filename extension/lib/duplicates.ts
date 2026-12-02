// Vacancies the user marked "Duplicate" (the user's decision, 2026-12-02: it fits, but an application was sent already,
// so there is nothing to do): in the Hirify queue's window and on the vacancy's page. Kept in the browser by the
// canonical addresses and the analyses' ids of the vacancy (a repeat found by its text has another address); the
// dashboard shows them grey, stage "Duplicate".
import { canonicalUrl } from '../../shared/urls.ts';

const KEY = 'duplicates';

/** An address by its canonical form, an analysis by its id. */
export const duplicateKey = (k: string) => (/^https?:/.test(k) ? canonicalUrl(k) : k);

export const loadDuplicates = async (): Promise<string[]> => ((await browser.storage.local.get(KEY))[KEY] as string[] | undefined) ?? [];

/** On: every key is added; off: every one is taken away, so no other key of the vacancy keeps it marked. */
export async function setDuplicate(keys: string[], on: boolean): Promise<void> {
  const mine = new Set(keys.filter(Boolean).map(duplicateKey));
  const list = (await loadDuplicates()).filter((k) => !mine.has(k));
  await browser.storage.local.set({ [KEY]: on ? [...list, ...mine] : list });
}
