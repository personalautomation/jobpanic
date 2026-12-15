import { useCallback, useEffect, useRef, useState } from 'react';
import { type FormField, type FormOwner, type SavedForm, answerText, isEmpty } from '../../../shared/forms.ts';
import { tr } from '../../../shared/i18n.ts';
import { logProblem } from '../../lib/problems.ts';
import { formPrepFor, saveForm } from '../../lib/engine-client.ts';
import { type FormsWatch, watchForms } from '../../lib/forms.ts';
import { type Confidence, type PreparedForm, prepCounts, prepSite } from '../../../shared/form-prep.ts';
import { canonicalUrl, hostOf } from '../../../shared/urls.ts';
import { TAB_ID } from './tab.ts';
import { messageOf } from '../../../shared/problems.ts';
import type { Application } from '../../lib/companion.ts';

/**
 * Records the forms filled in on this panel's tab, and saves each under the analysis shown when it was begun. Without
 * one (not ready yet, or failed) it gets the analysis of the page the tab had then, if that comes; else none.
 */
export function useForms() {
  const [forms, setForms] = useState<(SavedForm & { tabUrl: string })[]>([]);
  const [error, setError] = useState('');
  // The form prepared ahead for this tab's vacancy (the first one found), and what the page took of it.
  const [prep, setPrep] = useState<PreparedForm>();
  const [filled, setFilled] = useState<Record<Confidence, number>>();
  const watch = useRef<FormsWatch | undefined>(undefined);
  const asked = useRef(new Set<string>());
  const tabRaw = useRef('');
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
        setError(messageOf(e));
      },
    );
  }, []);

  /** The tab is at this address: its form, when one was prepared for it (once a panel). */
  const onTabUrl = useCallback((url: string) => {
    now.current.tabUrl = canonicalUrl(url);
    tabRaw.current = url;
    if (!/^https?:/.test(url) || asked.current.has(url) || watch.current === undefined) return;
    asked.current.add(url);
    formPrepFor(url).then(
      (p) => {
        // Not prepared yet (the analysis was just made): asked again with the next change of a form here.
        if (!p?.fields) return void asked.current.delete(url);
        if (!watch.current) return;
        setPrep((was) => was ?? p);
        watch.current.fill(p.fields);
      },
      (e) => logProblem('prepared form not read', e, { site: hostOf(url) }),
    );
  }, []);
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
    const w = (watch.current = watchForms(
      TAB_ID,
      ({ record, pages }) => {
        onTabUrl(tabRaw.current); // nothing when asked already and found
        const { tabUrl, analysed, owner, forms } = now.current;
        const known = forms.find((f) => f.record.id === record.id);
        // The application is often on another page than the job; but this is another job for certain.
        const otherJob = [tabUrl, analysed].every((u) => u.startsWith('linkedin:')) && tabUrl !== analysed;
        save({ record, pages, owner: known?.owner ?? (otherJob ? undefined : owner), tabUrl: known?.tabUrl ?? tabUrl });
      },
      (e) => {
        void logProblem('form recorder not started', e);
        setError(messageOf(e));
      },
      (id, after, network) => {
        const known = now.current.forms.find((f) => f.record.id === id);
        if (known && (Object.keys(after).length || network.length)) save({ ...known, after, network });
      },
      setFilled,
    ));
    // The tab's address may have come before the recorders.
    void browser.tabs.get(TAB_ID).then((t) => t.url && onTabUrl(t.url)).catch(() => {});
    return () => {
      w();
      watch.current = undefined;
    };
  }, [save, onTabUrl]);

  return { forms, error, onTabUrl, onAnalysis, prep, filled };
}

const MARKS: Record<Confidence, string> = { sure: '✓', unsure: '?', unknown: '✗' };

/**
 * The form prepared ahead for this vacancy (shared/form-prep.ts): filled in on the page, each field marked by how sure
 * the answer is; the list of the answers, with why, to check them.
 */
export function PreparedLine({ prep, filled, cv }: { prep?: PreparedForm; filled?: Record<Confidence, number>; cv?: string }) {
  if (!prep?.fields) return null;
  const all = prepCounts(prep.fields);
  return (
    <details className="banner small forms info">
      <summary title={tr('Ответы подготовлены заранее, по вашим «Ответам для форм», профилю и резюме. Зелёные поля — уверен, жёлтые — проверьте, красные — не знаю. Форма не отправляется сама.', 'The answers were prepared ahead from your “Answers for application forms”, the profile and the resumes. Green fields: sure; yellow: check them; red: not known. The form is never sent by itself.')}>
        <span className="q">
          ✍ {filled
            ? tr(`Форма заполнена: ✓ ${filled.sure} уверен, ? ${filled.unsure} проверьте, ✗ ${filled.unknown} не знаю`, `Form filled in: ✓ ${filled.sure} sure, ? ${filled.unsure} to check, ✗ ${filled.unknown} not known`)
            : tr(`Ответы на форму готовы (${prepSite(prep)}): ✓ ${all.sure}, ? ${all.unsure}, ✗ ${all.unknown}. Откройте форму — заполню.`, `The form’s answers are ready (${prepSite(prep)}): ✓ ${all.sure}, ? ${all.unsure}, ✗ ${all.unknown}. Open the form and I fill it in.`)}
        </span>
      </summary>
      <div className="sub">
        {prep.fields.map((f) => (
          <div key={f.key} title={f.why}>
            {MARKS[f.confidence]} {f.question || '?'}: <b>{f.answer === null ? '—' : answerText(f.answer)}</b>{' '}
            {f.type === 'file' && cv ? <CopyCv path={cv} text={f.why} /> : <span className="muted">{f.why}</span>}
          </div>
        ))}
      </div>
    </details>
  );
}

/**
 * The resume to attach (`cvPath`), for a file field: a click on the hint copies its path, to paste into the page's
 * file dialog.
 */
function CopyCv({ path, text }: { path: string; text: string }) {
  const [done, setDone] = useState(false);
  return (
    <a
      href="#"
      title={`${tr('Скопировать путь к резюме', 'Copy the resume’s path')}: ${path}`}
      onClick={(e) => {
        e.preventDefault();
        navigator.clipboard.writeText(path).then(
          () => {
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          },
          (err) => logProblem('resume path not copied', err),
        );
      }}
    >
      {text} {done ? <span className="yes">✓ {tr('Скопировано', 'Copied')}</span> : '📋'}
    </a>
  );
}

/** The resume of the vacancy's folder to attach: its PDF once the changes are accepted (made then), else the copy. */
export const cvPath = (app: Pick<Application, 'folder' | 'cvFile' | 'status'> | null | undefined): string | undefined =>
  app?.folder && app.cvFile ? `${app.folder}\\${app.status === 'prepared' ? app.cvFile : app.cvFile.replace(/\.docx$/i, '.pdf')}` : undefined;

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
