import type { Feedback } from '../../shared/feedback.ts';

/** In storage.local, so that every page (side panel, Hirify window, dashboard) sees them and the dashboard sees new ones at once. */
const KEY = 'modelFeedback';

export async function feedbackList(): Promise<Feedback[]> {
  return ((await browser.storage.local.get(KEY))[KEY] as Feedback[] | undefined) ?? [];
}

export async function addFeedback(f: Feedback): Promise<number> {
  const all = [...(await feedbackList()), f];
  await browser.storage.local.set({ [KEY]: all });
  return all.length;
}

/** The user's own score of an analysis: one waits at most, a new one takes its place; undefined takes it back. */
export async function setMyScore(id: string, f: Feedback | undefined): Promise<void> {
  const others = (await feedbackList()).filter((x) => x.id !== id || x.mine === undefined);
  await browser.storage.local.set({ [KEY]: f ? [...others, f] : others });
}

/** After the review got them: those added meanwhile stay. */
export async function forgetFeedback(sent: Feedback[]): Promise<void> {
  const gone = new Set(sent.map((f) => `${f.id} ${f.at}`));
  await browser.storage.local.set({ [KEY]: (await feedbackList()).filter((f) => !gone.has(`${f.id} ${f.at}`)) });
}

/** Calls back with the list now and on every change. */
export function watchFeedback(on: (list: Feedback[]) => void): () => void {
  void feedbackList().then(on);
  const changed = (c: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === 'local' && KEY in c) on((c[KEY].newValue as Feedback[] | undefined) ?? []);
  };
  browser.storage.onChanged.addListener(changed);
  return () => browser.storage.onChanged.removeListener(changed);
}
