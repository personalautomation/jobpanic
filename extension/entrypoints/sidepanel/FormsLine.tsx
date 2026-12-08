import { useCallback, useEffect, useRef, useState } from 'react';
import { type FormField, type FormOwner, type SavedForm, answerText, isEmpty } from '../../../shared/forms.ts';
import { tr } from '../../../shared/i18n.ts';
import { logProblem } from '../../lib/problems.ts';
import { saveForm } from '../../lib/engine-client.ts';
import { watchForms } from '../../lib/forms.ts';
import { canonicalUrl, hostOf } from '../../../shared/urls.ts';
import { TAB_ID } from './tab.ts';

/**
 * Records the forms filled in on this panel's tab, and saves each under the analysis shown when it was begun. Without
 * one (not ready yet, or failed) it gets the analysis of the page the tab had then, if that comes; else none.
 */
export function useForms() {
  const [forms, setForms] = useState<(SavedForm & { tabUrl: string })[]>([]);
  const [error, setError] = useState('');
  // Read by the recorder's messages, never shown.
  const now = useRef<{ tabUrl: string; analysed: string; owner?: FormOwner; forms: typeof forms }>({ tabUrl: '', analysed: '', forms: [] });

  const save = useCallback((form: SavedForm & { tabUrl: string }) => {
    const { tabUrl, ...saved } = form;
    const all = now.current.forms;
    // Only what the panel reads: never the markup.
    const kept = { record: form.record, owner: form.owner, tabUrl, pages: {} };
    now.current.forms = all.some((f) => f.record.id === form.record.id) ? all.map((f) => (f.record.id === form.record.id ? kept : f)) : [...all, kept];
    setForms(now.current.forms);
    saveForm(saved).then(
      () => setError(''),
      (e) => {
        void logProblem('form not saved', e, { site: hostOf(form.record.url) });
        setError(e instanceof Error ? e.message : String(e));
      },
    );
  }, []);

  /** The tab is at this address. */
  const onTabUrl = useCallback((url: string) => void (now.current.tabUrl = canonicalUrl(url)), []);
  /** The analysis of this page is shown (`owner`), or begins. */
  const onAnalysis = useCallback((url: string, owner?: FormOwner) => {
    const analysed = canonicalUrl(url);
    // ↻ on the same page: the analysis shown before still counts until the new one comes.
    if (owner || !analysed || analysed !== now.current.analysed) now.current.owner = owner;
    now.current.analysed = analysed;
    if (owner) now.current.forms.filter((f) => !f.owner && f.tabUrl === analysed).forEach((f) => save({ ...f, owner }));
  }, [save]);

  useEffect(() => {
    if (!TAB_ID) return;
    return watchForms(
      TAB_ID,
      ({ record, pages }) => {
        const { tabUrl, analysed, owner, forms } = now.current;
        const known = forms.find((f) => f.record.id === record.id);
        // The application is often on another page than the job; but this is another job for certain.
        const otherJob = [tabUrl, analysed].every((u) => u.startsWith('linkedin:')) && tabUrl !== analysed;
        save({ record, pages, owner: known?.owner ?? (otherJob ? undefined : owner), tabUrl: known?.tabUrl ?? tabUrl });
      },
      (e) => {
        void logProblem('form recorder not started', e);
        setError(e instanceof Error ? e.message : String(e));
      },
      (id, after, network) => {
        const known = now.current.forms.find((f) => f.record.id === id);
        if (known && (Object.keys(after).length || network.length)) save({ ...known, after, network });
      },
    );
  }, [save]);

  return { forms, error, onTabUrl, onAnalysis };
}

/** What was recorded, to check it: the questions with their answers; the user's own are marked. */
export function FormsLine({ forms, error }: { forms: SavedForm[]; error: string }) {
  const answered = (f: FormField) => f.byUser || (!isEmpty(f.answer) && f.answer !== false);
  const count = forms.reduce((n, f) => n + f.record.fields.filter(answered).length, 0);
  if (!forms.length && !error) return null;
  return (
    <details className={`banner small forms ${error ? 'warn' : 'info'}`}>
      <summary title={tr('Вопросы формы и ваши ответы сохраняются, пока открыта панель. Пароли не записываются.', 'The questions of the form and your answers are saved while the panel is open. Passwords are not recorded.')}>
        <span className="q">
          📝 {error ? `${tr('Форма не сохраняется', 'The form is not being saved')}: ${error}` : `${tr('Форма записывается, ответов', 'Recording the form, answers')}: ${count}`}
        </span>
      </summary>
      {forms.map(({ record }) => (
        <div key={record.id} className="sub">
          <div className="muted">{hostOf(record.url)}</div>
          {record.fields.filter(answered).map((f) => (
            <div key={f.key}>
              {f.byUser && '✎ '}{f.question || f.attrs.name || '?'}: <b>{answerText(f.answer) || '—'}</b>
            </div>
          ))}
        </div>
      ))}
    </details>
  );
}
