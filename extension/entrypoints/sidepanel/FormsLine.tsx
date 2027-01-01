import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { type FormField, type FormOwner, type SavedForm, answerText, isEmpty } from '../../../shared/forms.ts';
import { q, tr } from '../../../shared/i18n.ts';
import { isGmail } from '../../../shared/mail.ts';
import { logProblem } from '../../lib/problems.ts';
import { OldBackground, formPrepFor, onAccepted, answerFormIn, saveForm } from '../../lib/engine-client.ts';
import { CompanionOffline, type LaptopFill, coverLetter, fillOnLaptop, laptopFill, reportLaptopFill, resumePdf } from '../../lib/companion.ts';
import { loadSettings } from '../../lib/settings.ts';
import { onLetter } from '../../lib/CoverLetter.tsx';
import { type FormsWatch, watchForms } from '../../lib/forms.ts';
import { type Confidence, type LetterText, type PreparedForm, jobKey, letterFieldOf, prepCounts, postingKey, prepForUrl, prepSite, resumeFieldOf, withLetter } from '../../../shared/form-prep.ts';
import { canonicalUrl, hostOf, isLinkedIn } from '../../../shared/urls.ts';
import { PHONE_FILL, TAB_ID } from './tab.ts';
import { messageOf } from '../../../shared/problems.ts';
import { ON_PHONE } from '../../lib/platform.ts';
import { CopyButton } from './Lines.tsx';

/** After an accept, when the resume's PDF is asked for again while there is none yet (held, the companion tries again: `PDF_AGAIN_S`), in seconds. */
const RESUME_AGAIN_S = [3, 5, 10, 20, 30, 60, 60];

/** What ✍ has to say: an error, or (`ask`) whether the page is this vacancy's form. */
export interface FillNote { text: string; error?: boolean; reload?: boolean; ask?: boolean }

