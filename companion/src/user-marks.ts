// The user's marks the browser keeps and that belong to no folder (the extension's lib/user-data.ts): the outcomes and
// interview rounds of vacancies without one, and Hirify's "Later" list. One document of the database (store.ts); the newer copy, the browser's or this one, wins whole (one user,
// one browser: no merging).
import type { UserMarks } from '../../shared/marks.ts';
import { readDoc, write, writeDoc } from './store.ts';

const DOC = 'user-marks';

/** The browser's copy is kept when it is newer (or there is none here); the one in effect is returned. */
export function syncUserMarks(theirs?: UserMarks): UserMarks | null {
  return write(() => {
    const ours = readDoc<UserMarks>(DOC) ?? null;
    if (!theirs || (ours && ours.changedAt >= theirs.changedAt)) return ours;
    writeDoc(DOC, theirs);
    return theirs;
  });
}

