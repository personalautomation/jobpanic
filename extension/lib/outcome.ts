// Where the user's outcome and interview rounds are kept (the user's decision, 2026-12-05): in the vacancy's application.json
// when it has a folder and the companion answers, so they outlive the browser; else in the browser (lib/duplicates.ts), and
// moved to the folder once there is one and the companion answers (`moveToFolders`, from the dashboard).
import { tr } from '../../shared/i18n.ts';
import type { Outcome, UserOutcome } from '../../shared/marks.ts';
import { type Application, setOutcomeIn } from './companion.ts';
import type { Vacancy } from './dashboard.ts';
import { forget, setOutcome, setRounds } from './duplicates.ts';
import { storeApplication } from './engine-client.ts';
import { loadSettings } from './settings.ts';
import { logProblem } from './problems.ts';

export interface Target {
  /** The analysis (or manual application) the companion finds the folder by. */
  id: string;
  /** The vacancy's addresses and analyses, by which the browser keeps them. */
  keys: string[];
  folder: boolean;
  online: boolean;
  /** The outcome in the folder now. */
  saved?: Outcome;
}

async function inFolder(t: Target, change: { outcome?: Outcome | null; rounds?: number | null }): Promise<Application> {
  const { application } = await setOutcomeIn(await loadSettings(), t.id, change);
  await forget(t.keys);
  await storeApplication(application);
  return application;
}

const needsCompanion = () => new Error(tr('Отметка хранится в папке вакансии: снять её можно, когда компаньон запущен.', 'The mark is kept in the vacancy folder: it can be taken back while the companion runs.'));

/** On: the outcome in place of any other; off: taken away. Returns the application when its folder was changed. */
export async function saveOutcome(t: Target, kind: UserOutcome, on: boolean): Promise<Application | null> {
  if (t.folder && t.online) return inFolder(t, { outcome: on ? { kind, at: new Date().toISOString() } : null });
  if (!on && t.saved?.kind === kind) throw needsCompanion();
  await setOutcome(t.keys, kind, on);
  return null;
}

/** 1 = the default: none kept. */
export async function saveRounds(t: Target, n: number): Promise<Application | null> {
  if (t.folder && t.online) return inFolder(t, { rounds: n > 1 ? n : null });
  await setRounds(t.keys, n > 1 ? n : 0);
  return null;
}

/** The outcomes and rounds the browser keeps for vacancies that have a folder now go there (the newer outcome wins); one that fails is logged and stays. */
export async function moveToFolders(list: Vacancy[]): Promise<Application[]> {
  const moved: Application[] = [];
  for (const v of list.filter((x) => x.folder && (x.browserOutcome || x.browserRounds))) {
    const newer = v.browserOutcome && (!v.savedOutcome || v.browserOutcome.at > v.savedOutcome.at) ? v.browserOutcome : undefined;
    try {
      moved.push(await inFolder({ id: v.id, keys: v.keys, folder: true, online: true }, { ...(newer && { outcome: newer }), ...(v.browserRounds > 1 && { rounds: v.browserRounds }) }));
    } catch (e) {
      void logProblem('outcome not moved to the folder', e, { sessionId: v.id });
    }
  }
  return moved;
}
