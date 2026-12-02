// Vacancies the user marked "Duplicate" (the user's decision, 2026-12-02: it fits, but an application was sent already,
// so there is nothing to do): in the Hirify queue's window and on the vacancy's page. Kept in the browser by the
// canonical address of the analysed page; the dashboard shows them grey, stage "Duplicate".
import { canonicalUrl } from '../../shared/urls.ts';

const KEY = 'duplicates';

export const loadDuplicates = async (): Promise<string[]> => ((await browser.storage.local.get(KEY))[KEY] as string[] | undefined) ?? [];

export async function setDuplicate(url: string, on: boolean): Promise<void> {
  const key = canonicalUrl(url);
  const list = (await loadDuplicates()).filter((u) => u !== key);
  await browser.storage.local.set({ [KEY]: on ? [...list, key] : list });
}
