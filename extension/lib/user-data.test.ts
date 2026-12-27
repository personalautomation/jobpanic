// The marks of no folder between browsers and the companion's table: the companion's own code answers.
import { beforeEach, expect, it, vi } from 'vitest';
import { syncUserMarks, userMarks as onDisk } from '../../companion/src/user-marks.ts';
import { readDoc, writeDoc } from '../../companion/src/store.ts';

type Stored = Record<string, any>;
let stored: Stored;
let up: boolean;
const S = { companionUrl: 'http://companion' } as never;
const A = 'https://a.com/1';

let last: Promise<unknown>;
beforeEach(() => {
  up = true;
  stored = { settings: S };
  last = Promise.resolve();
  vi.stubGlobal('navigator', { locks: { request: (_: string, job: () => Promise<unknown>) => (last = last.then(job, job)) } });
  vi.stubGlobal('browser', {
    storage: { local: {
      get: async (k: string | string[]) => structuredClone(Object.fromEntries([k].flat().filter((x) => x in stored).map((x) => [x, stored[x]]))),
      set: async (v: object) => void Object.assign(stored, structuredClone(v)),
      remove: async (k: string | string[]) => [k].flat().forEach((x) => delete stored[x]),
    } },
    runtime: { getPlatformInfo: async () => ({}) },
  });
  vi.stubGlobal('fetch', async (_: unknown, init?: any) => {
    if (!up) throw new TypeError('connection refused');
    const { changes, since } = JSON.parse(init.body);
    return Response.json(syncUserMarks(changes, since));
  });
});
const { setOutcome, userMarks, forget } = await import('./duplicates.ts');
const { syncUserData } = await import('./user-data.ts');
const sync = () => syncUserData(S);
/** What another browser does meanwhile. */
const inAnother = async (own: Stored, job: () => Promise<unknown>) => {
  const mine = stored;
  stored = own;
  await job();
  await sync();
  stored = mine;
};

it('keeps a mark set without the companion, and sends it when it answers', async () => {
  up = false;
  await setOutcome([A, 's1'], 'notMine', true);
  expect(await sync()).toBe(false);
  expect((await userMarks()).outcomes[A]).toMatchObject({ kind: 'notMine' });
  up = true;
  expect(await sync()).toBe(true);
  expect(Object.keys(onDisk().outcomes)).toEqual([A, 's1']);
  expect(stored.userMarksQueue).toEqual({});
});

it('two browsers keep each other\'s marks, and what one takes away goes from both', async () => {
  const other: Stored = { settings: S };
  await setOutcome([A], 'gone', true);
  await sync();
  await inAnother(other, () => setOutcome(['s2'], 'duplicate', true));
  await sync();
  expect(Object.keys((await userMarks()).outcomes).sort()).toEqual([A, 's2']);
  await inAnother(other, () => forget([A]));
  await sync();
  expect(Object.keys((await userMarks()).outcomes)).toEqual(['s2']);
});

it('of a copy synced whole before takes the disk\'s, with only what it changed after it', async () => {
  const o = (at: string) => ({ kind: 'gone' as const, at });
  syncUserMarks([{ key: 'kept', what: 'outcomes', at: '2026-12-01', value: o('2026-12-01') }]);
  writeDoc('user-marks-from', '2026-12-10');
  Object.assign(stored, { userMarksSynced: true, userMarksChangedAt: 'x', outcomes: { kept: o('2026-12-01'), 'taken away elsewhere': o('2026-12-02'), new: o('2026-12-11') } });
  await sync();
  expect(Object.keys((await userMarks()).outcomes).sort()).toEqual(['kept', 'new']);
  expect(Object.keys(onDisk().outcomes).sort()).toEqual(['kept', 'new']);
  expect(stored).not.toHaveProperty('userMarksSynced');
  expect(readDoc('user-marks-from')).toBe('2026-12-10');
});

it('gives all of its marks to a disk replaced by an older copy', async () => {
  await setOutcome([A], 'gone', true);
  await sync();
  stored.userMarksSeq = 50;
  await sync();
  expect(stored.userMarksSeq).toBe(1);
  expect(Object.keys((await userMarks()).outcomes)).toEqual([A]);
});