/** Tells the phone, through the companion, how far the form it asked for got (`PHONE_FILL`). */
function toPhone(state: LaptopFill): void {
  const id = PHONE_FILL;
  if (!id) return;
  loadSettings()
    .then((s) => reportLaptopFill(s, id, state))
    .catch((e) => void (!(e instanceof CompanionOffline) && logProblem('phone not told of the form', e)));
}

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
  const [resume, setResume] = useState<string>();
  const [letter, setLetter] = useState<LetterText>();
  const [filling, setFilling] = useState(false);
  const [fillNote, setFillNote] = useState<FillNote>();
  const resumeRun = useRef(0);
  const watch = useRef<FormsWatch | undefined>(undefined);
  const asked = useRef(new Set<string>());
  const tabRaw = useRef('');
  const prepNow = useRef<PreparedForm | undefined>(undefined);
  /** The resume's PDF is being asked for (`attachResume`). */
  const resumeAsked = useRef(false);
  const onVacancy = useRef(false);
  // Read by the recorder's messages, never shown.
  const now = useRef<{ tabUrl: string; analysed: string; owner?: FormOwner; openedFor?: string; forms: typeof forms }>({ tabUrl: '', analysed: '', forms: [] });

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

  /** The prepared form, while the tab is on its vacancy's page or form (`prepForUrl`). */
  const here = (p?: PreparedForm) => !!p && !!prepForUrl([p], tabRaw.current);
  /**
   * The cover letter of the vacancy's folder into its field, whenever the resume is looked for and once the panel has the letter
   * (`onLetter`); a form that requires one has it written, whatever the score. None before the vacancy has its resume.
   */
  const attachLetter = useCallback(() => {
    const p = prepNow.current;
    const field = p && letterFieldOf(p);
    if (!p || !field || !here(p)) return;
    void loadSettings()
      .then((s) => coverLetter(s, p.sessionId ?? p.id, field.required, p.language))
      .then(({ letter: text }) => {
        if (prepNow.current !== p || !here(p)) return;
        // None (any more: ⇄ sent it to old\ with its resume): out of the form too.
        const now = text ? { key: field.key, text } : undefined;
        setLetter(now);
        watch.current?.letter(now);
      })
      .catch((e) => void (!(e instanceof CompanionOffline) && logProblem('cover letter not put into the form', e, { site: prepSite(p) })));
  }, []);
  useEffect(() => (TAB_ID ? onLetter(attachLetter) : undefined), [attachLetter]);
  /**
   * The resume into its field, once the user has accepted its changes (the user's decision, 2026-12-15: approved, so
   * attached): the PDF of the prepared form's own analysis (never the panel's other vacancy), sent when the tab comes
   * to that vacancy's page and after an accept on any page (`accepted`: then asked again while there is none).
   */
  const attachResume = useCallback((accepted = false) => {
    attachLetter();
    const run = ++resumeRun.current; // a later call takes over the tries of this one
    const p = prepNow.current;
    const key = p && resumeFieldOf(p);
    if (!p || !key || !here(p)) return;
    // The companion resolves a clientId (a prep made before it had the analysis); one starting is waited for.
    const waits = accepted ? RESUME_AGAIN_S : [];
    const stale = () => run !== resumeRun.current || !watch.current || !here(p);
    resumeAsked.current = true;
    void (async () => {
      for (let n = 0; ; n++) {
        try {
          const { file } = await resumePdf(await loadSettings(), p.sessionId ?? p.id);
          if (stale()) return;
          if (file) return watch.current?.attach({ key, ...file });
          if (n === waits.length) return;
        } catch (e) {
          if (n === waits.length) return void (!(e instanceof CompanionOffline) && logProblem('resume not attached to the form', e, { site: prepSite(p) }));
        }
        await new Promise((r) => setTimeout(r, waits[n]! * 1000));
        if (stale()) return;
      }
    })().finally(() => run === resumeRun.current && (resumeAsked.current = false));
  }, []);
  useEffect(() => (TAB_ID ? onAccepted(() => attachResume(true)) : undefined), [attachResume]);

  /** The tab is at this address: its form, when one was prepared for it (once a panel). */
  const onTabUrl = useCallback((url: string) => {
    now.current.tabUrl = canonicalUrl(url);
    if (tabRaw.current !== url) setFillNote(undefined); // it was about the page before
    tabRaw.current = url;
    // Another vacancy's page in this tab: its forms lose this one's resume (the page's too); back on it, sent again.
    // Only when that changes: a record of the form calls this on every change.
    const on = here(prepNow.current);
    if (prepNow.current && on !== onVacancy.current) {
      watch.current?.onVacancy(on);
      if (on) attachResume();
      else {
        watch.current?.attach(undefined);
        watch.current?.letter(undefined);
      }
    }
    onVacancy.current = on;
    if (!/^https?:/.test(url) || asked.current.has(url) || watch.current === undefined) return;
    asked.current.add(url);
    const since = Date.now();
    const ask = (): Promise<void> | void => {
      if (!watch.current || tabRaw.current !== url) return void asked.current.delete(url);
      return formPrepFor(url, now.current.owner?.id, now.current.openedFor).then(
        (p) => {
          // Not prepared yet (the analysis was just made, or "Apply" was just pressed: docs/forms.md): asked again every
          // 10 s for 5 minutes while the tab stays here, then with the next change of a form here.
          if (!p?.fields) {
            if (Date.now() - since < 5 * 60_000) return void setTimeout(ask, 10_000);
            return void asked.current.delete(url);
          }
          // The tab has moved on meanwhile: this form is not its page's.
          if (!watch.current || tabRaw.current !== url) return void asked.current.delete(url);
          setPrep((was) => was ?? p);
          prepNow.current ??= p;
          onVacancy.current = here(prepNow.current);
          watch.current.fill(p);
          attachResume();
        },
        (e) => logProblem('prepared form not read', e, { site: hostOf(url) }),
      );
    };
    void ask();
  }, [attachResume]);
  /**
   * ✍ in the header (docs/forms.md): what is prepared for the tab's page goes in at once, then its empty fields without an
   * answer are answered (paid) and filled in. `sure`: the user said that this other page is the vacancy's form.
   */
  const fillNow = useCallback(async (sure = false) => {
    const { owner, openedFor, analysed } = now.current;
    if (!TAB_ID || !owner) return;
    setFillNote(undefined);
    setFilling(true);
    // Not beside another vacancy, shown meanwhile.
    const shown = () => now.current.owner?.id === owner.id;
    const say = (note: FillNote) => shown() && setFillNote(note);
    const put = (p: PreparedForm, url: string) => {
      if (!shown()) return;
      const other = prepNow.current?.id !== p.id;
      tabRaw.current = url;
      setPrep(p);
      prepNow.current = p;
      onVacancy.current = true;
      if (other) watch.current?.letter(undefined); // before the answers: it is one of them
      watch.current?.fill(p, true);
      watch.current?.onVacancy(true); // after the answers: the page may still have another vacancy's
      if (other) {
        // Not another vacancy's resume, on the same address.
        watch.current?.attach(undefined);
        setLetter(undefined);
      }
      if (other || !resumeAsked.current) attachResume(); // else an accept's tries go on
    };
    try {
      const url = (await browser.tabs.get(TAB_ID)).url ?? '';
      if (isLinkedIn(url) || isGmail(url)) return say({ text: tr('На LinkedIn и в Gmail формы не заполняю.', 'I do not fill in forms on LinkedIn or in Gmail.') });
      const own = postingKey(url) === postingKey(analysed);
      // On the analysed page, when its address names one job, also the form of an earlier analysis of it (↻).
      const p = (await formPrepFor(url, owner.id, openedFor)) ?? (own && jobKey(url) ? await formPrepFor(url) : null);
      if (p?.fields) put(p, url);
      else if (!sure && !own)
        return say({ text: tr(`На вкладке другая страница. Это форма вакансии ${q(owner.title)} (${owner.company})?`, `The tab shows another page. Is this the form of ${q(owner.title)} (${owner.company})?`), ask: true });
      const others = [p?.id, openedFor].filter((x) => x !== undefined);
      const made = await answerFormIn(TAB_ID, url, owner.id, others);
      // The tab went on to another page meanwhile: these are not its answers.
      if (postingKey((await browser.tabs.get(TAB_ID)).url ?? '') !== postingKey(url)) return;
      // Not a second time when nothing was added: a field being chosen by hand would be tried again.
      if (made && (made.id !== p?.id || made.fields?.length !== p?.fields?.length)) put(made, url);
    } catch (e) {
      void logProblem('form not filled in', e);
      say({ text: messageOf(e), error: true, reload: e instanceof OldBackground });
    } finally {
      setFilling(false);
    }
  }, [attachResume]);
  /** The analysis of this page is shown (`owner`; `openedFor`: the analysis the tab was opened for, `OpenedFrom`), or begins. */
  const onAnalysis = useCallback((url: string, owner?: FormOwner, openedFor?: string) => {
    const analysed = canonicalUrl(url);
    if (owner?.id !== now.current.owner?.id) setFillNote(undefined);
    // ↻ on the same page: the analysis shown before still counts until the new one comes.
    if (owner || !analysed || analysed !== now.current.analysed) Object.assign(now.current, { owner, openedFor });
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
      (counts, name) => {
        setFilled(counts);
        setResume(name);
        toPhone({ filled: counts, resume: !!name });
      },
    ));
    toPhone({ opened: true });
    // The tab's address may have come before the recorders.
    void browser.tabs.get(TAB_ID).then((t) => t.url && onTabUrl(t.url)).catch(() => {});
    return () => {
      w();
      watch.current = undefined;
    };
  }, [save, onTabUrl]);

  return { forms, error, onTabUrl, onAnalysis, prep, filled, resume, letter, attachResume, fillNow, filling, fillNote };
}

