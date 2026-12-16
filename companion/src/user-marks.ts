// The user's marks the browser keeps and that belong to no folder (the extension's lib/user-data.ts): the outcomes and
// interview rounds of vacancies without one, and Hirify's "Later" list. One document of the database (store.ts;
// <root>/user-marks.json before it, read in at the start); the newer copy, the browser's or this one, wins whole (one user,
// one browser: no merging). `rootDir`: the root they belong to.
import path from 'node:path';
import type { UserMarks } from '../../shared/marks.ts';
import { readDoc, readIn, write, writeDoc } from './store.ts';

const DOC = 'user-marks';

/** The browser's copy is kept when it is newer (or there is none here); the one in effect is returned. */
export function syncUserMarks(_rootDir: string, theirs?: UserMarks): UserMarks | null {
  return write(() => {
    const ours = readDoc<UserMarks>(DOC) ?? null;
    if (!theirs || (ours && ours.changedAt >= theirs.changedAt)) return ours;
    writeDoc(DOC, theirs);
    return theirs;
  });
}

/** At the start: <root>/user-marks.json of before the database read in (the newer copy wins) and removed. */
export const importUserMarks = (rootDir: string) => void readIn(path.join(rootDir, 'user-marks.json'), (text) => syncUserMarks(rootDir, JSON.parse(text)));
