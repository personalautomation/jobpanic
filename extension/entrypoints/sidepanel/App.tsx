import { SAME_SIMILARITY, SURE_SIMILARITY } from '../../../shared/match.ts';
import { TelegramSend } from '../../lib/TelegramSend.tsx';
import { StateBadge, StateOr, useVacancyStates } from '../../lib/vacancy-state.tsx';
import { likelyAction, linkedByDuplicate } from '../../lib/likely.ts';
import type { Vacancy } from '../../lib/dashboard.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type Answer,
  type CvTemplate,
  LOW_CONFIDENCE,
  type QuestionId,
  type Template,
  answerWord,
  clampPct,
  cvTemplate,
  failedFilters,
  justificationPoints,
  justificationText,
  opensByDefault,
  question,
  renderReport,
  shortQuestion,
  templateLabel,
  templateOfFile,
  visibleQuestions,
} from '../../../shared/analysis.ts';
import type { SentBefore } from '../../../shared/company.ts';
import { type FormField, type FormOwner, type SavedForm, answerText, isEmpty } from '../../../shared/forms.ts';
import { locale, tr } from '../../../shared/i18n.ts';
import { isGmail } from '../../../shared/mail.ts';
import { usd } from '../../../shared/price.ts';
import { buildTime } from '../../../shared/problems.ts';
import type { SourceResult } from '../../../shared/source.ts';
import { useLang } from '../../lib/lang.ts';
import {
  type AnalyzeResponse,
  type Application,
  CompanionOffline,
  type SessionMeta,
  acceptCv,
  analyze,
  health,
  insteadOfBrowser,
  openFolder,
  prepareCv,
} from '../../lib/companion.ts';
import { ApplicationLink, CopyPath, Letters, ResumeChanges, answerLabel, fmtDate, statusLabel, vacancyPage } from '../../lib/ApplicationInfo.tsx';
import { CopyForClaude, ErrorBanner } from '../../lib/CopyForClaude.tsx';
import { ChatButton, ContinueButton } from '../../lib/ContinueButtons.tsx';
import { Progress } from '../../lib/Progress.tsx';
import { logProblem, withDetails } from '../../lib/problems.ts';
import { BUILD_ID } from '../../lib/version.ts';
import { type PageCapture, capturePage } from '../../lib/extract.ts';
import { type History as HistoryList, type KnownStatus, type LocalAnswer, OldBackground, analyzeDirect, backgroundIsOld, checkRepeat, history, knownStatus, recall, saveDirect, saveForm, saveSource, setMark, syncMemory } from '../../lib/engine-client.ts';
import { type OpenedFrom, findSource, openSourceTab, openedFrom, originalJob } from '../../lib/source.ts';
import { type OriginalOutcome, doneOriginalJob, runOriginalJob } from '../../lib/original-job.ts';
import { hirifySlug } from '../../lib/hirify.ts';
import { HirifyOriginal, HirifySite, RevealedInfo } from '../../lib/HirifyOriginal.tsx';
import { analyzePage, asNew, fromLocal } from '../../lib/analyze-page.ts';
import { BuildBadge } from '../../lib/BuildBadge.tsx';
import { Mail } from '../../lib/Mail.tsx';
import { MarkButton } from '../../lib/MarkButton.tsx';
import { DecisionBar, useHold } from '../../lib/DecisionBar.tsx';
import { decidePage } from '../../lib/decision.ts';
import { watchForms } from '../../lib/forms.ts';
import { canonicalUrl, hostOf, sameLink } from '../../../shared/urls.ts';
import { loadSettings } from '../../lib/settings.ts';

/** What an analysis is doing. companion: it asks Claude (with a key only when the API refused the browser). */
export type LoadingStep = 'page' | 'repeat' | 'claude' | 'companion' | 'reveal' | 'check';

const stepText = (step: LoadingStep): string =>
  ({
    page: tr('Читаю страницу…', 'Reading the page…'),
    repeat: tr('Ищу эту вакансию среди прошлых анализов…', 'Looking for this vacancy among the earlier analyses…'),
    claude: tr('Claude анализирует вакансию…', 'Claude is analysing the vacancy…'),
    companion: tr('Companion проверяет повторы, и Claude анализирует вакансию…', 'The companion checks for a repeat, and Claude analyses the vacancy…'),
    reveal: tr('Hirify раскрывает ссылку на оригинал…', 'Hirify reveals the link to the original…'),
    check: tr('Сверяю текст оригинала с вакансией Hirify…', 'Checking the original\'s text against the Hirify vacancy…'),
  })[step];

export type State =
  | { kind: 'idle' }
  | { kind: 'loading'; url: string; step: LoadingStep }
  /** reload: only reloading the extension helps. */
  | { kind: 'error'; message: string; reload?: boolean }
  | { kind: 'done'; data: AnalyzeResponse; page: PageCapture; link: Link; from?: OpenedFrom };

/**
 * What the companion said about the answer shown. ok: it has the analysis, so the status and the actions are
 * real. Otherwise the answer came from the browser alone: no status, no actions. unsaved: the browser could
 * not store it, the companion will never get it.
 */
export type Link = 'ok' | 'waiting' | 'offline' | 'unsaved';

const OFFLINE = { offline: true } as const;

/**
 * One question: the summary is "N. question **answer** — NN%", the justification sits in a collapsed
 * <details>, opened by default when unsure (and always for q10). Only the answer is bold.
 */
function Line({ id, a, extra, aside, below }: {
  id: QuestionId;
  a: Answer;
  extra?: React.ReactNode;
  /** Right before the answer, always on its line. */
  aside?: React.ReactNode;
  below?: React.ReactNode;
}) {
  const word = answerWord(id, a);
  const pct = clampPct(a.confidence);
  const points = justificationPoints(id, a);
  const cls = id === 'q8' ? 'neutral' : a.answer === 'yes' ? 'yes' : 'no';
  return (
    <li value={Number(id.slice(1))}>
      <details open={opensByDefault(id, a)}>
        <summary>
          <span className="q" title={question(id)}>
            {id.slice(1)}. {shortQuestion(id)}
            {extra}
          </span>
          <span className="a">
            {aside}
            {word && <b className={cls}>{word}</b>} <span className={pct < LOW_CONFIDENCE ? 'lowconf' : 'muted'}>{pct}%</span>
          </span>
        </summary>
        <div className="why">
          {points ? (
            <ul>{points.map((p) => <li key={p}>{p}</li>)}</ul>
          ) : (
            justificationText(a)
          )}
        </div>
      </details>
      {below}
    </li>
  );
}

/**
 * Line 8 with the resume. Its link creates "<Company> (<Position>)", copies and tailors the master resume (tracked changes),
 * opens it in Word for review. Then "accept all" finalizes it: no tracked changes left, tracking off, saved.
 * The small red ⇄ before the answer does the same from the other template (`other`; none once the application is sent).
 */