const MARKS: Record<Confidence, string> = { sure: '✓', unsure: '?', unknown: '✗' };

/**
 * The form prepared ahead for this vacancy (shared/form-prep.ts): filled in on the page, each field marked by how sure
 * the answer is; the list of the answers, with why, to check them.
 */
export function PreparedLine({ prep, filled, resume, letter, attach }: { prep?: PreparedForm; letter?: LetterText; filled?: Record<Confidence, number>; resume?: string; attach?: (why: string) => ReactNode }) {
  if (!prep?.fields) return null;
  const all = prepCounts(prep.fields);
  const resumeField = resumeFieldOf(prep);
  return (
    <details className="banner small forms info">
      <summary title={tr('Ответы подготовлены заранее, по вашим «Ответам для форм», профилю и резюме. Зелёные поля — уверен, жёлтые — проверьте, красные — не знаю. Заполняются обязательные поля, зарплата, адрес, дата начала работы, телефон с кодом страны, образование, пол, ориентация, раса, статус ветерана и cover letter, у остальных с готовым ответом есть кнопка «✍ Вставить». Форма не отправляется сама.', 'The answers were prepared ahead from your “Answers for application forms”, the profile and the resumes. Green fields: sure; yellow: check them; red: not known. The required fields, the pay, the address, the start date, the phone with its country code, education, gender, orientation, race, veteran status and the cover letter are filled in; the others with an answer have a button “✍ Insert”. The form is never sent by itself.')}>
        <span className="q">
          ✍ {!filled
            ? ON_PHONE
              ? tr(`Ответы на форму готовы (${prepSite(prep)}): ✓ ${all.sure}, ? ${all.unsure}, ✗ ${all.unknown}. Откройте форму и вставьте их.`, `The form’s answers are ready (${prepSite(prep)}): ✓ ${all.sure}, ? ${all.unsure}, ✗ ${all.unknown}. Open the form and paste them.`)
              : tr(`Ответы на форму готовы (${prepSite(prep)}): ✓ ${all.sure}, ? ${all.unsure}, ✗ ${all.unknown}. Откройте форму: обязательные поля, зарплату, адрес, дату начала работы, телефон с кодом страны, образование, пол, ориентацию, расу и статус ветерана заполню, у остальных будет кнопка «✍ Вставить».`, `The form’s answers are ready (${prepSite(prep)}): ✓ ${all.sure}, ? ${all.unsure}, ✗ ${all.unknown}. Open the form: I fill in the required fields, the pay, the address, the start date, the phone with its country code, education, gender, orientation, race and veteran status, the others get a button “✍ Insert”.`)
            : filled.sure + filled.unsure + filled.unknown
            ? tr(`Форма заполнена: ✓ ${filled.sure} уверен, ? ${filled.unsure} проверьте, ✗ ${filled.unknown} не знаю`, `Form filled in: ✓ ${filled.sure} sure, ? ${filled.unsure} to check, ✗ ${filled.unknown} not known`)
            : tr('Сам пока ничего не вписал. Ответы на необязательные поля вставляйте кнопками «✍ Вставить» рядом с ними; если есть пустые обязательные, нажмите ✍ вверху.', 'I have filled in nothing so far. Put the answers to the optional fields in with the buttons “✍ Insert” beside them; if a required one is empty, press ✍ above.')}
          {/* Said here: some sites hide the file field, so the page itself does not show the file (applytojob.com, 2026-12-22). */}
          {resume && <><br />📎 {tr(`Резюме вложено в форму: ${resume}`, `The resume is in the form: ${resume}`)}</>}
        </span>
      </summary>
      <div className="sub">
        {/* The phone fills in nothing (no extension there): each answer is copied and pasted (docs/mobile.md). */}
        {ON_PHONE && (prep.formUrl || prep.startUrl) && (
          <p>
            <a href={formLink(prep.sessionId ?? prep.id, (prep.formUrl || prep.startUrl)!)} target="_blank" rel="noopener">{tr('Открыть форму', 'Open the form')} ↗</a>{' '}
            <FillOnLaptop id={prep.sessionId ?? prep.id} url={(prep.formUrl || prep.startUrl)!} />
          </p>
        )}
        {withLetter(prep.fields, letter).map((f) => (
          <div key={f.key} title={f.why}>
            {MARKS[f.confidence]} {f.question || '?'}: <b>{f.answer === null ? '—' : answerText(f.answer)}</b>{' '}
            {ON_PHONE && f.answer !== null && answerText(f.answer) && <CopyButton className="small" text={answerText(f.answer)} label="📋" doneLabel="✓" />}{' '}
            {f.key === resumeField && attach ? attach(f.why) : <span className="muted">{f.why}</span>}
          </div>
        ))}
      </div>
    </details>
  );
}

