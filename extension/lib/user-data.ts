// The user's marks of no folder: the browser's copy, which works without the companion, and its sync with the companion's
// table (its user-marks.ts; the user's decisions, 2026-12-05: what can be lost with the browser goes to the disk, and
// 2026-12-27: a row a mark). A change is written to the copy and to a queue at once; a sync sends the queue and takes what
// changed on the disk since the last one (`seq`). Of one mark the later change wins.
import type { Later, UserMark, UserMarks, UserMarksAnswer } from '../../shared/marks.ts';
import { MARK_KEYS, duplicateKey } from './marks-of.ts';
import { hirifyPage } from '../../shared/hirify.ts';
import { CompanionOffline, folders, request } from './companion.ts';
import { logProblem } from './problems.ts';
import { loadSettings, type Settings } from './settings.ts';

/** The changes not sent yet, by `what key`. */
const QUEUE = 'userMarksQueue';
/** The companion's counter at the last sync; none before the first one. */
const SEQ = 'userMarksSeq';
/** Set by the builds before 2026-12-27, whose copy was synced whole. */
const OLD_SYNCED = 'userMarksSynced';
const OLD_CHANGED = 'userMarksChangedAt';
/** The list "Later" of the older builds (until 2026-12-09). */
const OLD_LATER = 'hirifyLater';

type Queue = Record<string, UserMark>;
const WHATS = ['outcomes', 'rounds', 'later'] as const;
/** Every page and the background write here: a read-change-write is one at a time. */
const locked = <T>(job: () => Promise<T>): Promise<T> => navigator.locks.request('jobpanic-user-marks', job) as Promise<T>;

/** The browser's copy. */
export async function userData(): Promise<UserMarks> {
  const got = await browser.storage.local.get(Object.values(MARK_KEYS));
  return Object.fromEntries(WHATS.map((w) => [w, got[MARK_KEYS[w]] ?? {}])) as unknown as UserMarks;
}

const put = (copy: UserMarks, m: UserMark) => {
  const list = copy[m.what] as Record<string, UserMark['value']>;
  if (m.value === null) delete list[m.key];
  else list[m.key] = m.value;
};
const stored = (copy: UserMarks) => Object.fromEntries(WHATS.map((w) => [MARK_KEYS[w], copy[w]]));

/** Changes the copy by what `make` says of it now, and sends it when the companion answers. Returns the copy after it. */
export async function changeMarks(make: (now: UserMarks) => Omit<UserMark, 'at'>[]): Promise<UserMarks> {
  const { copy, any } = await locked(async () => {
    const copy = await userData();
    const changes = make(copy);
    if (!changes.length) return { copy, any: false };
    const queue = ((await browser.storage.local.get(QUEUE))[QUEUE] as Queue | undefined) ?? {};
    const now = new Date().toISOString();
    for (const c of changes) {
      const m: UserMark = { ...c, at: (c.value as { at?: string } | null)?.at ?? now };
      put(copy, m);
      queue[`${m.what} ${m.key}`] = m;
    }
    await browser.storage.local.set({ ...stored(copy), [QUEUE]: queue });
    return { copy, any: true };
  });
  if (any)
    void loadSettings()
      .then(syncUserData)
      .catch((e) => logProblem('marks not saved to the disk', e));
  return copy;
}

/** The older builds' list "Later" as attributes of the vacancies: by its page and its analysis. */
async function takeOldLater(): Promise<void> {
  const list = (await browser.storage.local.get(OLD_LATER))[OLD_LATER] as { slug?: string; title?: string; id?: string; at?: string; url?: string }[] | undefined;
  if (!list) return;
  await browser.storage.local.remove(OLD_LATER);
  await changeMarks((now) =>
    list.flatMap((x) => {
      const url = x.url ?? (x.slug ? hirifyPage(x.slug) : '');
      const value: Later = { at: x.at ?? '', title: x.title ?? '', url, ...(x.id && { id: x.id }) };
      return url ? [url, x.id].filter((k): k is string => !!k).map(duplicateKey).filter((key) => !now.later[key]).map((key) => ({ key, what: 'later' as const, value })) : [];
    }));
}

/** Every mark of the copy as a change, but those the disk had by `from` (a copy synced whole before: what is missing there was taken away). */
const allOf = (copy: UserMarks, from: string): UserMark[] =>
  WHATS.flatMap((what) => Object.entries(copy[what]).map(([key, value]) => ({ key, what, value, at: (value as { at?: string }).at ?? '' }))).filter((m) => !from || m.at > from);

/** Sends the changes and takes the disk's. False: the companion did not answer. */
export async function syncUserData(s: Settings): Promise<boolean> {
  try {
    await takeOldLater();
    const got = await browser.storage.local.get([QUEUE, SEQ, OLD_SYNCED]);
    const sent = (got[QUEUE] as Queue | undefined) ?? {};
    const since = got[SEQ] as number | undefined;
    const ask = (changes: UserMark[], after: number) => request<UserMarksAnswer>(s, '/user-marks', { settings: folders(s), changes, since: after }, undefined, undefined, false);
    let answer = await ask(Object.values(sent), since ?? 0);
    // The first sync of this copy, or the disk's was replaced by an older one: all of the copy goes too.
    const first = since === undefined;
    if (first || answer.seq < since) {
      const all = allOf(await userData(), first && got[OLD_SYNCED] ? answer.from : '');
      answer = await ask(all, 0);
    }
    await locked(async () => {
      const queue = ((await browser.storage.local.get(QUEUE))[QUEUE] as Queue | undefined) ?? {};
      for (const [k, m] of Object.entries(sent)) if (queue[k]?.at === m.at && JSON.stringify(queue[k]) === JSON.stringify(m)) delete queue[k];
      const copy = await userData();
      const before = JSON.stringify(copy);
      if (first && got[OLD_SYNCED]) for (const w of WHATS) copy[w] = {}; // the disk's rows are all of them
      // One changed again meanwhile is the browser's: it goes with the next sync.
      for (const m of answer.rows) if (!queue[`${m.what} ${m.key}`]) put(copy, m);
      for (const m of Object.values(queue)) put(copy, m);
      // The pages read the lists again when they change (lib/changes.ts): not for nothing.
      await browser.storage.local.set({ ...(JSON.stringify(copy) !== before && stored(copy)), [QUEUE]: queue, [SEQ]: answer.seq });
      if (first) await browser.storage.local.remove([OLD_SYNCED, OLD_CHANGED]);
    });
    return true;
  } catch (e) {
    if (e instanceof CompanionOffline) return false;
    throw e;
  }
}
