import { notMineAtAll } from '../../../shared/analysis.ts';
import { namesGiven } from '../../../shared/company.ts';
import { onDataChanged } from '../../lib/changes.ts';
import { sentOf, useVacancyStates } from '../../lib/vacancy-state.tsx';
import { likelyAction, linkedByDuplicate } from '../../lib/likely.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { tr } from '../../../shared/i18n.ts';
import { isGmail } from '../../../shared/mail.ts';
import { useLang } from '../../lib/lang.ts';
import { type AnalyzeResponse, type Application, analyze, analysisIds, insteadOfBrowser } from '../../lib/companion.ts';
import { whenBack } from '../../lib/companion-back.ts';
import { logProblem, withDetails } from '../../lib/problems.ts';
import { type PageCapture, capturePage } from '../../lib/extract.ts';
import { type Checked, OldBackground, analyzeDirect, recall, rememberedVacancy, syncMemory } from '../../lib/engine-client.ts';
import { type OpenedFrom, openedFrom, originalJob } from '../../lib/source.ts';
import { type OriginalOutcome, doneOriginalJob, runOriginalJob } from '../../lib/original-job.ts';
import { hirifySlug } from '../../lib/hirify.ts';
import { HirifySite, RevealedInfo } from '../../lib/HirifyOriginal.tsx';
import { analyzePage, checked, fromLocal, saved } from '../../lib/analyze-page.ts';
import { BuildBadge } from '../../lib/BuildBadge.tsx';
import { Mail } from '../../lib/Mail.tsx';
import { DecisionBar, useHold } from '../../lib/DecisionBar.tsx';
import { decidePage } from '../../lib/decision.ts';
import { canonicalUrl, hostOf, isLinkedIn, postJobLink, sameLink, withoutRole } from '../../../shared/urls.ts';
import { MIN_TEXT, ownLinks, tooShort } from '../../../shared/match.ts';
import { loadSettings } from '../../lib/settings.ts';
import { Analysis, type LoadingStep, type Link, type State, type StateOf, appOf } from './Analysis.tsx';
import { FormsLine, PreparedLine, useForms } from './FormsLine.tsx';
import { AttachCv } from './Lines.tsx';
import { History } from './History.tsx';
import { ListAhead } from './ListAhead.tsx';
import { searchedSources, unfinishedSources } from './SourceBar.tsx';
import { TAB_ID, panelTab, waitTabComplete } from './tab.ts';
import { prepForUrl } from '../../../shared/form-prep.ts';
import { messageOf } from '../../../shared/problems.ts';
import { ON_PHONE } from '../../lib/platform.ts';
import { useWaited } from '../../lib/use-waited.ts';
import { ErrorBanner } from '../../lib/CopyForClaude.tsx';

