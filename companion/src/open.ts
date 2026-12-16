// What the page of a vacancy can open on the computer. It names a thing, never a path: the files are found here, and they are
// only a resume (.docx) and the texts saved by the companion (.md), never an attachment.
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../../shared/i18n.ts';
import type { OpenTarget } from '../../shared/open.ts';
import type { MailRef } from '../../shared/mail.ts';
import type { ApplicationRef } from './applications.ts';
import { letterText } from './mail-save.ts';

/** Inside its folder, whatever the name says; of this type only. */
function inside(folder: string | undefined, name: string | undefined, type: '.docx' | '.md'): string[] {
  return folder && name && path.extname(name).toLowerCase() === type ? [path.join(folder, path.basename(name))] : [];
}

/**
 * A letter's text (kept in the database) as a file to open: `<root>\mail\open\<its name>.md`, written anew each time, never
 * read back (an edit there changes nothing).
 */
function letterFile(rootDir: string, m: MailRef): string[] {
  const text = letterText(m.id);
  if (text === null) return [];
  const file = path.join(rootDir, 'mail', 'open', path.basename(m.file));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return [file];
}

/** The file or folder to open. `sessionDir`: of the analysis asked for, null when it was deleted. */
export function openPath({ what, letter }: OpenTarget, ref: ApplicationRef | null, sessionDir: string | null): string {
  const folder = ref?.folder;
  const places: Record<OpenTarget['what'], () => string[]> = {
    folder: () => (folder ? [folder] : []),
    resume: () => inside(folder, ref?.app.cvFile, '.docx'),
    changes: () => inside(folder, 'changes.md', '.md'),
    // Without a vacancy folder the analysis has its own.
    vacancy: () => [...inside(folder, 'vacancy.md', '.md'), ...inside(sessionDir ?? undefined, 'vacancy.md', '.md')],
    letter: () => {
      const m = ref?.app.mail?.find((x) => x.id === letter);
      return m ? letterFile(path.dirname(ref!.folder), m) : [];
    },
    analysis: () => (sessionDir ? [sessionDir] : []),
  };
  const found = Object.hasOwn(places, what) && places[what]().find((p) => fs.existsSync(p));
  if (!found) throw new Error(tr('Этого файла или папки уже нет.', 'This file or folder is not there any more.'));
  return found;
}
