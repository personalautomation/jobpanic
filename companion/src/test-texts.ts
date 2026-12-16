// Tests: a vacancy's or an analysis's text put where the readers take it.
import { setVacancyText, vacancyId } from './applications.ts';
import { setSessionText } from './session-docs.ts';

/** `dir`: a vacancy folder whose row is written (its text), else an analysis's folder. */
export function putText(dir: string, text: string): void {
  if (vacancyId(dir) !== undefined) setVacancyText(dir, text);
  else setSessionText(dir, text);
}

