// The user's marks of no folder, on disk too (the user's decision, 2026-12-05: what can be lost with the browser goes to
// the disk): the outcomes and interview rounds of vacancies without a folder (lib/duplicates.ts) and Hirify's "Later"
// list (lib/hirify-queue.ts), as <root>/user-marks.json (the companion's user-marks.ts). Every change sets the time of
// the browser's copy and sends it; each sync sends it too and takes the disk's when that is newer (a new browser).
import type { Outcome } from '../../shared/marks.ts';
import { CompanionOffline, folders, request } from './companion.ts';
import { logProblem } from './problems.ts';
import { loadSettings, type Settings } from './settings.ts';

interface UserMarks {
  changedAt: string;
  outcomes: Record<string, Outcome>;
  rounds: Record<string, number>;
  hirifyLater: unknown[];
}

const CHANGED = 'userMarksChangedAt';
/** The storage.local keys kept in the file, by its fields. */
const KEYS = { outcomes: 'outcomes', rounds: 'interviewRounds', hirifyLater: 'hirifyLater' } as const;

async function local(): Promise<UserMarks> {
  const got = await browser.storage.local.get([CHANGED, ...Object.values(KEYS)]);
  return {
    changedAt: (got[CHANGED] as string | undefined) ?? '',
    outcomes: (got[KEYS.outcomes] as UserMarks['outcomes'] | undefined) ?? {},
    rounds: (got[KEYS.rounds] as UserMarks['rounds'] | undefined) ?? {},
    hirifyLater: (got[KEYS.hirifyLater] as unknown[] | undefined) ?? [],
  };
}

const SYNCED = 'userMarksSynced';

const write = (d: UserMarks) =>
  browser.storage.local.set({ [CHANGED]: d.changedAt, [KEYS.outcomes]: d.outcomes, [KEYS.rounds]: d.rounds, [KEYS.hirifyLater]: d.hirifyLater });

/** The disk's with the browser's on top: by key, the newer outcome; "Later" by its vacancy. */
function merge(disk: UserMarks, mine: UserMarks): UserMarks {
  const outcomes = { ...disk.outcomes };
  for (const [k, o] of Object.entries(mine.outcomes)) if (!outcomes[k] || o.at >= outcomes[k].at) outcomes[k] = o;
  const slug = (x: unknown) => (x as { slug?: string })?.slug;
  const later = [...mine.hirifyLater, ...disk.hirifyLater.filter((x) => !mine.hirifyLater.some((y) => slug(y) === slug(x)))];
  const any = Object.keys(mine.outcomes).length + Object.keys(mine.rounds).length + mine.hirifyLater.length > 0;
  return { changedAt: any ? new Date().toISOString() : disk.changedAt, outcomes, rounds: { ...disk.rounds, ...mine.rounds }, hirifyLater: later };
}

/**
 * Sends the browser's copy; takes the disk's when it is newer. Before the first sync of this browser (a new one, or the
 * first build that keeps them) the disk's is taken first and the browser's put on top: a mark set meanwhile must not
 * replace them all. False: the companion did not answer.
 */
export async function syncUserData(s: Settings): Promise<boolean> {
  try {
    let mine = await local();
    if (!(await browser.storage.local.get(SYNCED))[SYNCED]) {
      const { data } = await request<{ data: UserMarks | null }>(s, '/user-marks', { settings: folders(s) });
      if (data) await write((mine = merge(data, mine)));
      await browser.storage.local.set({ [SYNCED]: true });
    }
    const { data } = await request<{ data: UserMarks | null }>(s, '/user-marks', { settings: folders(s), data: mine });
    if (data && data.changedAt > mine.changedAt) await write(data);
    return true;
  } catch (e) {
    if (e instanceof CompanionOffline) return false;
    throw e;
  }
}

/** After a change of any of them: its time, and the copy to the disk when the companion answers. */
export async function changed(): Promise<void> {
  await browser.storage.local.set({ [CHANGED]: new Date().toISOString() });
  void loadSettings()
    .then(syncUserData)
    .catch((e) => logProblem('marks not saved to the disk', e));
}
