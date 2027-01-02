import { TelegramSend } from '../../lib/TelegramSend.tsx';
import { VacancyId } from '../../lib/VacancyId.tsx';
import { useVacancyStates } from '../../lib/vacancy-state.tsx';
import { canLinkToSent, likelyAction } from '../../lib/likely.ts';
import { Fragment, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  type AnalysisResult,
  type Answer,
  type QuestionId,
  type Score,
  type ScorePoint,
  DIRECT_MESSAGE_MAX,
  answerOf,
  clampPct,
  cvTemplate,
  farLowPay,
  filterIds,
  failedFilters,
  failedText,
  justificationText,
  renderReport,
  appTemplate,
  lineMark,
  strengthIds,
  visibleQuestions,
  warningOf,
  scoreTone,
} from '../../../shared/analysis.ts';
import { config, notMineId } from '../../../shared/config.ts';
import { analysedAfterSent } from '../../../shared/marks.ts';
import { tr } from '../../../shared/i18n.ts';
import { isLinkedIn } from '../../../shared/urls.ts';
import { type AnalyzeResponse, type Application } from '../../lib/companion.ts';
import { useLate } from '../../lib/companion-back.ts';
import { ErrorBanner } from '../../lib/CopyForClaude.tsx';
import { ChatButton, ContinueButton } from '../../lib/ContinueButtons.tsx';
import { Progress } from '../../lib/Progress.tsx';
import { type PageCapture } from '../../lib/extract.ts';
import { type OpenedFrom } from '../../lib/source.ts';
import { HirifyOriginal } from '../../lib/HirifyOriginal.tsx';
import { CopyPath } from '../../lib/ApplicationInfo.tsx';
import { AppliedButton, AcceptButton, CopyButton, CopyCvPathButton, CvLine, Line } from './Lines.tsx';
import { LinkToSent, OfflineStatus, PreviousBanner, RepeatInfo, SentToCompany } from './Banners.tsx';
import { SourceBar } from './SourceBar.tsx';
import { TAB_ID } from './tab.ts';
import { onScoreDisputed, scoreOnPage } from '../../lib/score-on-page.ts';
import { Disputable, FeedbackAbout } from '../../lib/Disputable.tsx';
import { CoverLetter } from '../../lib/CoverLetter.tsx';
import { MyScore, ScoreDial } from '../../lib/MyScore.tsx';
import { ON_PHONE } from '../../lib/platform.ts';

/** What an analysis is doing. companion: it asks Claude (with a key only when the API refused the browser). */
export type LoadingStep = 'page' | 'follow' | 'repeat' | 'claude' | 'companion' | 'reveal' | 'check';

