// The user's notes. Those of a vacancy with a folder are in its application.json. A note makes no folder (as a letter
// does not): without one they are in <root>/notes.json by the analysis, and stay there when a folder is made later.
import fs from 'node:fs';
import path from 'node:path';
import { type Note, mergeNotes } from '../../shared/notes.ts';
import { type ApplicationRef, updateApplication } from './applications.ts';
import { isMissing } from './vacancy-match.ts';

type Loose = Record<string, Note[]>;

const fileOf = (rootDir: string) => path.join(rootDir, 'notes.json');

/** The notes of analyses without a folder. Damaged: an error, never a new start that would overwrite them. */
export function looseNotes(rootDir: string): Loose {
  let text: string;
  try {
    text = fs.readFileSync(fileOf(rootDir), 'utf8');
  } catch (e) {
    if (isMissing(e)) return {};
    throw e;
  }
  return JSON.parse(text);
}

/** `ids`: every analysis of the vacancy. */
export const notesOf = (rootDir: string, ref: ApplicationRef | null, ids: string[]): Note[] => {
  const loose = looseNotes(rootDir);
  return mergeNotes(...ids.map((id) => (Object.hasOwn(loose, id) ? loose[id] : [])), ref?.app.notes);
};

/** Changes the note where it is; a new one goes to the folder, else to the first analysis. An empty text deletes it. */
export function saveNote(rootDir: string, ref: ApplicationRef | null, ids: string[], { id, text }: Pick<Note, 'id' | 'text'>, now = new Date().toISOString()): void {
  const change = (list: Note[]) => {
    if (!text.trim()) return list.filter((n) => n.id !== id);
    if (!list.some((n) => n.id === id)) return [...list, { id, at: now, text }];
    return list.map((n) => (n.id === id && n.text !== text ? { ...n, text, changedAt: now } : n));
  };
  const loose = looseNotes(rootDir);
  const key = ids.find((x) => Object.hasOwn(loose, x) && loose[x]!.some((n) => n.id === id)) ?? (ref ? undefined : ids[0]);
  if (key === undefined) {
    if (ref) ref.app = updateApplication(ref.folder, (a) => void (a.notes = change(a.notes ?? [])));
    return;
  }
  loose[key] = change(Object.hasOwn(loose, key) ? loose[key]! : []);
  if (!loose[key]!.length) delete loose[key];
  fs.writeFileSync(`${fileOf(rootDir)}.tmp`, JSON.stringify(loose, null, 2));
  fs.renameSync(`${fileOf(rootDir)}.tmp`, fileOf(rootDir));
}
