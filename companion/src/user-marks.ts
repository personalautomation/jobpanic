// The user's marks the browser keeps and that belong to no folder (the extension's lib/user-data.ts): the outcomes and
// interview rounds of vacancies without one, and Hirify's "Later" list. One document of the database (store.ts;
// <root>/user-marks.json before it, read in at the start); the newer copy, the browser's or this one, wins whole (one user,
// one browser: no merging). `rootDir`: the root they belong to.
import fs from 'node:fs';
import path from 'node:path';
import type { UserMarks } from '../../shared/marks.ts';
import { readDoc, write, writeDoc } from './store.ts';
import { isMissing } from './vacancy-match.ts';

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
export function importUserMarks(rootDir: string): void {
  const file = path.join(rootDir, 'user-marks.json');
  try {
    syncUserMarks(rootDir, JSON.parse(fs.readFileSync(file, 'utf8')));
    fs.rmSync(file);
  } catch (e) {
    if (!isMissing(e)) console.warn(`user-marks.json not read in: ${(e as Error)?.name ?? 'error'}`);
  }
}