const stepText = (step: LoadingStep): string =>
  ({
    page: tr('Читаю страницу…', 'Reading the page…'),
    follow: tr('Перехожу по ссылке поста на вакансию…', 'Following the post\'s link to the vacancy…'),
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
  /**
   * at: when it was shown (an application sent after it was sent from here: lib/likely.ts). tabUrl: the tab's address when
   * it was read, which a LinkedIn feed post's permalink (`page.url`) is not (the score's card on the page goes by it).
   */
  | { kind: 'done'; data: AnalyzeResponse; page: PageCapture; link: Link; from?: OpenedFrom; at: string; tabUrl?: string };

/**
 * What the companion said about the answer shown. ok: it has the analysis, so the status and the actions are
 * real. Otherwise the answer came from the browser alone: no status, no actions. unsaved: the browser could
 * not store it, the companion will never get it.
 */
export type Link = 'ok' | 'waiting' | 'offline' | 'unsaved';

/** The application of the analysis shown: as changed in this panel or window (`live`), else as the answer gave it. */
export const appOf = (state: State, live: Record<string, Application | null>): Application | null =>
  state.kind !== 'done' ? null : state.data.sessionId in live ? live[state.data.sessionId]! : (state.data.previous?.application ?? null);

export type StateOf = ReturnType<typeof useVacancyStates>;

/** The analysis as the panel shows it; also in the Hirify queue's window. */
export function Analysis({ state, onForce, live, setLive, stateOf, noOriginal, archived, scoreSlot, decided }: {
  state: State;
  onForce: () => void;
  /**
   * The tab was opened by "↗ Откликнуться" (a Hirify original's tab): the user has decided, so the score's card is not
   * opened by itself, only on hover or a click (the user's decision, 2026-12-15).
   */
  decided?: boolean;
  /** In Hirify's archive (the Hirify window): "Снята" is the likely step, not applying (lib/likely.ts). */
  archived?: boolean;
  /** "Open the original" is shown elsewhere (the Hirify queue's row of actions). */
  noOriginal?: boolean;
  /** Where the score's card goes instead of under the ring: the Hirify window, over the vacancy's top right corner. */
  scoreSlot?: HTMLElement | null;
  /** Application status changed in this panel, by session id: kept in App so it survives History (☰). */
  live: Record<string, Application | null>;
  setLive: (id: string, a: Application | null) => void;
  /** The browser's rows of the vacancies (useVacancyStates), read once by the page. */
  stateOf: StateOf;
}) {
  // Off for a while, not only starting: until then the panel says it is contacting it.
  const off = useLate(state.kind === 'done' && state.link === 'offline');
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
  const contacting = state.link === 'waiting' || (state.link === 'offline' && !off);
  const v = stateOf(d.sessionId, d.clientId);
  const r = d.result;
  const failed = failedFilters(r);
  const where = [r.vacancy.company, r.vacancy.location].filter(Boolean).join(' · ');
  // The master's folder says the template (masterCV\PM, masterCV\Director); a copy's name only in the old flat layout.
  const current = appTemplate(app, cvTemplate(r));
  // The CV actions sit under line 9 (q8) once the vacancy has its copy of the resume.
  const hasCv = linked && !!app?.cvFile;
  const actions = hasCv ? (
    <>
    <div className="accept-row">
      <AcceptButton sessionId={d.sessionId} app={app!} onChange={setApp} />
      {app!.readyAt && !ON_PHONE && <CopyCvPathButton app={app!} />}
      <AppliedButton sessionId={d.sessionId} app={app} onChange={setApp} />
      {/* The companion knows every contact (also those Hirify gave); it shows nothing when there is none. */}
      {app!.readyAt && <TelegramSend key={d.sessionId} sessionId={d.sessionId} onChange={setApp} />}
    </div>
    <CoverLetter key={`cover ${d.sessionId} ${current}`} sessionId={d.sessionId} app={app!} value={r.score && clampPct(r.score.value)} />
    </>
  ) : null;
  // The copy may have been made from another template since the answer came.
  const cvFile = app?.cvFile || d.cvFile;
  // Of more than two, ⇄ offers the next one (the first after the last).
  const ids = config().templates.map((t) => t.id);
  const otherTemplate = ids.length > 1 ? ids[(ids.indexOf(current) + 1) % ids.length] : undefined;
  const notMine = notMineId(config());
  const notMineAnswer = notMine ? answerOf(r, notMine) : undefined;
  const templateLine = linked
    ? (a: Answer) => (
        <CvLine
          a={a}
          below={actions}
          sessionId={d.sessionId}
          file={cvFile}
          made={hasCv}
          wordLink={app?.cvWordLink}
          likely={!app?.cvFile && likelyAction(d, v, app, state.at, archived) === 'apply'}
          other={app?.status === 'applied' ? undefined : otherTemplate}
          again={!!app && analysedAfterSent(app).includes(d.sessionId)}
          chosen={app?.chosenTemplate === cvTemplate(r) ? undefined : app?.chosenTemplate}
          onReady={setApp}
        />
      )
    : undefined;

  return (
    // What a disagreement with the model is about (lib/Disputable.tsx).
    <FeedbackAbout.Provider value={{ id: d.clientId ?? d.sessionId, title: r.vacancy.title, company: r.vacancy.company || undefined }}>
    <div className="result">
      {/* What it is and how good, first: the banners after it (the user's request, 2026-12-17). */}
      <section>
        <div className="vacancy">
          <div className="vacancy-text">
            <div className="title">{r.vacancy.title}</div>
            <div className="muted oneline" title={where}>
              {where}
            </div>
          </div>
          {/* Collected to train a filter later (the user's decision, 2026-12-08); older analyses have none. */}
          {r.score && (
            <ScoreRing
              key={d.clientId ?? d.sessionId}
              url={state.tabUrl || state.page.url}
              score={r.score}
              failed={d.template === 'not_mine' ? [] : failed}
              slot={scoreSlot}
              decided={decided}
            />
          )}
        </div>
      </section>
      {/* Only for a vacancy already in work when analysed; its status line follows the buttons below. */}
      {linked ? (
        <PreviousBanner d={d} app={d.previous?.application ? app : null} v={v}
          // In the side panel only: the Hirify window has its own "Дубль". By the application as it is now: it may be sent from this panel.
          link={TAB_ID && canLinkToSent(d, app, state.page.url)
            ? <LinkToSent key={`${d.sessionId} ${state.page.url}`} id={d.sessionId} url={state.page.url} likely={likelyAction(d, v, app, state.at, archived) === 'duplicate'} onApp={setApp} />
            : null} />
      ) : (
        // No status from the browser's memory: it may be old. It and the actions come with the companion.
        <div className={`banner small ${contacting ? 'info' : 'warn'}`}>
          {contacting && <span className="spinner-inline" />}{' '}
          {tr('Анализ готов.', 'The analysis is ready.')}{' '}
          {contacting
            ? tr('Связываюсь с companion…', 'Contacting the companion…')
            : state.link === 'unsaved'
              ? tr(
                  'Сохранить его в браузере не удалось: он есть только в этой панели, в companion он не попадёт. Скопируйте отчёт.',
                  'The browser could not save it: it is only in this panel and will not reach the companion. Copy the report.',
                )
              : tr(
                  'Companion недоступен, резюме пока нет. Анализ и отметки сохранены в браузере; когда companion заработает, панель обновится сама.',
                  'The companion is unavailable: no resume for now. The analysis and the marks are saved in the browser; when the companion runs again, the panel updates by itself.',
                )}
          {state.link === 'offline' && <OfflineStatus d={d} />}
          {/* A repeat from another address says so before the companion too: what it repeats and how sure (docs/vacancies.md). */}
          <RepeatInfo d={d} />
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
          {notMine && notMineAnswer && <Disputable field={notMine} className="sub">{justificationText(notMineAnswer)}</Disputable>}
        </details>
      ) : failed.length && !r.score ? (
        // With a score the ring says it (a red dot): no line of its own.
        <div className="banner warn">{failedText(failed)}</div>
      ) : null}

      <section>
        <Answers r={r} templateLine={templateLine} />
      </section>

      {/* A LinkedIn post without a contact or a link: its author is written to by hand (the user's request, 2026-12-29). */}
      {!!r.direct_message && isLinkedIn(state.page.url) && d.template !== 'not_mine' && (
        <section>
          <div className="row">
            <h3>{tr('Сообщение автору поста', 'Message to the post\'s author')}</h3>
            <CopyButton text={r.direct_message} label={tr('Копировать', 'Copy')} />
          </div>
          <pre className="copytext">{r.direct_message}</pre>
          <p className="muted small">
            <b className={r.direct_message.length > DIRECT_MESSAGE_MAX ? 'no' : undefined}>{r.direct_message.length}</b> {tr(`из ${DIRECT_MESSAGE_MAX} символов`, `of ${DIRECT_MESSAGE_MAX} characters`)}
          </p>
        </section>
      )}

      <section>
        <div className="row">
          <h3>{tr('Что они ищут', 'What they look for')}</h3>
          <CopyButton text={r.looking_for} label={tr('Копировать', 'Copy')} />
        </div>
        <Disputable field="looking_for">
          <pre className="copytext">{r.looking_for}</pre>
        </Disputable>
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
        <VacancyId key={state.page.url} url={state.page.url} text={state.page.description} />
        <p className="muted small">
          {/* Analysed again (after a rule changed, or a repeat that is not this vacancy): the only place, the banner of a repeat is gone.
              Before the companion has answered only a repeat (the browser can analyse it again itself; CLAUDE.md). */}
          {(linked || (d.cached && state.link === 'offline')) && (
            <>
              <a href="#" title={tr('Проанализировать заново: новый платный вызов', 'Analyse again: a new paid call')} onClick={(e) => (e.preventDefault(), onForce())}>↻ {tr('Проанализировать заново', 'Analyse again')}</a> ·{' '}
            </>
          )}
          {d.model}
          {/* The path is long: copied on a click, shown on hover. */}
          {d.sessionPath && <> · 📁 <CopyPath path={d.sessionPath} label={tr('лог', 'log')} /></>}
        </p>
      </footer>
    </div>
    </FeedbackAbout.Provider>
  );
}

/**
 * The answers in their groups, as the side panel shows them (also the vacancy's page): a line each, its justification
 * under it. `templateLine`: the master resume's line with its actions (the side panel with the companion).
 */
export function Answers({ r, templateLine }: { r: AnalysisResult; templateLine?: (a: Answer) => ReactNode }) {
  const cfg = config();
  const templateId = cfg.templateQuestion.id;
  const shown = new Set(visibleQuestions(r));
  const line = (id: QuestionId) =>
    !shown.has(id) ? null : id === templateId && templateLine ? (
      <Fragment key={id}>{templateLine(answerOf(r, id)!)}</Fragment>
    ) : (
      <Line
        key={id}
        id={id}
        a={answerOf(r, id)!}
        far={farLowPay(r, id)}
        extra={lineMark(r, id) && <b className="maybe" title={justificationText(warningOf(r, id)!)}> · {lineMark(r, id)}</b>}
      />
    );
  const group = (title: string, ids: QuestionId[]) =>
    ids.some((id) => shown.has(id)) ? (
      <>
        <h3>{title}</h3>
        <ol className="answers">{ids.map(line)}</ol>
      </>
    ) : null;
  return (
    <>
      {group(tr('Фильтры', 'Filters'), filterIds())}
      {group(tr('Сильные стороны', 'Strengths'), strengthIds())}
      {group(tr('Итог', 'Summary'), [templateId, cfg.redFlags.id, cfg.uniqueFit.id])}
    </>
  );
}

/** The score's points: an older session's sentences have no tone. */
const pointsOf = (score: Score): ShownPoint[] =>
  score.points ?? (score.justification ?? '').split(/(?<=[.!?])\s+(?=\p{Lu})/u).filter(Boolean).map((text) => ({ text }));

/** The ring alone: the score's value, a red dot for the filters that failed. */
function Ring({ value, failed }: { value: number; failed: boolean }) {
  const r = 18;
  const length = 2 * Math.PI * r;
  return (
    <>
      {failed && <i className="failed-dot" />}
      <svg viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">
        <circle cx="22" cy="22" r={r} className="track" />
        <circle cx="22" cy="22" r={r} className="bar" strokeDasharray={`${(length * value) / 100} ${length}`} transform="rotate(-90 22 22)" />
      </svg>
    </>
  );
}

/**
 * The score on the vacancy's page (the user's request, 2026-12-17): the ring and its breakdown always open, in the page,
 * not a card that pops up; disputable as there.
 */
export function ScoreSummary({ score, failed }: { score: Score; failed: boolean }) {
  const value = clampPct(score.value);
  const points = pointsOf(score);
  const ring = (
    <div className={`score-ring bare ${scoreTone(value)}`}>
      <Ring value={value} failed={failed} />
      <span>{value}</span>
    </div>
  );
  return (
    <section className="score-summary">
      <div className="score-head">
        {CAN_RATE ? <ScoreDial value={value}>{ring}</ScoreDial> : ring}
        <b>{tr('Скоринг', 'Score')}</b>
        {failed && <span className="no small">{tr('фильтры не пройдены', 'filters failed')}</span>}
      </div>
      {CAN_RATE && <MyScore value={value} />}
      {(points.length > 0 || !!score.calculation?.length) && (
        <div className="score-why inline">
          <ScoreBody score={score} points={points} />
        </div>
      )}
    </section>
  );
}

/** The user's own score is given on the laptop only: the phone's feedback does not reach the review on the dashboard. */
const CAN_RATE = !ON_PHONE;
/** How long the score's card stays open when the analysis is shown (the user's decision, 2026-12-10). */
const SCORE_OPEN_MS = 40_000;
/** How long the card stays after the mouse left the ring and the card. */
const LEAVE_MS = 1_000;
/** A point of the score as shown: an older session's sentences have no tone. */
type ShownPoint = Pick<ScorePoint, 'text'> & Partial<ScorePoint>;
/**
 * The overall score as a ring beside the title; a red dot on it: the filters that failed (their banner is gone). Its card
 * is open for SCORE_OPEN_MS when the analysis is shown (unless `decided`), then on hover; it closes LEAVE_MS after the mouse left both the ring
 * and the card (the mouse needs that to get to the card, far from the ring in the Hirify window). A click on the ring, or
 * a press in the card (selecting its text too), keeps it open until ✕. The user's own score is given on the
 * rim around the ring (ScoreDial) or, with a reason, in the card (MyScore).
 */
function ScoreRing({ url, score, failed, slot, decided }: { url: string; score: Score; failed: QuestionId[]; slot?: HTMLElement | null; decided?: boolean }) {
  const { id } = useContext(FeedbackAbout)!;
  const value = clampPct(score.value);
  const tone = scoreTone(value);
  // In the side panel the card opened by itself goes onto the job page, beside the panel (lib/score-on-page.ts): here it
  // would cover the banners under the title. The Hirify window has its own place for it (`slot`).
  const onPage = !slot && !!TAB_ID && !decided && !ON_PHONE;
  // The phone has no job page beside the panel: the card, which would cover the answers, opens only when asked.
  const [shown, setShown] = useState(!decided && !onPage && !ON_PHONE);
  const [hover, setHover] = useState(false);
  /** Kept open; with the text disputed in the card on the page: the form is opened on it. */
  const [pinned, setPinned] = useState<boolean | { text: string }>(false);
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const t = setTimeout(() => setShown(false), SCORE_OPEN_MS);
    return () => (clearTimeout(t), clearTimeout(leaving.current));
  }, []);
  const onHover = (on: boolean) => {
    clearTimeout(leaving.current);
    if (on) setHover(true);
    else leaving.current = setTimeout(() => (setHover(false), setShown(false)), LEAVE_MS);
  };
  const points = pointsOf(score);
  const has = points.length > 0 || !!score.calculation?.length;
  useEffect(() => {
    if (!onPage || !has) return;
    const card = {
      points, calculation: score.calculation ?? [], url, ms: SCORE_OPEN_MS, close: tr('Закрыть', 'Close'),
      id, hint: disputeHint(), noPanel: tr('Откройте в панели JobPanic анализ этой вакансии, затем снова выделите текст и нажмите правую кнопку мыши.', 'Open this vacancy\'s analysis in the JobPanic panel, then select the text and right-click it again.'),
    };
    // A page that takes no script, or the tab is at another one now: in the panel, as before.
    void scoreOnPage(TAB_ID!, card).then((ok) => !ok && setShown(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the analysis is shown (the ring is keyed by it)
  }, []);
  useEffect(() => (onPage ? onScoreDisputed(TAB_ID!, id, (text) => setPinned({ text })) : undefined), [onPage, id]);
  // An older analysis without a breakdown: only a click opens it, for the user's own score.
  const opens = has || CAN_RATE;
  const card = (pinned || ((shown || hover) && has)) && (
    <ScoreCard
      quoted={typeof pinned === 'object' ? pinned : undefined}
      score={score}
      points={points}
      onHover={onHover}
      onPin={() => setPinned(true)}
      onClose={() => (setPinned(false), setShown(false), setHover(false))}
    />
  );
  const ring = (
    <div
      className={`score-ring ${tone}${opens ? '' : ' bare'}`}
      onClick={() => opens && setPinned(!pinned)}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
    >
      <Ring value={value} failed={failed.length > 0} />
      {/* On the number, which covers the ring, not on the ring: the card under it in the side panel would show it too. */}
      <span title={opens && !pinned ? tr('Скоринг модели. Нажмите, чтобы закрепить расшифровку', 'The model\'s score. Click to keep the breakdown open') : undefined}>{value}</span>
      {card && (slot ? createPortal(card, slot) : card)}
    </div>
  );
  return CAN_RATE ? <ScoreDial value={value}>{ring}</ScoreDial> : ring;
}

/**
 * The score's card: the points, one a line, coloured by how good or bad each is for the candidate (a blocker in dark
 * burgundy, an older session's sentences uncoloured), a line, then how the value was reached; both may be disputed.
 */
function ScoreCard({ quoted, score, points, onHover, onPin, onClose }: {
  quoted?: { text: string };
  score: Score;
  points: ShownPoint[];
  onHover: (on: boolean) => void;
  onPin: () => void;
  onClose: () => void;
}) {
  return (
    <div
      className="score-why"
      role="dialog"
      // Inside the ring: its clicks would pin and unpin it.
      onClick={(e) => e.stopPropagation()}
      // Any press in it (a selection begins with one): kept open until ✕, whatever the mouse does next.
      onMouseDown={onPin}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
    >
      <button className="linklike close" title={tr('Закрыть', 'Close')} onClick={onClose}>✕</button>
      {CAN_RATE && <MyScore value={clampPct(score.value)} />}
      {(points.length > 0 || !!score.calculation?.length) && <ScoreBody score={score} points={points} quoted={quoted} />}
    </div>
  );
}

const disputeHint = () => tr('Не согласны? Выделите текст и нажмите правую кнопку мыши.', 'Disagree? Select the text and right-click it.');

/** The points coloured by their tone, a line, how the value was reached; both may be disputed. */
const ScoreBody = ({ score, points, quoted }: { score: Score; points: ShownPoint[]; quoted?: { text: string } }) => (
  <Disputable field="score" value={clampPct(score.value)} hint={disputeHint()} quoted={quoted}>
    {points.map((x, i) => <p key={i} className={x.tone}>{x.text}</p>)}
    {!!score.calculation?.length && (
      <>
        <hr />
        <ol className="calculation">{score.calculation.map((x, i) => <li key={i}>{x}</li>)}</ol>
      </>
    )}
  </Disputable>
);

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