/** The companion's copy of an analysis just made: the answer of its saving (a repeat of itself only when another flush sent it). */
const savedAnswer = (clientId: string, page: PageCapture, since?: string): Promise<Checked> =>
  saved(clientId).then((r) => ('sent' in r ? checked(page, since) : r));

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
  // Changed in another tab: the buttons show it too, or a click would set the mark again with another time.
  const shownState = useRef(state);
  shownState.current = state;
  useEffect(() => onDataChanged(() => {
    const s = shownState.current;
    if (s.kind !== 'done') return;
    void sentOf(analysisIds(s.data)).then(({ app }) => app && setLive(s.data.sessionId, app)).catch((e) => logProblem('application not read again', e));
  }), [setLive]);
  // Changed in History (☰) or by a letter (✉): the open analysis of the same vacancy must show it too.
  const onApplication = (a: Application) => {
    if (state.kind === 'done' && a.sessionIds.includes(state.data.sessionId)) setLive(state.data.sessionId, a);
  };
  useWaited('analysis', state.kind === 'loading' && state.step, { failed: state.kind === 'error' || !!revealed?.error });
  useWaited("the companion's copy of the analysis", state.kind === 'done' && state.link === 'waiting' && 'companion', { failed: state.kind === 'done' && state.link === 'offline' });
  /** The address the tab went on to from the analysed page, '' while it is there. */
  const [moved, setMoved] = useState('');
  const busy = useRef(false);
  // A later run owns the panel: what an earlier one still waits for from the companion must not replace it.
  const runNo = useRef(0);
  const analyzedUrl = useRef('');
  const { forms, error: formsError, onTabUrl, onAnalysis, prep, filled, resume, letter, attachResume, fillNow, filling, fillNote } = useForms();
  // An accept this browser did not make (on the phone): seen when the application is read again.
  const ready = shownApp?.readyAt;
  useEffect(() => {
    if (ready) attachResume(true);
  }, [ready, attachResume]);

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
      setState({ kind: 'done', data, page, link, from, at: new Date().toISOString(), tabUrl: analyzedUrl.current });
      const { company, title } = data.result.vacancy;
      onAnalysis(analyzedUrl.current, { id: data.clientId ?? data.sessionId, company, title }, from?.id);
    };
    // The companion off: the browser's answer is shown so at once, and the companion asked again when it runs, while this run owns the panel.
    const whenUp = async (ask: () => Promise<Checked>, page: PageCapture, local: AnalyzeResponse): Promise<Checked> => {
      let r = await ask();
      if (!('offline' in r)) return r;
      show(page, local, 'offline');
      await whenBack(await loadSettings(), () => no === runNo.current, async () => !('offline' in (r = await ask())));
      return r;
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
        show(hirifyPage, data, link);
        if (link !== 'offline') return;
        busy.current = false; // ↻ works meanwhile
        const made = data.cached ? undefined : data.clientId;
        const back = await whenUp(() => (made ? savedAnswer(made, hirifyPage) : checked(hirifyPage)), hirifyPage, data);
        if ('answer' in back && (!made || back.answer.clientId === made)) show(hirifyPage, back.answer, 'ok');
        return;
      }
      // A tab just opened by us has no address yet while a slow site is only asked for.
      if (tab?.id && !tab.url?.startsWith('http') && tab.pendingUrl?.startsWith('http')) {
        await waitTabComplete(tab.id);
        tab = await browser.tabs.get(tab.id);
      }
      if (!tab?.id || !tab.url?.startsWith('http')) throw withDetails(new Error(tr('Откройте страницу вакансии и нажмите на иконку ещё раз.', 'Open a job page and click the icon again.')), { expected: true });
      analyzedUrl.current = tab.url;
      onAnalysis(tab.url); // first: the form is asked for with this page's analysis, not the one before
      onTabUrl(tab.url);
      setMoved('');
      const step = (step: LoadingStep) => void (no === runNo.current && setState({ kind: 'loading', url: analyzedUrl.current, step }));
      step('page');
      // The original-posting tab is opened by us and may still be loading (and rendering scripts).
      if (tab.status !== 'complete') await waitTabComplete(tab.id);
      // A page may draw its vacancy after loading (Oracle HCM, 2026-12-09: "complete" at once, the text seconds later; the
      // original-posting tab, opened by us): read until the text has not grown for a second (each reading no longer than the
      // one before: a carousel or a "minutes ago" changes it without growing), up to 15 s, then once more with the markup.
      // Not LinkedIn (its own extraction), Gmail (the mail view), nor a selection (the user's choice).
      const id0 = tab.id;
      const read = async () => (await browser.scripting.executeScript({ target: { tabId: id0 }, func: capturePage }))[0]?.result;
      let seen = await read();
      for (let t = 0, same = 0; !ON_PHONE && seen && seen.source !== 'selection' && !isLinkedIn(seen.url) && !isGmail(seen.url) && t < 30; t++) {
        await new Promise((r) => setTimeout(r, 500));
        if (no !== runNo.current) return;
        const before = seen.description.length;
        seen = await read();
        same = seen && seen.description.length <= before ? same + 1 : 0;
        if (same >= 2 && !tooShort(seen!)) break;
      }
      // With the page markup (saved as page.html); the source search's background tabs need only the text.
      let [inj] = await browser.scripting.executeScript({ target: { tabId: tab.id }, func: capturePage, args: [true] });
      // A LinkedIn post that names one vacancy by its link: the tab goes there and the vacancy's own page is analysed,
      // the post never (the user's decision, 2026-12-08; a text selected in the post is analysed as before). A post
      // analysed earlier (or opened from its analysis) stays that analysis (its folder, status, marks); a link that ends on a LinkedIn page other than a
      // job brings the tab back and the post is analysed as before.
      const post = inj?.result;
      const jobLink = postJobLink(post?.postLinks);
      if (post && jobLink && (force || !((await recall(post)) || (await openedFrom(tab.id, post.url))?.sameText))) {
        const id = tab.id;
        step('follow');
        await browser.tabs.update(id, { url: jobLink });
        // Off LinkedIn, or on a LinkedIn job: any other page of it (the post still, lnkd.in, the page before an outside
        // link, a login) is not the vacancy.
        const arrived = async () => {
          const at = (await browser.tabs.get(id)).url ?? '';
          return at.startsWith('http') && (!isLinkedIn(at) || new URL(at).pathname.startsWith('/jobs/view/'));
        };
        for (let t = 0; t < 50 && !(await arrived()); t++) await new Promise((r) => setTimeout(r, 300));
        if (await arrived()) {
          await waitTabComplete(id);
          tab = await browser.tabs.get(id);
          analyzedUrl.current = tab.url!;
          onAnalysis(tab.url!);
          onTabUrl(tab.url!);
          setMoved('');
          await new Promise((r) => setTimeout(r, 2000)); // a moment for its scripts
          [inj] = await browser.scripting.executeScript({ target: { tabId: id }, func: capturePage, args: [true] });
        } else {
          void logProblem('post link not followed', new Error(`stayed on ${hostOf((await browser.tabs.get(id)).url ?? '')}`));
          await browser.tabs.update(id, { url: post.url });
        }
      }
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
      // Nor for a text selected in a post opened from one of its roles: it may be another role, another vacancy (withRole).
      const selected = page.source === 'selection';
      const sourceOf = force || (selected && from && withoutRole(from.url) !== from.url) ? undefined : from?.id;

      // 1. A repeat, found in the browser: shown at once, the companion adds its status when it answers.
      // On the original posting one made before its tab was opened is not enough: its text may be newer than the
      // aggregator's, and only a new analysis is linked to that one. Once made, it is a repeat as any other.
      // Found from an analysis of the employer's own text: that one is the repeat, looked up by its own address and text (Hirify
      // says they are one; this page's text may differ, and LinkedIn's feed is no address to find it by), and Claude is not asked
      // again. A text too short to tell vacancies apart gives way to this page's (matchAnalysed). Not so once this page itself was
      // analysed since the tab was opened («Проанализировать заново»: that one is shown), nor for a text the user selected on it.
      const same = from?.sameText && !force && !selected ? from : undefined;
      const anew = same && (await recall(page, same.at));
      const opener = anew ? undefined : same;
      const since = from?.sameText && !anew ? undefined : from?.at;
      const own = opener && (await rememberedVacancy(opener.id).catch(() => null))?.description;
      const asked = opener?.page ? { ...page, url: opener.page, description: own && own.length >= MIN_TEXT ? own : page.description } : page;
      // The analysis the tab was opened from is of this page, not a repeat from another source (never suggested as «Дубль»).
      const itself = (a: AnalyzeResponse): AnalyzeResponse => (from?.sameText && analysisIds(a).includes(from.id) ? { ...a, cachedBy: { sameUrl: true, similarity: 100 } } : a);
      if (!force) step('repeat');
      const found = force ? null : (anew ?? (await recall(asked, since)));
      if (found) {
        const known = itself(fromLocal(found));
        show(page, known, 'waiting');
        busy.current = false; // ↻ works while the companion checks
        const repeat = await whenUp(() => checked(asked, since), page, known);
        if ('answer' in repeat) return show(page, itself(repeat.answer), 'ok');
        // Another run owns the panel (the companion still off); else deleted from the log meanwhile: analysed again, as before.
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
          const found = await whenUp(() => savedAnswer(clientId!, page, since), page, local);
          // Never another analysis of this vacancy in place of the one just made.
          if ('answer' in found && found.answer.clientId === clientId) show(page, found.answer, 'ok');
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
      if (no === runNo.current) setState({ kind: 'error', message: messageOf(e), reload: e instanceof OldBackground });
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
      if (tabId === TAB_ID && info.url && analyzedUrl.current) setMoved(sameLink(analyzedUrl.current, info.url) ? '' : info.url);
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
          {TAB_ID && !ON_PHONE && state.kind === 'done' && (
            <button title={tr('Заполнить форму на этой вкладке ответами для этой вакансии. Для полей, на которые ответов ещё нет, подготовлю их (один запрос к модели). Заполняются только пустые обязательные поля, зарплата, адрес, дата начала работы, телефон с кодом страны, образование, пол, ориентация, раса, статус ветерана и cover letter, у остальных появится кнопка «✍ Вставить»; сама форма не отправляется.', 'Fill in the form on this tab with the answers for this vacancy. For the fields without an answer yet, they are prepared first (one request to the model). Only the empty required fields, the pay, the address, the start date, the phone with its country code, education, gender, orientation, race, veteran status and the cover letter are filled in, the others get a button “✍ Insert”; the form is never sent by itself.')} disabled={filling} onClick={() => void fillNow()}>
              {/* U+FE0E: the plain sign, as the other buttons'; the emoji is wider. */}
              {filling ? '…' : '✍\uFE0E'}
            </button>
          )}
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
      {/* Not on the form of the analysis shown (of the one the tab was opened for, of another of the vacancy: `formPrep` in engine.ts), a later step of it too. */}
      {moved && view === 'analysis' && state.kind === 'done' && !(prep && [state.data.clientId, state.data.sessionId, state.from?.id, ...(shownApp?.sessionIds ?? [])].some((id) => id && prepForUrl([prep], moved, id))) && (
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
      {filling && <div className="banner small info">✍ {tr('Читаю форму и готовлю ответы, это может занять до минуты…', 'Reading the form and preparing the answers, this may take up to a minute…')}</div>}
      {fillNote && (fillNote.error ? <ErrorBanner message={`✍ ${fillNote.text}`} reload={fillNote.reload} small /> : (
        <div className="banner small warn">
          ✍ {fillNote.text} {fillNote.ask && <button className="small" onClick={() => void fillNow(true)}>{tr('Да, заполнить', 'Yes, fill it in')}</button>}
        </div>
      ))}
      <PreparedLine
        letter={letter}
        prep={prep}
        filled={filled}
        resume={resume}
        attach={state.kind === 'done' && state.link === 'ok' ? (why) => <AttachCv text={why} sessionId={state.data.sessionId} app={shownApp} onChange={(a) => setLive(state.data.sessionId, a)} /> : undefined}
      />
      <FormsLine forms={forms} error={formsError} />
      {TAB_ID && !ON_PHONE && <ListAhead tabId={TAB_ID} own={analyzedUrl} />}
      {view === 'history' ? <History onApplied={onApplication} /> : view === 'mail' ? <Mail key={mailCheck} onChanged={onApplication} /> : (
        <>
          {revealed && <RevealedInfo o={revealed} linkShown={state.kind === 'done' && !!state.from?.byLink} />}
          {/* The tab is not on Hirify (its waiting page): its vacancy there, without a reveal. */}
          {revealed && state.kind === 'done' && hirifySlug(state.page.url) && <p><HirifySite url={state.page.url} /></p>}
          {state.kind === 'done' && TAB_ID && <PanelHold tabId={TAB_ID} state={state} app={shownApp} setLive={setLive} stateOf={stateOf} />}
          {/* Without a link there is no page to analyse: "open a job page" would only confuse. Hirify gave no link here
              (noOriginal): "Open the original" would only reveal the same again. */}
          {!(revealed && state.kind === 'idle') && <Analysis state={state} onForce={() => run(true)} live={live} setLive={setLive} stateOf={stateOf} noOriginal={!!revealed && !revealed.revealed?.links.length} decided={!!revealed} />}
        </>
      )}
    </div>
  );
}

/** The tab is held until the vacancy has its outcome (lib/decision.ts); the outcomes above the analysis. */
function PanelHold({ tabId, state, app, setLive, stateOf }: { tabId: number; state: Extract<State, { kind: 'done' }>; app: Application | null; setLive: (id: string, a: Application | null) => void; stateOf: StateOf }) {
  const d = state.data;
  const ids = analysisIds(d);
  const site = /^https?:/.test(state.page.url);
  // Not the address of one kept apart (a collision of ids): another vacancy's too, its outcome would mark that one. Another
  // page of it, shown as its repeat, is its own.
  const urls = [...ownLinks([state.page.url], d.apart), ...(app?.urls ?? [])];
  // The model's "not mine at all" (q1 no) needs no answer, also before the browser has its row.
  const hold = useHold({ ids, urls, reopen: decidePage(d.sessionId), tabId, site, active: !notMineAtAll(d.result), known: app?.status === 'applied', changed: app });
  return (
    <DecisionBar id={d.sessionId} ids={ids} urls={urls} names={{ company: d.result.vacancy.company, companies: namesGiven(app ?? {}) }} online={state.link === 'ok'} canSend={state.link === 'ok' || state.link === 'offline'} onApp={(a) => setLive(d.sessionId, a)} hold={hold} repeat={linkedByDuplicate(d, state.page.url)} likely={likelyAction(d, stateOf(d.sessionId, d.clientId), app, state.at)} />
  );
}
