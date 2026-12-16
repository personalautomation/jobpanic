// What the page of a vacancy can open on the computer. It names a thing, never a path: the files are found here, and they
// are only a resume (.docx) and changes.md, never an attachment. The vacancy's and the letters' texts are in the database:
// the page shows them (and edits the vacancy's).
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../../shared/i18n.ts';
import type { OpenTarget } from '../../shared/open.ts';
import type { ApplicationRef } from './applications.ts';

/** Inside its folder, whatever the name says; of this type only. */
function inside(folder: string | undefined, name: string | undefined, type: '.docx' | '.md'): string[] {
  return folder && name && path.extname(name).toLowerCase() === type ? [path.join(folder, path.basename(name))] : [];
}

/** The file or folder to open. `sessionDir`: of the analysis asked for, null when it was deleted. */
export function openPath({ what }: OpenTarget, ref: ApplicationRef | null, sessionDir: string | null): string {
  const folder = ref?.folder;
  const places: Record<OpenTarget['what'], () => string[]> = {
    folder: () => (folder ? [folder] : []),
    resume: () => inside(folder, ref?.app.cvFile, '.docx'),
    changes: () => inside(folder, 'changes.md', '.md'),
    analysis: () => (sessionDir ? [sessionDir] : []),
  };
  const found = Object.hasOwn(places, what) && places[what]().find((p) => fs.existsSync(p));
  if (!found) throw new Error(tr('Этого файла или папки уже нет.', 'This file or folder is not there any more.'));
  return found;
}
