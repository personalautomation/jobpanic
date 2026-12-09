// The user's marks of no folder, on disk too (the user's decision, 2026-12-05: what can be lost with the browser goes to
// the disk): the outcomes, interview rounds and "Later" (the Hirify window's) of vacancies without a folder (lib/duplicates.ts), as <root>/user-marks.json (the companion's user-marks.ts). Every change sets the time of
// the browser's copy and sends it; each sync sends it too and takes the disk's when that is newer (a new browser).
import type { Later, UserMarks } from '../../shared/marks.ts';
import { duplicateKey } from './marks-of.ts';
import { CompanionOffline, folders, request } from './companion.ts';
import { logProblem } from './problems.ts';
import { loadSettings, type Settings } from './settings.ts';

const CHANGED = 'userMarksChangedAt';
/** The storage.local keys kept in the file, by its fields. */
const KEYS = { outcomes: 'outcomes', rounds: 'interviewRounds', later: 'later' } as const;
/** The list "Later" of the older builds (until 2026-12-09). */
const OLD_LATER = 'hirifyLater';

/** The older builds' list as attributes of the vacancies: by its page and its analysis. */
export function laterOf(list: unknown[] = []): Record<string, Later> {
  const out: Record<string, Later> = {};
  for (const x of list as { slug?: string; title?: string; id?: string; at?: string; url?: string }[]) {
    const url = x.url ?? (x.slug ? `https://hirify.me/jobs/${x.slug}` : '');
    if (!url) continue;
    const value: Later = { at: x.at ?? '', title: x.title ?? '', url, ...(x.id && { id: x.id }) };
    for (const k of [url, x.id].filter((k): k is string => !!k)) out[duplicateKey(k)] = value;
  }
  return out;
}

async function local(): Promise<UserMarks> {
  const got = await browser.storage.local.get([CHANGED, OLD_LATER, ...Object.values(KEYS)]);
  const later = { ...laterOf(got[OLD_LATER] as unknown[] | undefined), ...((got[KEYS.later] as UserMarks['later'] | undefined) ?? {}) };
  // Turned into the new form: a change, so that the disk gets it (the companion reads `later`).
  const changedAt = got[OLD_LATER] ? new Date().toISOString() : ((got[CHANGED] as string | undefined) ?? '');
  if (got[OLD_LATER]) {
    await browser.storage.local.set({ [KEYS.later]: later, [CHANGED]: changedAt });
    await browser.storage.local.remove(OLD_LATER);
  }
  return {
    changedAt,
    outcomes: (got[KEYS.outcomes] as UserMarks['outcomes'] | undefined) ?? {},
    rounds: (got[KEYS.rounds] as UserMarks['rounds'] | undefined) ?? {},
    later,
  };
}

const SYNCED = 'userMarksSynced';

const write = (d: UserMarks) =>
  browser.storage.local.set({ [CHANGED]: d.changedAt, [KEYS.outcomes]: d.outcomes, [KEYS.rounds]: d.rounds, [KEYS.later]: { ...laterOf(d.hirifyLater), ...d.later } });

/** The disk's with the browser's on top: by key, the newer outcome and "Later". */
function merge(disk: UserMarks, mine: UserMarks): UserMarks {
  const outcomes = { ...disk.outcomes };
  for (const [k, o] of Object.entries(mine.outcomes)) if (!outcomes[k] || o.at >= outcomes[k].at) outcomes[k] = o;
  const later = { ...laterOf(disk.hirifyLater), ...disk.later };
  for (const [k, l] of Object.entries(mine.later ?? {})) if (!later[k] || l.at >= later[k].at) later[k] = l;
  const any = Object.keys(mine.outcomes).length + Object.keys(mine.rounds).length + Object.keys(mine.later ?? {}).length > 0;
  return { changedAt: any ? new Date().toISOString() : disk.changedAt, outcomes, rounds: { ...disk.rounds, ...mine.rounds }, later };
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