/**
 * On Android, the form through the phone's own app when it is installed (android/, docs/android.md): it keeps which
 * vacancy this is for its ✍ and opens the form in Chrome. Without the app Chrome opens the form itself (the fallback).
 */
function formLink(id: string, url: string): string {
  if (!/Android/.test(navigator.userAgent)) return url;
  const q = new URLSearchParams({ id, url });
  return `intent://fill?${q}#Intent;scheme=jobpanic;package=io.github.personalautomation.jobpanic;S.browser_fallback_url=${encodeURIComponent(url)};end`;
}

/** How long the phone follows a form the laptop fills in: its page loads, the panel finds the answers, the resume comes. */
const FOLLOW_MS = 3 * 60_000;

/**
 * The phone's other way (docs/mobile.md, the user's decision, 2026-12-20): the laptop's Chrome opens the form and fills
 * it in, the resume attached; the phone shows how far it got. Sending stays the user's, on the laptop.
 */
function FillOnLaptop({ id, url }: { id: string; url: string }) {
  const [state, setState] = useState<LaptopFill & { asked?: boolean; error?: string; gone?: boolean }>({});
  // Each tap's own run: followed only once the companion has started it (and forgotten the run before).
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (!run) return;
    let live = true;
    const since = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    const ask = () => void loadSettings()
      .then((s) => laptopFill(s, id))
      .then((r) => live && setState((was) => ({ ...was, ...r })), () => {})
      .finally(() => {
        if (!live) return;
        if (Date.now() - since < FOLLOW_MS) timer = setTimeout(ask, 3000);
        else setState((was) => ({ ...was, gone: true }));
      });
    ask();
    return () => ((live = false), clearTimeout(timer));
  }, [id, run]);
  const start = () => {
    setState({ asked: true });
    loadSettings()
      .then((s) => fillOnLaptop(s, id, url))
      .then(() => setRun((n) => n + 1), (e) => {
        if (!(e instanceof CompanionOffline)) void logProblem('form not opened on the laptop', e, { sessionId: id });
        setState({ error: messageOf(e) });
      });
  };
  if (state.error) return <span className="error">{state.error} <button className="small" onClick={start}>↻</button></span>;
  if (!state.asked)
    return (
      <button className="small" onClick={start} title={tr('Ноутбук откроет форму в Chrome, заполнит обязательные поля, зарплату, адрес, дату начала работы, телефон с кодом страны, образование, пол, ориентацию, расу и статус ветерана и приложит резюме. Отправите вы сами, на ноутбуке.', 'The laptop opens the form in Chrome, fills in the required fields, the pay, the address, the start date, the phone with its country code, education, gender, orientation, race and veteran status, and attaches the resume. You send it yourself, on the laptop.')}>
        💻 {tr('Заполнить на компьютере', 'Fill in on the laptop')}
      </button>
    );
  const f = state.filled;
  return (
    <span className="muted">
      💻{' '}
      {f
        ? tr(`На ноутбуке заполнено: ✓ ${f.sure}, ? ${f.unsure}, ✗ ${f.unknown}`, `Filled in on the laptop: ✓ ${f.sure}, ? ${f.unsure}, ✗ ${f.unknown}`) +
          (state.resume ? tr(', резюме приложено', ', the resume attached') : '') +
          tr('. У необязательных полей — кнопки «✍ Вставить». Проверьте и отправьте там.', '. The optional fields have buttons “✍ Insert”. Check it and send it there.')
        : state.opened
          ? tr('Форма открыта на ноутбуке, заполняю…', 'The form is open on the laptop, filling it in…')
          : state.gone
            ? tr('Ноутбук не ответил: посмотрите, открылся ли Chrome.', 'The laptop did not answer: see whether Chrome opened.')
            : tr('Открываю на ноутбуке…', 'Opening it on the laptop…')}
      {state.gone && <> <button className="small" onClick={start}>↻</button></>}
    </span>
  );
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
