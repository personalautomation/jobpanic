import type { ScoreFeedback } from '../../shared/score-feedback.ts';

/** In storage.local, so that every page (side panel, Hirify window, dashboard) sees them and the dashboard sees new ones at once. */
const KEY = 'scoreFeedback';

export async function scoreFeedback(): Promise<ScoreFeedback[]> {
  return ((await browser.storage.local.get(KEY))[KEY] as ScoreFeedback[] | undefined) ?? [];
}

export async function addScoreFeedback(f: ScoreFeedback): Promise<number> {
  const all = [...(await scoreFeedback()), f];
  await browser.storage.local.set({ [KEY]: all });
  return all.length;
}

/** After the review got them: those added meanwhile stay. */
export async function forgetScoreFeedback(sent: ScoreFeedback[]): Promise<void> {
  const gone = new Set(sent.map((f) => `${f.id} ${f.at}`));
  await browser.storage.local.set({ [KEY]: (await scoreFeedback()).filter((f) => !gone.has(`${f.id} ${f.at}`)) });
}

/** Calls back with the list now and on every change. */
export function watchScoreFeedback(on: (list: ScoreFeedback[]) => void): () => void {
  void scoreFeedback().then(on);
  const changed = (c: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === 'local' && KEY in c) on((c[KEY].newValue as ScoreFeedback[] | undefined) ?? []);
  };
  browser.storage.onChanged.addListener(changed);
  return () => browser.storage.onChanged.removeListener(changed);
}
