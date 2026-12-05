// The user's marks the browser keeps and that belong to no folder (the extension's lib/user-data.ts): the outcomes and
// interview rounds of vacancies without one, and Hirify's "Later" list. One file, <root>/user-marks.json; the newer copy,
// the browser's or this one, wins whole (one user, one browser: no merging).
import fs from 'node:fs';
import path from 'node:path';
import type { UserMarks } from '../../shared/marks.ts';
import { isMissing } from './vacancy-match.ts';

const fileOf = (rootDir: string) => path.join(rootDir, 'user-marks.json');

/** Damaged: an error, never a new start that would overwrite it. */
export function readUserMarks(rootDir: string): UserMarks | null {
  try {
    return JSON.parse(fs.readFileSync(fileOf(rootDir), 'utf8')) as UserMarks;
  } catch (e) {
    if (isMissing(e)) return null;
    throw e;
  }
}

/** The browser's copy is kept when it is newer (or there is none here); the one in effect is returned. */
export function syncUserMarks(rootDir: string, theirs?: UserMarks): UserMarks | null {
  const ours = readUserMarks(rootDir);
  if (!theirs || (ours && ours.changedAt >= theirs.changedAt)) return ours;
  const file = fileOf(rootDir);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(theirs, null, 2));
  fs.renameSync(`${file}.tmp`, file);
  return theirs;
}
