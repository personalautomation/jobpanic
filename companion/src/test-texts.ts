// Tests: a vacancy's or an analysis's text put where the readers take it (the database), as vacancy.md was before.
import path from 'node:path';
import { setVacancyText } from './applications.ts';
import { store } from './store.ts';
import { setSessionText } from './vacancy-match.ts';
import { type SessionDoc, setSessionDoc } from './session-docs.ts';

/** `dir`: a vacancy folder whose row is written (its text), else an analysis's folder. */
export function putText(dir: string, text: string): void {
  const vacancy = store().prepare('SELECT 1 FROM vacancy WHERE folder = ?').get(path.basename(dir));
  if (vacancy) setVacancyText(dir, text);
  else setSessionText(dir, text);
}

/** An analysis's state (session-docs.ts), as its file was: `meta.json` makes it a saved one. */
export const putDoc = (dir: string, name: SessionDoc, value: unknown) => setSessionDoc(dir, name, value);
