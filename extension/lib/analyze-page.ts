// An analysis of a page captured some other way than from a tab (the dashboard's Hirify queue: the text from Hirify's
// API): a repeat from the browser's memory, else the API from the browser, else the companion, as the side panel does
// (App.tsx run, which also shows each step and the answer before the companion saved it).
import { type AnalyzeResponse, analyze, insteadOfBrowser } from './companion.ts';
import { type LocalAnswer, analyzeDirect, checkRepeat, recall, saveDirect, syncMemory } from './engine-client.ts';
import type { PageCapture } from './extract.ts';
import { logProblem, withDetails } from './problems.ts';
import { loadSettings } from './settings.ts';

const NO_PREVIOUS: AnalyzeResponse['previous'] = { sameCount: 0, matches: [], application: null, sent: [] };
/** The browser's answer as the companion's: without what only the companion knows. */
export const fromLocal = (a: LocalAnswer): AnalyzeResponse => ({ ...a, cvFile: '', previous: NO_PREVIOUS, source: a.source ?? null });

export type AnalyzeStep = 'repeat' | 'claude' | 'companion';

/** The companion's answer when it has the analysis, else the browser's. Throws what to tell the user. */
export async function analyzePage(page: PageCapture, step: (s: AnalyzeStep) => void = () => {}): Promise<AnalyzeResponse> {
  const settled = async (local: LocalAnswer) => {
    const checked = await checkRepeat(page).catch((e) => (void logProblem('repeat not checked', e), null));
    return checked && 'answer' in checked ? checked.answer : fromLocal(local);
  };
  step('repeat');
  const known = await recall(page);
  if (known) return settled(known);
  const settings = await loadSettings();
  let refused: string | undefined;
  if (settings.provider === 'api' && settings.apiKey) {
    step('claude');
    const made = await analyzeDirect(page);
    if ('error' in made) throw withDetails(new Error(made.error), { logged: true });
    if ('data' in made) {
      if (made.unsaved) return fromLocal(made.data);
      await saveDirect(made.data.clientId!).catch((e) => void logProblem('not saved by the companion', e));
      void syncMemory();
      return settled(made.data);
    }
    refused = made.useCompanion;
  }
  step('companion');
  const data = await insteadOfBrowser(refused, analyze(settings, page));
  void syncMemory();
  return data;
}
