import { TelegramSend } from '../../lib/TelegramSend.tsx';
import { useVacancyStates } from '../../lib/vacancy-state.tsx';
import { likelyAction } from '../../lib/likely.ts';
import { useEffect, useState } from 'react';
import {
  type QuestionId,
  type Score,
  type ScorePoint,
  clampPct,
  cvTemplate,
  farLowPay,
  FILTERS,
  failedFilters,
  failedText,
  justificationText,
  renderReport,
  appTemplate,
  lineMark,
  visibleQuestions,
} from '../../../shared/analysis.ts';
import { tr } from '../../../shared/i18n.ts';
import { type AnalyzeResponse, type Application } from '../../lib/companion.ts';
import { ErrorBanner } from '../../lib/CopyForClaude.tsx';
import { ChatButton, ContinueButton } from '../../lib/ContinueButtons.tsx';
import { Progress } from '../../lib/Progress.tsx';
import { type PageCapture } from '../../lib/extract.ts';
import { type OpenedFrom } from '../../lib/source.ts';
import { HirifyOriginal } from '../../lib/HirifyOriginal.tsx';
import { AppliedButton, AcceptButton, CopyButton, CopyCvPathButton, CvLine, Line } from './Lines.tsx';
import { OfflineStatus, PreviousBanner, RepeatInfo, SentToCompany } from './Banners.tsx';
import { SourceBar } from './SourceBar.tsx';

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
  /** at: when it was shown (an application sent after it was sent from here: lib/likely.ts). */
  | { kind: 'done'; data: AnalyzeResponse; page: PageCapture; link: Link; from?: OpenedFrom; at: string };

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
export function Analysis({ state, onForce, live, setLive, stateOf, noOriginal, archived }: {
  state: State;
  onForce: () => void;
  /** In Hirify's archive (the Hirify window): "Снята" is the likely step, not applying (lib/likely.ts). */
  archived?: boolean;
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
  // The CV actions sit under line 9 (q8) once the vacancy has its copy of the resume.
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
  // The master's folder says the template (masterCV\PM, masterCV\Director); a copy's name only in the old flat layout.
  const otherTemplate = appTemplate(app, cvTemplate(r)) === 'pmo' ? 'standard' : 'pmo';
  const line = (id: QuestionId) =>
    !shown.has(id) ? null : id === 'q8' && linked ? (
      <CvLine
        key={id}
        a={r.answers.q8}
        below={actions}
        sessionId={d.sessionId}
        file={cvFile}
        likely={!app?.cvFile && likelyAction(d, v, app, state.at, archived) === 'apply'}
        other={app?.status === 'applied' ? undefined : otherTemplate}
        onReady={setApp}
      />
    ) : (
      <Line
        key={id}
        id={id}
        a={r.answers[id]!}
        far={id === 'qs' && farLowPay(r)}
        extra={lineMark(r, id) && <b className="maybe" title={justificationText(r.portuguese!)}> · {lineMark(r, id)}</b>}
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
    <div className="result">
      {/* Only for a vacancy already in work when analysed; its status line follows the buttons below. */}
      {linked ? (
        <PreviousBanner d={d} app={d.previous?.application ? app : null} v={v} />
      ) : (
        // No status from the browser's memory: it may be old. It and the actions come with the companion.
        <div className={`banner small ${state.link === 'waiting' ? 'info' : 'warn'}`}>
          {state.link === 'waiting' && <span className="spinner-inline" />}{' '}
          {tr('Анализ готов.', 'The analysis is ready.')}{' '}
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
          <div className="sub">{justificationText(r.answers.q1)}</div>
        </details>
      ) : failed.length && !r.score ? (
        // With a score the ring says it (a red dot): no line of its own.
        <div className="banner warn">{failedText(failed)}</div>
      ) : null}

      <section>
        <div className="vacancy">
          <div className="vacancy-text">
            <div className="title">{r.vacancy.title}</div>
            <div className="muted oneline" title={[r.vacancy.company, r.vacancy.location].filter(Boolean).join(' · ')}>
              {[r.vacancy.company, r.vacancy.location].filter(Boolean).join(' · ')}
            </div>
          </div>
          {/* Collected to train a filter later (the user's decision, 2026-12-08); older analyses have none. */}
          {r.score && <ScoreRing key={d.clientId ?? d.sessionId} score={r.score} failed={d.template === 'not_mine' ? [] : failed} />}
        </div>
      </section>

      <section>
        {group(tr('Фильтры', 'Filters'), FILTERS)}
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
          {/* Analysed again (after a rule changed, or a repeat that is not this vacancy): the only place, the banner of a repeat is gone.
              Before the companion has answered only a repeat (the browser can analyse it again itself; CLAUDE.md). */}
          {(linked || (d.cached && state.link === 'offline')) && (
            <>
              <a href="#" title={tr('Проанализировать заново: новый платный вызов', 'Analyse again: a new paid call')} onClick={(e) => (e.preventDefault(), onForce())}>↻ {tr('Проанализировать заново', 'Analyse again')}</a> ·{' '}
            </>
          )}
          {d.model}
          {d.sessionPath && ` · ${tr('лог', 'log')}: ${d.sessionPath}`}
        </p>
      </footer>
    </div>
  );
}

/** How long the score's justification stays open when the analysis is shown (the user's decision, 2026-12-10). */
const SCORE_OPEN_MS = 40_000;

/**
 * The overall score as a ring beside the title; a red dot on it: the filters that failed (their banner is gone). Its
 * points are open for SCORE_OPEN_MS when the analysis is shown, then on hover: one a line, coloured by how good or bad it is
 * for the candidate, a blocker in dark burgundy (an older session's sentences uncoloured).
 */
function ScoreRing({ score, failed }: { score: Score; failed: QuestionId[] }) {
  const value = clampPct(score.value);
  const r = 18;
  const length = 2 * Math.PI * r;
  const tone = value >= 60 ? 'yes' : value >= 40 ? 'maybe' : 'no';
  const [shown, setShown] = useState(true);
  const [hover, setHover] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShown(false), SCORE_OPEN_MS);
    return () => clearTimeout(t);
  }, []);
  const points: (Pick<ScorePoint, 'text'> & Partial<ScorePoint>)[] =
    score.points ?? (score.justification ?? '').split(/(?<=[.!?])\s+(?=\p{Lu})/u).filter(Boolean).map((text) => ({ text }));
  return (
    <div className={`score-ring ${tone}`} onMouseEnter={() => setHover(true)} onMouseLeave={() => (setHover(false), setShown(false))}>
      {failed.length > 0 && <i className="failed-dot" />}
      <svg viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">
        <circle cx="22" cy="22" r={r} className="track" />
        <circle cx="22" cy="22" r={r} className="bar" strokeDasharray={`${(length * value) / 100} ${length}`} transform="rotate(-90 22 22)" />
      </svg>
      <span>{value}</span>
      {(shown || hover) && points.length > 0 && (
        <div className="score-why" role="tooltip">
          {points.map((x, i) => <p key={i} className={x.tone}>{x.text}</p>)}
        </div>
      )}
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
