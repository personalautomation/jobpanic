// An analysis of a page captured some other way than from a tab (the Hirify queue: the text from Hirify's API): a
// repeat from the browser's memory, else the API from the browser, else the companion, as the side panel does (App.tsx
// run, which also shows the answer before the companion saved it).
import { type AnalyzeResponse, analyze, insteadOfBrowser } from './companion.ts';
import { type LocalAnswer, analyzeDirect, checkRepeat, recall, saveDirect, syncMemory } from './engine-client.ts';
import type { PageCapture } from './extract.ts';
import { logProblem, withDetails } from './problems.ts';
import { loadSettings } from './settings.ts';

const NO_PREVIOUS: AnalyzeResponse['previous'] = { sameCount: 0, matches: [], application: null, sent: [] };
/** The browser's answer as the companion's: without what only the companion knows. */
export const fromLocal = (a: LocalAnswer): AnalyzeResponse => ({ ...a, cvFile: '', previous: NO_PREVIOUS, source: a.source ?? null });

/** The companion's copy of an analysis just made, found by /repeat (which calls every saved one a repeat): shown as new. */
export const asNew = (a: AnalyzeResponse): AnalyzeResponse => ({ ...a, cached: false, cachedAt: undefined, cachedBy: undefined });

export type AnalyzeStep = 'repeat' | 'claude' | 'companion';
/** `ok`: the companion's answer (status, folder, buttons); otherwise the browser's own. */
export interface Analysed { data: AnalyzeResponse; link: 'ok' | 'offline' | 'unsaved' }

/** Throws what to tell the user. `force`: analysed again, never a repeat. */
export async function analyzePage(page: PageCapture, step: (s: AnalyzeStep) => void = () => {}, force = false): Promise<Analysed> {
  /** The companion's answer when it has this one; null when it was deleted from the log meanwhile. */
  const settled = async (local: LocalAnswer): Promise<Analysed | null> => {
    const checked = await checkRepeat(page).catch((e) => (void logProblem('repeat not checked', e), { offline: true as const }));
    if ('answer' in checked && (!local.clientId || checked.answer.clientId === local.clientId || local.cached)) return { data: checked.answer, link: 'ok' };
    return 'answer' in checked || 'offline' in checked ? { data: fromLocal(local), link: 'offline' } : null;
  };
  if (!force) {
    step('repeat');
    const known = await recall(page);
    // Deleted from the log meanwhile: analysed again, as in the panel.
    const shown = known && (await settled(known));
    if (shown) return shown;
  }
  const settings = await loadSettings();
  let refused: string | undefined;
  if (settings.provider === 'api' && settings.apiKey) {
    step('claude');
    const made = await analyzeDirect(page);
    if ('error' in made) throw withDetails(new Error(made.error), { logged: true });
    if ('data' in made) {
      if (made.unsaved) return { data: fromLocal(made.data), link: 'unsaved' };
      // The companion's copy of this very analysis, as the panel takes it (App.tsx run). Never /repeat for one just
      // made: it answers every saved analysis as a repeat ("analysed before, the same address"), this one too.
      const { clientId } = made.data;
      const saved = await saveDirect(clientId!).catch((e) => (void logProblem('not saved by the companion', e), { offline: true as const }));
      void syncMemory();
      if ('answer' in saved && saved.answer.clientId === clientId) return { data: saved.answer, link: 'ok' };
      // Sent by another flush meanwhile: found as a repeat, shown as the new analysis it is.
      const found = 'sent' in saved ? await checkRepeat(page).catch(() => ({ offline: true as const })) : saved;
      if ('answer' in found && found.answer.clientId === clientId) return { data: asNew(found.answer), link: 'ok' };
      return { data: fromLocal(made.data), link: 'offline' };
    }
    refused = made.useCompanion;
  }
  step('companion');
  const data = await insteadOfBrowser(refused, analyze(settings, page, force));
  void syncMemory();
  return { data, link: 'ok' };
}
