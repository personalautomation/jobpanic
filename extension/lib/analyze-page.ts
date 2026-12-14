// An analysis of a page captured some other way than from a tab (the Hirify queue: the text from Hirify's API): a
// repeat from the browser's memory, else the API from the browser, else the companion, as the side panel does (App.tsx
// run, which also shows the answer before the companion saved it).
import { type AnalyzeResponse, analyze, insteadOfBrowser } from './companion.ts';
import { type Checked, type LocalAnswer, type Saved, analyzeDirect, checkRepeat, recall, saveDirect, syncMemory } from './engine-client.ts';
import type { PageCapture } from './extract.ts';
import { logProblem, withDetails } from './problems.ts';
import { loadSettings } from './settings.ts';

const NO_PREVIOUS: AnalyzeResponse['previous'] = { sameCount: 0, matches: [], application: null, sent: [] };
/** The browser's answer as the companion's: without what only the companion knows. */
export const fromLocal = (a: LocalAnswer): AnalyzeResponse => ({ ...a, cvFile: '', previous: NO_PREVIOUS, source: a.source ?? null });

const OFFLINE = { offline: true } as const;
/** What the companion says about a repeat, and its saving of an analysis just made; an error is logged and counts as off. */
export const checked = (page: PageCapture, since?: string): Promise<Checked> => checkRepeat(page, since).catch((e) => (void logProblem('repeat not checked', e), OFFLINE));
export const saved = (clientId: string): Promise<Saved> => saveDirect(clientId).catch((e) => (void logProblem('not saved by the companion', e), OFFLINE));

export type AnalyzeStep = 'repeat' | 'claude' | 'companion';
/** `ok`: the companion's answer (status, folder, buttons); otherwise the browser's own. */
export interface Analysed { data: AnalyzeResponse; link: 'ok' | 'offline' | 'unsaved' }

/** Throws what to tell the user. `force`: analysed again, never a repeat. */
export async function analyzePage(page: PageCapture, step: (s: AnalyzeStep) => void = () => {}, force = false): Promise<Analysed> {
  /** The companion's answer to a repeat; null when it was deleted from the log meanwhile. */
  const settled = async (local: LocalAnswer): Promise<Analysed | null> => {
    const r = await checked(page);
    if ('answer' in r) return { data: r.answer, link: 'ok' };
    return 'offline' in r ? { data: fromLocal(local), link: 'offline' } : null;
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
      // The companion's copy of this very analysis, the answer of its saving. Never /repeat for one just made: it
      // answers every saved analysis as a repeat ("analysed before, the same address"), this one too. Sent by another
      // flush meanwhile (rare): the browser's own copy, the companion's at the next showing.
      const { clientId } = made.data;
      const r = await saved(clientId!);
      void syncMemory();
      if ('answer' in r && r.answer.clientId === clientId) return { data: r.answer, link: 'ok' };
      return { data: fromLocal(made.data), link: 'offline' };
    }
    refused = made.useCompanion;
  }
  step('companion');
  const data = await insteadOfBrowser(refused, analyze(settings, page, force));
  void syncMemory();
  return { data, link: 'ok' };
}