function CvLine({ a, below, sessionId, file, other, onReady, likely }: {
  a: Answer;
  /** Applying is the likely next step (lib/likely.ts): the link pulses. */
  likely?: boolean;
  below: React.ReactNode;
  sessionId: string;
  file: string;
  other?: CvTemplate;
  onReady: (a: Application) => void;
}) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const prepare = async (e: React.MouseEvent, template?: CvTemplate) => {
    // Both are in the line's <summary>: a click must not open it.
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    setMsg('…');
    try {
      const r = await prepareCv(await loadSettings(), sessionId, template);
      // Only what the user must know: e.g. the job titles were left as they are (unusual position).
      setMsg(r.note ?? '');
      onReady(r.application);
    } catch (err) {
      void logProblem('resume not prepared', err, { sessionId });
      setMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const link = (
    <>
      {' '}
      <a
        href="#"
        className={likely ? 'cvlink pulse' : 'cvlink'}
        title={tr('Создать папку вакансии, скопировать туда мастер-резюме и открыть в Word', 'Create the vacancy folder, copy the master resume there and open it in Word')}
        onClick={(e) => prepare(e)}
      >
        {file || tr('резюме', 'resume')} ✎
      </a>
      {msg && <span className="muted small"> {msg}</span>}
    </>
  );
  const switchButton = other && (
    <button
      className="switch"
      // Not `disabled`: a click on a disabled button would open the line.
      aria-disabled={busy}
      title={tr(
        `Взять шаблон ${templateLabel(other)}: подготовить резюме из него и открыть в Word. Прежняя копия, если она есть, уйдёт в old\\`,
        `Use the ${templateLabel(other)} template: prepare the resume from it and open it in Word. The current copy, if any, moves to old\\`,
      )}
      onClick={(e) => prepare(e, other)}
    >
      ⇄{templateLabel(other)}
    </button>
  );
  return <Line id="q8" a={a} extra={link} aside={switchButton} below={below} />;
}

/** Accept All Changes and Stop Tracking + save; green with a check once accepted (readyAt is set only then). */
function AcceptButton({ sessionId, app, onChange }: { sessionId: string; app: Application; onChange: (a: Application) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const done = !!app.readyAt;
  return (
    <>
      <button
        className={done ? 'accepted' : 'primary'}
        disabled={busy}
        title={tr('Как Review → Accept → Accept All Changes and Stop Tracking, сохранить файл и открыть папку с ним', 'Like Review → Accept → Accept All Changes and Stop Tracking, then save the file and open its folder')}
        onClick={async () => {
          setBusy(true);
          setErr('');
          try {
            const r = await acceptCv(await loadSettings(), sessionId);
            onChange(r.application);
            if (!r.shown) {
              void logProblem('folder not opened', new Error("see the companion's journal"), { sessionId });
              setErr(`${tr('Папку открыть не удалось', 'Could not open the folder')}: ${r.file}`);
            }
          } catch (e) {
            void logProblem('changes not accepted', e, { sessionId });
            setErr(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? tr('Принимаю…', 'Accepting…') : `${done ? '✅ ' : ''}${tr('Принять все правки', 'Accept all changes')}`}
      </button>
      {err && <span className="muted small">{err}</span>}
    </>
  );
}

function CopyButton({ text, label, doneLabel, title }: { text: string; label: string; doneLabel?: string; title?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      title={title}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? (doneLabel ?? tr('Скопировано', 'Copied')) : label}
    </button>
  );
}

const PARAMS = new URLSearchParams(location.search);
/** The tab this panel belongs to (the panel is opened per tab, see background.ts). */
const TAB_ID = Number(PARAMS.get('tabId')) || undefined;

const panelTab = async () => (TAB_ID ? browser.tabs.get(TAB_ID) : (await browser.tabs.query({ active: true, currentWindow: true }))[0]);

async function waitTabComplete(tabId: number, timeoutMs = 15_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if ((await browser.tabs.get(tabId)).status === 'complete') return;
    await new Promise((r) => setTimeout(r, 300));
  }
}

/**
 * Records the forms filled in on this panel's tab, and saves each under the analysis shown when it was begun. Without
 * one (not ready yet, or failed) it gets the analysis of the page the tab had then, if that comes; else none.
 */
function useForms() {
  const [forms, setForms] = useState<(SavedForm & { tabUrl: string })[]>([]);
  const [error, setError] = useState('');
  // Read by the recorder's messages, never shown.
  const now = useRef<{ tabUrl: string; analysed: string; owner?: FormOwner; forms: typeof forms }>({ tabUrl: '', analysed: '', forms: [] });

  const save = useCallback((form: SavedForm & { tabUrl: string }) => {
    const { tabUrl, ...saved } = form;
    const all = now.current.forms;
    // The markup is not needed here.
    const kept = { ...form, pages: {} };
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
    );
  }, [save]);

  return { forms, error, onTabUrl, onAnalysis };
}

/** What was recorded, to check it: the questions with their answers; the user's own are marked. */
function FormsLine({ forms, error }: { forms: SavedForm[]; error: string }) {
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

export default function App() {
  // The whole panel re-renders in the new language when it is changed in the settings.
  useLang();
  const [state, setState] = useState<State>({ kind: 'idle' });
  /**
   * What Hirify gave when this tab was opened as a Hirify original (`runOriginalJob`). `url`: the page the tab was led to;
   * kept while the tab shows it (on the waiting page it is read again from there).
   */
  const [revealed, setRevealed] = useState<(OriginalOutcome & { url?: string }) | null>(null);
  const [view, setView] = useState<'analysis' | 'history' | 'mail'>('analysis');
  // Each click on the icon over Gmail checks the mail again.
  const [mailCheck, setMailCheck] = useState(0);
  const [live, setLiveMap] = useState<Record<string, Application | null>>({});
  const setLive = useCallback((id: string, a: Application | null) => setLiveMap((m) => ({ ...m, [id]: a })), []);
  // The browser's rows of the vacancies, read once for the outcomes and the analysis; again for each analysis shown.
  const shownApp = appOf(state, live);
  const shownId = state.kind === 'done' ? state.data.sessionId : '';
  const stateOf = useVacancyStates(shownApp, shownId);
  // Changed in History (☰) or by a letter (✉): the open analysis of the same vacancy must show it too.
  const onApplication = (a: Application) => {
    if (state.kind === 'done' && a.sessionIds.includes(state.data.sessionId)) setLive(state.data.sessionId, a);
  };
  const [moved, setMoved] = useState(false);
  const busy = useRef(false);
  // A later run owns the panel: what an earlier one still waits for from the companion must not replace it.
  const runNo = useRef(0);
  const analyzedUrl = useRef('');
  const { forms, error: formsError, onTabUrl, onAnalysis } = useForms();

  const showMail = useCallback(() => {
    setMailCheck((n) => n + 1);
    setView('mail');
  }, []);

  const run = useCallback(async (force = false) => {
    if (busy.current) return;
    busy.current = true;
    const no = ++runNo.current;
    // Loading at once, in the same render: coming from ☰, the old answer must not be shown again, or its
    // unfinished search, let go here, would start for a vacancy the tab has left.
    setView('analysis');
    setState({ kind: 'loading', url: '', step: 'page' });
    unfinishedSources.forEach((key) => searchedSources.delete(key));
    unfinishedSources.clear();
    let from: OpenedFrom | undefined;
    const show = (page: PageCapture, data: AnalyzeResponse, link: Link) => {
      if (no !== runNo.current) return;
      // A new answer carries the companion's current status; what this panel changed before is stale now.
      setLiveMap({});
      setState({ kind: 'done', data, page, link, from });
      const { company, title } = data.result.vacancy;
      onAnalysis(analyzedUrl.current, { id: data.clientId ?? data.sessionId, company, title });
    };
    try {
      let tab = await panelTab();
      // Another page now: what the reveal gave was for the one before.
      const at = tab?.pendingUrl || tab?.url || '';
      setRevealed((r) => (r?.url && canonicalUrl(r.url) === canonicalUrl(at) ? r : null));
      // A Hirify original's tab: its panel reveals, follows the link and checks it first; then the page it was led to.
      // Kept for the tab's later runs: what the reveal gave is shown nowhere else.
      const job = tab?.id ? await originalJob(tab) : undefined;
      // Without a link (Hirify gave only contacts) the vacancy is Hirify's page: its analysis is shown here (a repeat,
      // nothing paid), with the resume and the message to the contact (the user's decision, 2026-12-03).
      const outcome = tab?.id && job
        ? { ...(await runOriginalJob(tab.id, job.key, job.job, (s) => no === runNo.current && setState({ kind: 'loading', url: '', step: s }))), job: job.job }
        : tab && (await doneOriginalJob(tab));
      if (outcome) {
        setRevealed(outcome);
        if (outcome.error) return setState({ kind: 'idle' });
      }
      if (outcome && tab?.id && job && outcome.revealed?.links.length) {
        await waitTabComplete(tab.id);
        tab = await browser.tabs.get(tab.id);
        setRevealed({ ...outcome, url: tab.pendingUrl || tab.url });
      }
      // None in an outcome saved by an older build.
      const hirifyPage = outcome && !outcome.revealed?.links.length ? outcome.job?.page : undefined;
      if (hirifyPage) {
        analyzedUrl.current = ''; // the tab stays on the waiting page: never "another page" there
        const { data, link } = await analyzePage(hirifyPage, (step) => no === runNo.current && setState({ kind: 'loading', url: hirifyPage.url, step }), force);
        return show(hirifyPage, data, link);
      }
      if (!tab?.id || !tab.url?.startsWith('http')) throw withDetails(new Error(tr('Откройте страницу вакансии и нажмите на иконку ещё раз.', 'Open a job page and click the icon again.')), { expected: true });
      analyzedUrl.current = tab.url;
      onTabUrl(tab.url);
      onAnalysis(tab.url);
      setMoved(false);
      const step = (step: LoadingStep) => void (no === runNo.current && setState({ kind: 'loading', url: tab.url!, step }));
      step('page');
      // The original-posting tab is opened by us and may still be loading (and rendering scripts).
      if (tab.status !== 'complete') await waitTabComplete(tab.id);
      from = await openedFrom(tab.id, (await browser.tabs.get(tab.id)).url ?? tab.url);
      if (from && Date.now() - Date.parse(from.at) < 15_000) await new Promise((r) => setTimeout(r, 2000));
      // With the page markup (saved as page.html); the source search's background tabs need only the text.
      const [inj] = await browser.scripting.executeScript({ target: { tabId: tab.id }, func: capturePage, args: [true] });
      const page = inj?.result;
      if (!page) throw new Error(tr('Не удалось прочитать страницу. Обновите вкладку и нажмите ↻.', 'Could not read the page. Reload the tab and press ↻.'));
      // Never analysed. By the page that was read, before anything is sent: the tab may have been on its way to Gmail.
      if (isGmail(page.url)) {
        onTabUrl(page.url);
        setState({ kind: 'idle' });
        return showMail();
      }
      const settings = await loadSettings();
      from = await openedFrom(tab.id, page.url); // the page that was read
      // Not for ↻: a re-analysis must be able to rebuild the resume made from the aggregator's one (prepareCv).
      const sourceOf = force ? undefined : from?.id;

      // 1. A repeat, found in the browser: shown at once, the companion adds its status when it answers.
      // On the original posting one made before its tab was opened is not enough: its text may be newer than the
      // aggregator's, and only a new analysis is linked to that one. Once made, it is a repeat as any other.
      // Found from an analysis of the employer's own text: that one is the repeat, looked up by its own address (Hirify
      // says they are one; the texts may differ), and Claude is not asked again.
      const since = from?.sameText ? undefined : from?.at;
      const asked = from?.sameText && from.page ? { ...page, url: from.page } : page;
      if (!force) step('repeat');
      const known = force ? null : await recall(asked, since);
      if (known) {
        show(page, fromLocal(known), 'waiting');
        busy.current = false; // ↻ works while the companion checks
        const checked = await checkRepeat(asked, since).catch((e) => (void logProblem('repeat not checked', e), OFFLINE));
        if ('answer' in checked) return show(page, checked.answer, 'ok');
        if ('offline' in checked) return show(page, fromLocal(known), 'offline');
        // Deleted from the log meanwhile: analysed again, as before.
        if (no !== runNo.current) return;
        busy.current = true;
      }

      // 2. With an API key the browser asks the model itself, without waiting for the companion.
      let refused: string | undefined;
      if (settings.provider === 'api' && settings.apiKey) {
        step('claude');
        const made = await analyzeDirect(page, sourceOf);
        if ('error' in made) throw withDetails(new Error(made.error), { logged: true });
        if ('data' in made) {
          const { clientId } = made.data;
          const local = fromLocal(made.data);
          if (made.unsaved) return show(page, local, 'unsaved');
          show(page, local, 'waiting');
          busy.current = false; // ↻ works while the companion saves
          // 3. Saved in the browser already; the companion saves its copy now or when it is running again.
          const saved = await saveDirect(clientId!).catch((e) => (void logProblem('not saved by the companion', e), OFFLINE));
          const found = 'sent' in saved ? await checkRepeat(page, since).catch(() => OFFLINE) : saved;
          // Never another analysis of this vacancy in place of the one just made.
          if ('answer' in found && found.answer.clientId === clientId) show(page, asNew(found.answer), 'ok');
          else show(page, local, 'offline');
          void syncMemory();
          return;
        }
        refused = made.useCompanion;
      }

      step('companion');
      const data = await insteadOfBrowser(refused, analyze(settings, page, force, sourceOf, since));
      show(page, data, 'ok');
      void syncMemory();
    } catch (e) {
      void logProblem('analysis', e);
      if (no === runNo.current) setState({ kind: 'error', message: e instanceof Error ? e.message : String(e), reload: e instanceof OldBackground });
    } finally {
      if (no === runNo.current) busy.current = false;
    }
  }, [onTabUrl, onAnalysis, showMail]);

  /** A click on the icon or on ↻: over Gmail the mail is checked, any other page is analysed. */
  const open = useCallback(async () => {
    const tab = await panelTab().catch(() => undefined); // run() says what is wrong
    return isGmail(tab?.url ?? '') ? showMail() : run();
  }, [run, showMail]);

  useEffect(() => {
    void open();
    void syncMemory(); // rules and analyses for the next vacancy; nothing here waits for it
    const onMsg = (m: { type?: string; tabId?: number }) => {
      if (m?.type === 'analyze' && (!TAB_ID || m.tabId === TAB_ID)) void open();
    };
    // Same tab, another page (e.g. the next job in LinkedIn search): the analysis is for the old one.
    const onUpdated = (tabId: number, info: { url?: string }) => {
      if (tabId === TAB_ID && info.url) onTabUrl(info.url);
      // Back on the analysed page (e.g. via the banner's link): the analysis is current again.
      // Canonical: LinkedIn rewrites the query of the same job page (refId, origin) after it loads.
      if (tabId === TAB_ID && info.url && analyzedUrl.current) setMoved(!sameLink(analyzedUrl.current, info.url));
    };
    browser.runtime.onMessage.addListener(onMsg);
    browser.tabs.onUpdated.addListener(onUpdated);
    return () => {
      browser.runtime.onMessage.removeListener(onMsg);
      browser.tabs.onUpdated.removeListener(onUpdated);
    };
  }, [open, onTabUrl]);

  return (
    <div className="app">
      <header>
        <BuildBadge />
        <nav>
          <button title={tr('Проверить почту: найти в Gmail письма по вакансиям', 'Check the mail: find the letters about the vacancies in Gmail')} className={view === 'mail' ? 'active' : ''} onClick={() => setView(view === 'mail' ? 'analysis' : 'mail')}>
            ✉
          </button>
          <button title={tr('Проанализировать вкладку (повторную вакансию покажет из истории), а в Gmail проверить почту', 'Analyse this tab (a repeat vacancy is shown from history); in Gmail, check the mail')} onClick={() => void open()}>↻</button>
          <button title={tr('История анализов', 'Analysis history')} className={view === 'history' ? 'active' : ''} onClick={() => setView(view === 'history' ? 'analysis' : 'history')}>
            ☰
          </button>
          <button title={tr('Настройки', 'Settings')} onClick={() => browser.runtime.openOptionsPage()}>⚙</button>
        </nav>
      </header>
      {moved && view === 'analysis' && state.kind === 'done' && (
        <div className="banner warn moved">
          {tr('На вкладке открыта другая страница, анализ ниже относится к', 'This tab shows another page now; the analysis below is for the')}{' '}
          <a
            href={analyzedUrl.current}
            title={`${tr('Вернуть вкладку на проанализированную вакансию', 'Take the tab back to the analysed vacancy')}: ${analyzedUrl.current}`}
            onClick={(e) => {
              // A plain click brings this tab back (its panel shows this analysis); Ctrl/middle click opens a new tab.
              if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              if (TAB_ID) browser.tabs.update(TAB_ID, { url: analyzedUrl.current });
            }}
          >
            {tr('прошлой', 'previous one')}
          </a>
          .{' '}
          <button className="linklike" onClick={() => run()}>
            ↻ {tr('Проанализировать эту', 'Analyse this one')}
          </button>
        </div>
      )}
      <FormsLine forms={forms} error={formsError} />
      {view === 'history' ? <History onApplied={onApplication} /> : view === 'mail' ? <Mail key={mailCheck} onChanged={onApplication} /> : (
        <>
          {revealed && <RevealedInfo o={revealed} />}
          {/* The tab is not on Hirify (its waiting page): its vacancy there, without a reveal. */}
          {revealed && state.kind === 'done' && hirifySlug(state.page.url) && <p><HirifySite url={state.page.url} /></p>}
          {/* Without a link there is no page to analyse: "open a job page" would only confuse. */}
          {/* Hirify gave no link here: "Open the original" would only reveal the same again. */}
          {state.kind === 'done' && TAB_ID && <PanelHold tabId={TAB_ID} state={state} app={appOf(state, live)} setLive={setLive} stateOf={stateOf} />}
          {!(revealed && state.kind === 'idle') && <Analysis state={state} onForce={() => run(true)} live={live} setLive={setLive} stateOf={stateOf} noOriginal={!!revealed && !revealed.revealed?.links.length} />}
        </>
      )}
    </div>
  );
}

/** The tab is held until the vacancy has its outcome (lib/decision.ts); the outcomes above the analysis. */
/** The application of the analysis shown: as changed in this panel or window (`live`), else as the answer gave it. */
export const appOf = (state: State, live: Record<string, Application | null>): Application | null =>
  state.kind !== 'done' ? null : state.data.sessionId in live ? live[state.data.sessionId]! : (state.data.previous?.application ?? null);

type StateOf = ReturnType<typeof useVacancyStates>;

function PanelHold({ tabId, state, app, setLive, stateOf }: { tabId: number; state: Extract<State, { kind: 'done' }>; app: Application | null; setLive: (id: string, a: Application | null) => void; stateOf: StateOf }) {
  const d = state.data;
  const ids = [d.sessionId, d.clientId ?? ''].filter(Boolean);
  const site = /^https?:/.test(state.page.url);
  const urls = [state.page.url, ...(app?.urls ?? [])];
  // The model's "not mine at all" (q1 no) needs no answer, also before the browser has its row.
  const hold = useHold({ ids, urls, reopen: decidePage(d.sessionId), tabId, site, active: d.result.answers.q1?.answer !== 'no', known: app?.status === 'applied', changed: app });
  return (
    <DecisionBar id={d.sessionId} ids={ids} urls={urls} company={d.result.vacancy.company} online={state.link === 'ok'} canSend={state.link === 'ok' || state.link === 'offline'} onApp={(a) => setLive(d.sessionId, a)} hold={hold} repeat={linkedByDuplicate(d, state.page.url)} likely={likelyAction(d, stateOf(d.sessionId, d.clientId), app)} />
  );
}

/**
 * Of a repeat: how sure it is the same vacancy (the same address, else the text's similarity), and how that vacancy ended
 * (its outcome, else its phase), so that "Дубль" is pressed knowing it.
 */
function RepeatInfo({ d, v }: { d: AnalyzeResponse; /** That vacancy's row in the browser; none without the companion (the copy may be old). */ v?: Vacancy | null }) {
  const by = d.cachedBy;
  const sure = !!by && (by.sameUrl || by.similarity >= SURE_SIMILARITY * 100);
  return (
    <>
      {by && (
        <span
          className={`repeat-by ${sure ? 'sure' : 'unsure'}`}
          title={tr(
            `Повтор находится по тому же адресу или по тексту, совпадающему от ${SAME_SIMILARITY * 100}%. Чем ближе к 100%, тем вернее; при сомнении нажмите ↻.`,
            `A repeat is found by the same address or by a text matching from ${SAME_SIMILARITY * 100}%. The closer to 100%, the surer; when in doubt press ↻.`,
          )}
        >
          {sure ? '✓' : '≈'} {by.sameUrl ? tr(`тот же адрес, текст ${by.similarity}%`, `same address, text ${by.similarity}%`) : tr(`по тексту: ${by.similarity}%`, `by the text: ${by.similarity}%`)}
        </span>
      )}
      {v && <> {tr('Что с той вакансией', 'What became of it')}: <StateBadge v={v} />.</>}
    </>
  );
}

/** What we know from before: same vacancy analysed earlier, its folder and application status. */
function PreviousBanner({ d, app, v, onForce }: { d: AnalyzeResponse; app: Application | null; v: Vacancy | null | undefined; onForce: () => void }) {
  const p = d.previous;
  const same = p.matches.filter((m) => m.same);
  const similar = p.matches.filter((m) => !m.same);
  if (!d.cached && !same.length && !similar.length && !app) return null;
  return (
    <div className={`banner ${app?.status === 'applied' ? 'applied' : 'info'}`}>
      {app?.status === 'applied' ? (
        <div>📨 {p.application?.appliedAt === app.appliedAt ? tr('Уже откликались', 'Already applied') : tr('Отклик отправлен', 'Application sent')} {fmtDate(app.appliedAt)}</div>
      ) : app ? (
        <div>{tr('Эта вакансия уже в работе', 'This vacancy is already in progress')}: {statusLabel(app.status)}, {tr('отклик не отмечен', 'application not marked as sent')}</div>
      ) : null}
      {d.cached ? (
        <div className="sub">
          {tr(`Уже анализировали ${fmtDate(d.cachedAt)}, показан тот анализ без нового запроса к Claude`, `Analysed before on ${fmtDate(d.cachedAt)}; that analysis is shown without a new Claude request`)}
          {p.sameCount > 1 ? tr(` (всего анализов этой вакансии: ${p.sameCount})`, ` (analyses of this vacancy: ${p.sameCount})`) : ''}. <RepeatInfo d={d} v={v} />{' '}
          <a href="#" onClick={(e) => (e.preventDefault(), onForce())}>↻ {tr('Проанализировать заново', 'Analyse again')}</a>
        </div>
      ) : same.length ? (
        <div className="sub">{tr(`Эту вакансию уже анализировали ${fmtDate(same[0]?.createdAt)} (анализов до этого: ${p.sameCount}).`, `This vacancy was analysed before on ${fmtDate(same[0]?.createdAt)} (earlier analyses: ${p.sameCount}).`)}</div>
      ) : null}
      {similar.length > 0 && (
        <div className="sub">
          {tr('Похожие вакансии (считаются другими: анализы и папки откликов у них отдельные)', 'Similar vacancies (they count as different: their analyses and application folders are separate)')}:
          {similar.map((m) => (
            <div key={m.sessionId}>
              <ApplicationLink id={m.sessionId}>{[m.title, m.company].filter(Boolean).join(' · ') || m.sessionId}</ApplicationLink>
              {`: ${tr(`текст совпадает на ${m.similarity}%, анализ`, `text match ${m.similarity}%, analysed`)} ${fmtDate(m.createdAt)}`}
              {m.status && <>, <b>{statusLabel(m.status)}{m.appliedAt && ` ${fmtDate(m.appliedAt)}`}</b></>}
            </div>
          ))}
        </div>
      )}
      {app && <div className="sub small">{tr('Папка', 'Folder')}: <CopyPath path={app.folder} /></div>}
    </div>
  );
}

/** The other applications sent to this company or for this vacancy; each with its company's name, which may be another. */
function SentToCompany({ sent }: { sent: SentBefore[] }) {
  const stateOf = useVacancyStates(sent);
  return (
    <>
      <div>🏢 {tr('В эту компанию или на эту вакансию уже откликались', 'Already applied to this company or for this vacancy')}{sent.length > 1 && ` (${sent.length})`}:</div>
      {sent.map((a) => (
        <div key={`${a.folder} ${a.title} ${a.appliedAt}`} className="sub sent" title={a.folder}>
          <div>
            📨 {fmtDate(a.appliedAt)} · <ApplicationLink id={a.id}>{a.title}</ApplicationLink> · {a.company}
            <StateOr v={stateOf(a.id)} before=" · ">{answerLabel(a)}</StateOr>
          </div>
          {a.resume && <ResumeChanges resume={a.resume} />}
        </div>
      ))}
    </>
  );
}

/** Searched for, or being searched for now. */
const searchedSources = new Set<string>();
/** Of those, not searched to the end (the companion was off), nothing saved: the next ↻ searches again, not the return from ☰. */
const unfinishedSources = new Set<string>();

/**
 * Original posting: on this tab (opened from an aggregator) says where it came from; otherwise shows
 * the saved search result, or runs the search once per analysis and opens the original in a new tab.
 */
function SourceBar({ d, page, link, from }: { d: AnalyzeResponse; page: PageCapture; link: Link; from?: OpenedFrom }) {
  const [r, setR] = useState<SourceResult | null>(d.source);
  const [progress, setProgress] = useState('');
  // The same analysis before and after the companion gave it a session id: the search goes on.
  const key = d.clientId ?? d.sessionId;
  const shownKey = useRef('');
  // A new analysis is searched for at once; a repeat may have been searched (and paid for) already, only the
  // companion knows for sure.
  const ready = !d.cached || link === 'ok';
  useEffect(() => {
    if (shownKey.current !== key || d.source) setR(d.source);
    shownKey.current = key;
    if (from || d.source || !ready || searchedSources.has(key)) return;
    searchedSources.add(key);
    (async () => {
      const s = await loadSettings();
      if (!s.findSource) return;
      // Hirify itself knows it: the button below asks for it (HirifyOriginal).
      if (s.hirifyKey && hirifySlug(page.url)) return;
      // A letter offering a job (the Hirify window's queue): the recruiter's own text, no posting of it to find.
      if (isGmail(page.url)) return;
      setProgress(tr('Ищу первоисточник вакансии…', 'Looking for the original posting…'));
      const res = await findSource(s, d, page, setProgress);
      setProgress('');
      setR(res);
      saveSource(key, res);
      if (res.status === 'found' && res.url) await openSourceTab(res.url, key, res.similarity, page.url);
    })().catch((e) => {
      if (e instanceof CompanionOffline) unfinishedSources.add(key);
      void logProblem('source search', e, { sessionId: key });
      setProgress('');
      setR({ status: 'error', error: e instanceof Error ? e.message : String(e), checkedAt: new Date().toISOString() });
    });
  }, [key, ready, d.source, from]);

  if (from?.byLink)
    return (
      <div className="banner source small">
        📍 {tr(`Ссылка этой вакансии из ${from.via}; текст на странице другой. Анализ этой страницы привязан к той же вакансии.`, `The link of this vacancy from ${from.via}; the page's text differs. The analysis of this page is linked to the same vacancy.`)}
      </div>
    );
  if (from)
    return (
      <div className="banner source">
        📍 {tr('Первоисточник вакансии', 'The original posting')}
        {tr(`, найден с ${from.via}`, `, found from ${from.via}`)}
        {from.similarity !== undefined && tr(` (совпадение текста ${from.similarity}%)`, ` (text match ${from.similarity}%)`)}. {tr('Откликайтесь здесь.', 'Apply here.')}
      </div>
    );
  if (progress) return <div className="banner info small"><span className="spinner-inline" /> {progress}</div>;
  if (!r) return null;
  const open = (url: string, similarity?: number) => (e: React.MouseEvent) => {
    e.preventDefault();
    openSourceTab(url, key, similarity, page.url);
  };
  if (r.status === 'already_source')
    return (
      <div className="banner source small">
        ✓ {tr('Это первоисточник вакансии', 'This is the original posting')} (
        {r.method === 'ats-host' ? tr('система подбора компании', 'the company’s applicant tracking system') : tr('сайт компании', 'the company site')}).
      </div>
    );
  if (r.status === 'found' && r.url)
    return (
      <div className="banner source small">
        ↗ {tr('Первоисточник', 'Original posting')}: <a href="#" onClick={open(r.url, r.similarity)}>{hostOf(r.url)}</a> ({tr('совпадение текста', 'text match')} {r.similarity}%).
      </div>
    );
  if (r.status === 'candidates' && r.candidates?.length)
    return (
      <div className="banner info small">
        {tr('Возможно, первоисточник (не уверен)', 'Possibly the original posting (not sure)')}:{' '}
        {r.candidates.slice(0, 3).map((c, i) => (
          <span key={c.url}>
            {i > 0 && ', '}
            {/* Not linked to this analysis: it may be another vacancy. */}
            <a href={c.url} target="_blank" rel="noreferrer">{hostOf(c.url)}</a> {c.similarity}%
          </span>
        ))}
      </div>
    );
  if (r.status === 'not_found')
    return (
      <div className="banner info small">
        {tr('Первоисточник не найден', 'Original posting not found')}{r.companyWebsite ? <>; {tr('сайт компании', 'company site')}: <a href={r.companyWebsite} target="_blank" rel="noreferrer">{hostOf(r.companyWebsite)}</a></> : ''}.
      </div>
    );
  if (r.status === 'error') return <div className="banner info small">{tr('Поиск первоисточника не удался', 'The original posting search failed')}: {r.error}</div>;
  return null;
}

/** Narrow 📋 between the two: the accepted resume's path to the clipboard again (accept put it there once). */
function CopyCvPathButton({ app }: { app: Application }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="narrow"
      title={tr('Скопировать путь к итоговому резюме', 'Copy the path to the final resume')}
      onClick={async () => {
        await navigator.clipboard.writeText(`${app.folder}\\${app.cvFile}`);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? '✓' : '📋'}
    </button>
  );
}

/** "Sent" mark: the user confirms the application went out (letters may have set it before: shared/marks.ts sentByProof). */
function AppliedButton({ sessionId, app, queued, onChange }: {
  sessionId: string;
  app: Application | null;
  /** The companion must get something else first (see setMark). */
  queued?: boolean;
  onChange: (a: Application | null) => void;
}) {
  const applied = app?.status === 'applied';
  return (
    <MarkButton
      id={sessionId}
      failed="sent mark not set"
      on={applied}
      label={applied ? `✓ ${tr('Отклик отправлен', 'Application sent')} ${fmtDate(app?.appliedAt)}` : `📨 ${tr('Отклик отправлен', 'Application sent')}`}
      title={applied ? tr('Снять отметку об отклике', 'Remove the sent mark') : tr('Отметить, что отклик отправлен', 'Mark the application as sent')}
      toggle={async () => onChange(await setMark(sessionId, 'applied', !applied, queued))}
    />
  );
}

/** Without the companion: the last status it gave, always with its date, and the mark that can be made now. */
function OfflineStatus({ d }: { d: AnalyzeResponse }) {
  const [known, setKnown] = useState<KnownStatus | null>(null);
  const stateOf = useVacancyStates(known);
  useEffect(() => {
    knownStatus(d.sessionId).then(setKnown, (e) => logProblem('status not read', e));
  }, [d.sessionId]);
  if (!known) return null;
  return (
    <div className="sub">
      {known.at && (known.application || known.sent.length > 0) && (
        <div>
          {tr(`По данным на ${fmtDate(known.at)} и вашим отметкам после этого`, `As of ${fmtDate(known.at)}, with your marks since then`)}
          {known.application && <StateOr v={stateOf(d.sessionId)} before=": ">: {statusLabel(known.application.status)}{answerLabel(known.application)}</StateOr>}
        </div>
      )}
      <AppliedButton sessionId={d.sessionId} app={known.application} queued={!d.sessionPath} onChange={(application) => setKnown({ ...known, application })} />
      {known.sent.length > 0 && (
        <>
          <SentToCompany sent={known.sent} />
          <div className="small">{tr('Правки этих резюме покажет companion.', 'The companion will show the changes made in these resumes.')}</div>
        </>
      )}
    </div>
  );
}

/** The analysis as the panel shows it; also in the Hirify queue's window. */
export function Analysis({ state, onForce, live, setLive, stateOf, noOriginal }: {
  state: State;
  onForce: () => void;
  /** "Open the original" is shown elsewhere (the Hirify queue's row of actions). */
  noOriginal?: boolean;
  /** Application status changed in this panel, by session id: kept in App so it survives History (☰). */
  live: Record<string, Application | null>;
  setLive: (id: string, a: Application | null) => void;
  /** The browser's rows of the vacancies (useVacancyStates), read once by the page. */
  stateOf: StateOf;
}) {
  const app = appOf(state, live);
  const setApp = (a: Application | null) => state.kind === 'done' && setLive(state.data.sessionId, a);
  if (state.kind === 'idle') return <p className="muted">{tr('Откройте вакансию и нажмите на иконку.', 'Open a job page and click the icon.')}</p>;
  if (state.kind === 'loading')
    return (
      <div className="loading">
        <Progress text={stepText(state.step)} />
        <p className="muted small">{state.url}</p>
      </div>
    );
  if (state.kind === 'error') return <ErrorBanner message={state.message} reload={state.reload} />;

  const d = state.data;
  const linked = state.link === 'ok';
  const v = stateOf(d.sessionId, d.clientId);
  const r = d.result;
  const failed = failedFilters(r);
  const shown = new Set(visibleQuestions(r));
  // The CV actions sit under line 8 once the vacancy has its copy of the resume.
  const hasCv = linked && !!app?.cvFile;
  const actions = hasCv ? (
    <div className="accept-row">
      <AcceptButton sessionId={d.sessionId} app={app!} onChange={setApp} />
      {app!.readyAt && <CopyCvPathButton app={app!} />}
      <AppliedButton sessionId={d.sessionId} app={app} onChange={setApp} />
      {/* The companion knows every contact (also those Hirify gave); it shows nothing when there is none. */}
      {app!.readyAt && <TelegramSend sessionId={d.sessionId} onChange={setApp} />}
    </div>
  ) : null;
  // The copy may have been made from another template since the answer came.
  const cvFile = app?.cvFile || d.cvFile;
  const otherTemplate = (cvFile ? templateOfFile(cvFile) : cvTemplate(r)) === 'pmo' ? 'standard' : 'pmo';
  const line = (id: QuestionId) =>
    !shown.has(id) ? null : id === 'q8' && linked ? (
      <CvLine
        key={id}
        a={r.answers.q8}
        below={actions}
        sessionId={d.sessionId}
        file={cvFile}
        likely={!app?.cvFile && likelyAction(d, v, app) === 'apply'}
        other={app?.status === 'applied' ? undefined : otherTemplate}
        onReady={setApp}
      />
    ) : (
      <Line key={id} id={id} a={r.answers[id]} />
    );
  const group = (title: string, ids: QuestionId[]) =>
    ids.some((id) => shown.has(id)) ? (
      <>
        <h3>{title}</h3>
        <ol className="answers">{ids.map(line)}</ol>
      </>
    ) : null;

  return (
    <div className="result">
      {/* Only for a vacancy already in work when analysed; its status line follows the buttons below. */}
      {linked ? (
        <PreviousBanner d={d} app={d.previous?.application ? app : null} v={v} onForce={onForce} />
      ) : (
        // No status from the browser's memory: it may be old. It and the actions come with the companion.
        <div className={`banner small ${state.link === 'waiting' ? 'info' : 'warn'}`}>
          {state.link === 'waiting' && <span className="spinner-inline" />}{' '}
          {d.cached ? <>{tr(`Уже анализировали ${fmtDate(d.cachedAt)}, показан тот анализ.`, `Analysed before on ${fmtDate(d.cachedAt)}; that analysis is shown.`)} <RepeatInfo d={d} /></> : tr('Анализ готов.', 'The analysis is ready.')}{' '}
          {state.link === 'waiting'
            ? tr('Связываюсь с companion…', 'Contacting the companion…')
            : state.link === 'unsaved'
              ? tr(
                  'Сохранить его в браузере не удалось: он есть только в этой панели, в companion он не попадёт. Скопируйте отчёт.',
                  'The browser could not save it: it is only in this panel and will not reach the companion. Copy the report.',
                )
              : tr(
                  'Companion недоступен, резюме пока нет. Анализ и отметки сохранены в браузере; когда companion заработает, нажмите ↻.',
                  'The companion is unavailable: no resume for now. The analysis and the marks are saved in the browser; when the companion runs again, press ↻.',
                )}
          {d.cached && state.link === 'offline' && (
            <>
              {' '}
              <a href="#" onClick={(e) => (e.preventDefault(), onForce())}>↻ {tr('Проанализировать заново', 'Analyse again')}</a>
            </>
          )}
          {state.link === 'offline' && <OfflineStatus d={d} />}
        </div>
      )}
      {/* An older companion (not restarted) does not send it. */}
      {linked && d.previous?.sent?.length > 0 && (
        <div className="banner applied">
          <SentToCompany sent={d.previous.sent} />
        </div>
      )}
      <SourceBar d={d} page={state.page} link={state.link} from={state.from} />
      {!noOriginal && !state.from && d.source?.status !== 'found' && <HirifyOriginal key={d.clientId ?? d.sessionId} d={d} page={state.page} />}
      {d.template === 'not_mine' ? (
        // Why it is not mine (filter 1), open at once: the first thing to read on such a vacancy.
        <details className="banner error" open>
          <summary>
            <span className="q">{tr('Вакансия совсем не моя', 'This job is not mine at all')}</span>
          </summary>
          <div className="sub">{justificationText(r.answers.q1)}</div>
        </details>
      ) : failed.length ? (
        <div className="banner warn">{tr('Не пройдены фильтры', 'Failed filters')}: {failed.map((id) => id.slice(1)).join(', ')}</div>
      ) : null}

      <section>
        <div className="vacancy">
          <div className="title">{r.vacancy.title}</div>
          <div className="muted oneline" title={[r.vacancy.company, r.vacancy.location].filter(Boolean).join(' · ')}>
            {[r.vacancy.company, r.vacancy.location].filter(Boolean).join(' · ')}
          </div>
        </div>
      </section>

      <section>
        {group(tr('Фильтры', 'Filters'), ['q1', 'q2', 'q3'])}
        {group(tr('Сильные стороны', 'Strengths'), ['q4', 'q5', 'q6', 'q7'])}
        {group(tr('Итог', 'Summary'), ['q8', 'q9', 'q10'])}
      </section>

      <section>
        <div className="row">
          <h3>{tr('Что они ищут', 'What they look for')}</h3>
          <CopyButton text={r.looking_for} label={tr('Копировать', 'Copy')} />
        </div>
        <pre className="copytext">{r.looking_for}</pre>
        {d.warnings.map((w) => (
          <p key={w} className="muted small">⚠ {w}</p>
        ))}
      </section>

      <footer>
        {linked && !hasCv && (
          <div className="row">
            <AppliedButton sessionId={d.sessionId} app={app} onChange={setApp} />
          </div>
        )}
        <Tools d={d} linked={linked} />
        <p className="muted small">
          {d.model}
          {d.sessionPath && ` · ${tr('лог', 'log')}: ${d.sessionPath}`}
        </p>
      </footer>
    </div>
  );
}

/** The bottom buttons, always in one row: what "Continue in Claude" says goes under it, not between them. */
function Tools({ d, linked }: { d: AnalyzeResponse; linked: boolean }) {
  const [msg, setMsg] = useState('');
  return (
    <>
      <div className="tools">
        <ChatButton id={d.clientId ?? d.sessionId} />
        {linked && <ContinueButton id={d.sessionId} onMessage={setMsg} />}
        {/* Rendered here, in the interface language: a saved report may be in the other one. */}
        <CopyButton
          text={renderReport(d)}
          label={`📋 ${tr('Отчёт', 'Report')}`}
          doneLabel={`✓ ${tr('Отчёт', 'Report')}`}
          title={tr('Копировать отчёт', 'Copy report')}
        />
      </div>
      {msg && <div className="muted small">{msg}</div>}
    </>
  );
}

/** Cost of preparing the application: all analyses of the vacancy and their searches (this one alone if no folder); none when unknown. */
function CostLabel({ s }: { s: SessionMeta }) {
  const total = s.application ? s.applicationCostUsd : s.costUsd;
  if (total == null) return null;
  // claude -p reports what the same calls would cost on the API; the subscription is not charged per call.
  const approx = s.provider === 'subscription' ? '≈' : '';
  const title = s.applicationCostUsd != null && s.costUsd != null && s.applicationCostUsd !== s.costUsd
    ? tr(`Все анализы этой вакансии, поиск первоисточника и чаты в браузере; этот анализ: ${usd(s.costUsd)}`, `All analyses of this vacancy, the original posting search and the chats in the browser; this analysis: ${usd(s.costUsd)}`)
    : tr('Анализ, поиск первоисточника и чат в браузере', 'Analysis, original posting search and the chat in the browser') +
      (approx ? tr(' (оценка claude -p по ценам API, подписка не списывает за вызов)', ' (claude -p estimate at API prices; the subscription is not charged per call)') : '');
  return <span title={title}> · {approx}{usd(total)}</span>;
}

/** "Invited to an interview": the user's mark on the vacancy's application (rows whose application was sent). */
function InterviewButton({ s, queued, onChange }: { s: SessionMeta; queued: boolean; onChange: (interviewAt: string | null) => void }) {
  const on = !!s.interviewAt;
  return (
    <MarkButton
      id={s.id}
      failed="interview mark not set"
      on={on}
      label={on ? `✓ ${tr('Собес', 'Interview')} ${fmtDate(s.interviewAt ?? undefined)}` : `🎤 ${tr('Собес', 'Interview')}`}
      title={on ? tr('Снять отметку о собеседовании', 'Remove the interview mark') : tr('Отметить, что позвали на собеседование', 'Mark that you were invited to an interview')}
      toggle={async () => onChange((await setMark(s.id, 'interview', !on, queued))?.interviewAt ?? null)}
    />
  );
}

/** The mark of a refusal comes from a letter; here it can only be taken back. */
function RejectedButton({ s, queued, onChange }: { s: SessionMeta; queued: boolean; onChange: (rejectedAt: string | null) => void }) {
  return (
    <MarkButton
      id={s.id}
      failed="rejection mark not removed"
      on
      label={`✓ ${tr('Отказ', 'Rejected')}`}
      title={tr('Снять отметку об отказе (она из письма)', 'Remove the rejection mark (it comes from a letter)')}
      toggle={async () => onChange((await setMark(s.id, 'rejected', false, queued))?.rejectedAt ?? null)}
    />
  );
}

/** Sent applications: Explorer on the sent resume and the saved vacancy text in a new tab, in one click. */
function OpenSentButton({ id }: { id: string }) {
  const title = tr('Открыть папку с отправленным резюме и описание вакансии', 'Open the folder with the sent resume and the job description');
  return (
    <MarkButton
      id={id}
      failed="sent application not opened"
      on={false}
      label="📂"
      title={title}
      toggle={async () => {
        // The tab first, Explorer over it; neither one's failure stops the other.
        const tab = browser.tabs.create({ url: vacancyPage(id) });
        const folder = loadSettings().then((s) => openFolder(s, id));
        const failed = (await Promise.allSettled([tab, folder])).find((r) => r.status === 'rejected');
        if (failed) throw failed.reason;
      }}
    />
  );
}

/** Rows without a vacancy folder: the q8 step from the history (folder, tailored copy, Word); the row then gets "Application sent". */
function ResumeButton({ s, onDone }: { s: SessionMeta; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  return (
    <>
      <button
        disabled={busy}
        title={tr('Создать папку вакансии, подготовить резюме под неё и открыть в Word', 'Create the vacancy folder, tailor the resume to it and open it in Word')}
        onClick={async () => {
          setBusy(true);
          setMsg('');
          try {
            const r = await prepareCv(await loadSettings(), s.id);
            setMsg(r.note ?? '');
            onDone();
          } catch (e) {
            void logProblem('resume not prepared', e, { sessionId: s.id });
            setMsg(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? tr('Готовлю…', 'Preparing…') : `📄 ${tr('Резюме', 'Resume')}`}
      </button>
      {msg && <span className="muted small">{msg}</span>}
    </>
  );
}

function History({ onApplied }: { onApplied: (a: Application) => void }) {
  const [list, setList] = useState<HistoryList | null>(null);
  const stateOf = useVacancyStates(list);
  const [error, setError] = useState('');
  // Only the newest answer counts: one asked for before a click would show the old mark again.
  const asked = useRef(0);
  const load = useCallback((refresh: boolean) => {
    const n = ++asked.current;
    return history(refresh).then(
      (h) => {
        if (n !== asked.current) return;
        setList(h);
        setError('');
      },
      (e) => {
        void logProblem('history', e);
        if (n === asked.current) setError(e instanceof Error ? e.message : String(e));
      },
    );
  }, []);
  useEffect(() => {
    // The browser's copy at once, the companion's list when it answers.
    load(false).then(() => load(true));
  }, [load]);
  const change = (s: SessionMeta, to: Partial<SessionMeta>) => {
    setList((h) => h && { ...h, rows: h.rows.map((x) => ((s.application ? x.application === s.application : x.id === s.id) ? { ...x, ...to } : x)) });
    void load(true);
  };
  const sent = (s: SessionMeta, a: Application | null) => {
    change(s, { applicationStatus: a?.status ?? null });
    if (a) onApplied(a);
  };
  // Above the list: what the browser has stays usable when the companion answers with an error.
  const failed = error && <div className="banner error">{error} <CopyForClaude /></div>;
  if (!list || (!list.rows.length && list.link === 'waiting')) return failed || <p className="muted">{tr('Загружаю…', 'Loading…')}</p>;
  // Behind the marks still waiting: the folder an interview needs may come from one of them.
  const queued = (s: SessionMeta) => !!s.queued || list.waiting > 0;
  const note = (
    <>
      {failed}
      {(list.link === 'offline' || (list.link === 'ok' && list.waiting > 0)) && (
        <div className="banner warn small">
          {list.link === 'offline'
            ? `${tr('Companion недоступен', 'The companion is unavailable')}${list.at && `, ${tr('данные на', 'data as of')} ${fmtDate(list.at)}`}. `
            : `${tr('Не все отметки подтверждены; причина в журнале ошибок или в журнале companion.', 'Not all marks are confirmed; the reason is in the problem log or the companion’s journal.')} `}
          {list.waiting > 0 && tr(`Отметок ждут отправки: ${list.waiting}.`, `Marks waiting to be sent: ${list.waiting}.`)}
        </div>
      )}
    </>
  );
  if (!list.rows.length) return <>{note}<p className="muted">{tr('Пока пусто.', 'Nothing yet.')}</p></>;
  return (
    <>
    {note}
    <ul className="history">
      {list.rows.map((s) => (
        <li key={s.id}>
          <a href={s.url} target="_blank" rel="noreferrer">{s.title || s.url}</a>
          <div className="muted small">
            {s.company} · {new Date(s.createdAt).toLocaleString(locale())} ·{' '}
            {s.status === 'error' ? tr('ошибка', 'error') : s.template ? templateLabel(s.template as Template) : ''}
            <StateOr v={stateOf(s.id)} before=" · ">
              {s.applicationStatus && <b className={s.applicationStatus === 'applied' ? 'yes' : 'neutral'}> · {statusLabel(s.applicationStatus)}</b>}
              {s.interviewAt && <b className="yes">{answerLabel({ interviewAt: s.interviewAt })}</b>}
              {s.rejectedAt && <b className="no">{answerLabel({ rejectedAt: s.rejectedAt })}</b>}
            </StateOr>
            <CostLabel s={s} />
          </div>
          {!!s.mail?.length && (
            <details className="small">
              <summary>✉ {tr('Письма', 'Letters')}: {s.mail.length}</summary>
              <Letters mail={s.mail} />
            </details>
          )}
          <div className="row">
            {s.rejectedAt && <RejectedButton s={s} queued={queued(s)} onChange={(rejectedAt) => change(s, { rejectedAt })} />}
            {s.status === 'ok' && <ChatButton id={s.clientId ?? s.id} />}
            {!s.queued && list.link !== 'offline' && <ContinueButton id={s.id} />}
            {s.application && s.applicationStatus !== 'applied' && !s.interviewAt ? (
              // Not sent yet: an interview can only follow the application. An interview mark already set stays removable.
              <AppliedButton sessionId={s.id} app={null} queued={queued(s)} onChange={(a) => sent(s, a)} />
            ) : s.application ? (
              <>
                <InterviewButton s={s} queued={queued(s)} onChange={(interviewAt) => change(s, { interviewAt })} />
                {s.applicationStatus === 'applied' && <OpenSentButton id={s.id} />}
              </>
            ) : (
              s.status === 'ok' && s.template && (
                list.link === 'offline' || s.queued ? (
                  // No resume without the companion, but the application may be sent all the same.
                  <AppliedButton sessionId={s.id} app={null} queued={queued(s)} onChange={(a) => sent(s, a)} />
                ) : (
                  <ResumeButton s={s} onDone={() => load(true)} />
                )
              )
            )}
          </div>
        </li>
      ))}
    </ul>
    </>
  );
}
