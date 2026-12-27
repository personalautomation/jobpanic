import { useEffect, useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import { type Application, coverLetter } from './companion.ts';
import { useAction } from './action.ts';
import { useMyScore } from './MyScore.tsx';
import { loadSettings } from './settings.ts';
import { CopyButton } from '../entrypoints/sidepanel/Lines.tsx';

const listeners = new Set<() => void>();
/** Calls back when this page has asked for the letter, there or not: the form's field takes it (FormsLine.tsx). */
export function onLetter(on: () => void): () => void {
  listeners.add(on);
  return () => void listeners.delete(on);
}

/** From this score the letter is written by itself (about one analysis in ten, 2026-12-27). */
const COVER_MIN_SCORE = 70;

/**
 * The cover letter beside the resume (the user's request, 2026-12-27), once the vacancy has its copy of the resume: with a high
 * score (the user's own, else the model's) it is written by itself, otherwise by the button. The file in the folder is the one
 * to edit; it is only shown and copied here.
 */
export function CoverLetter({ sessionId, app, value }: { sessionId: string; app: Application; value?: number }) {
  const { mine, loaded } = useMyScore(value ?? 0);
  const { busy, error, run } = useAction(sessionId);
  /** Undefined: not asked yet; null: there is none. */
  const [letter, setLetter] = useState<string | null>();
  const high = (mine?.mine ?? value ?? 0) >= COVER_MIN_SCORE && app.status !== 'applied';
  const get = (write: boolean) => run('cover letter not written', async () => {
    setLetter((await coverLetter(await loadSettings(), sessionId, write)).letter);
    listeners.forEach((on) => on()); // also when it is the same: the form may hold the one in its own language
  });
  useEffect(() => {
    if (loaded && letter == null) void get(high);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the user's own score is known, and when it becomes high
  }, [loaded, high, sessionId]);
  if (letter != null)
    return (
      // The file may have been edited or deleted since: read again before it is copied or opened.
      <details className="cover-letter" onMouseEnter={() => void get(false)}>
        <summary>✉ {tr('Cover letter', 'Cover letter')} <CopyButton className="small" text={letter} label="📋" doneLabel="✓" title={tr('Скопировать письмо', 'Copy the letter')} /></summary>
        <pre className="copytext">{letter}</pre>
        <div className="muted small">{tr('Файл «Cover letter.txt» в папке вакансии: правьте его там; удалите, чтобы написать заново.', 'The file “Cover letter.txt” in the vacancy\'s folder: edit it there; delete it to have it written again.')}</div>
      </details>
    );
  return (
    <div className="cover-letter small">
      {busy ? (high || letter === null) && <span className="muted">{tr('Пишу cover letter…', 'Writing the cover letter…')}</span> : (letter === null || error) && (
        <button onClick={() => void get(true)} title={tr('Модель напишет письмо по резюме и вакансии и положит в папку вакансии', 'The model writes the letter from the resume and the vacancy and puts it into the vacancy\'s folder')}>✍ {tr('Написать cover letter', 'Write a cover letter')}</button>
      )}
      {error && <div className="error-text">{error}</div>}
    </div>
  );
}
