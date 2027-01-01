import { useState } from 'react';
import { ON_PHONE } from '../../lib/platform.ts';
import { vacancyPage } from '../../lib/ApplicationInfo.tsx';
import {
  type Answer,
  type CvTemplate,
  LOW_CONFIDENCE,
  type QuestionId,
  answerWord,
  clampPct,
  justificationPoints,
  justificationText,
  lineNumber,
  opensByDefault,
  question,
  shortQuestion,
  templateLabel,
} from '../../../shared/analysis.ts';
import { tr } from '../../../shared/i18n.ts';
import { config, filterOf, say } from '../../../shared/config.ts';
import { Disputable } from '../../lib/Disputable.tsx';
import { type Application, downloadCv } from '../../lib/companion.ts';
import { fmtDate } from '../../lib/ApplicationInfo.tsx';
import { logProblem } from '../../lib/problems.ts';
import { acceptCv, prepareCv, prepareFormsNow, setMark } from '../../lib/engine-client.ts';
import { MarkButton } from '../../lib/MarkButton.tsx';
import { CvUpload } from '../../lib/CvUpload.tsx';
import { backAfterSent } from '../../lib/hirify-back.ts';
import { loadSettings } from '../../lib/settings.ts';
import { messageOf } from '../../../shared/problems.ts';

/**
 * The tooltip of a line whose "no" is orange (a filter's `orange`, the user's decisions, 2026-12-08): q2, the answer stays
 * strict, but the user often applies anyway when the role fits well (US-only, UK-only, another country's office); qs, the pay
 * below the minimum.
 */
const maybeOf = (id: QuestionId): string | undefined => {
  const o = filterOf(id)?.orange;
  return o && say(o);
};

/**
 * One question: the summary is "N. question **answer** — NN%", the justification sits in a collapsed
 * <details>, opened by default when unsure (and always for q10). Only the answer is bold.
 */
export function Line({ id, a, extra, aside, chosen, below, far }: {
  id: QuestionId;
  a: Answer;
  /** The pay far below the minimum: red, not orange. */
  far?: boolean;
  extra?: React.ReactNode;
  /** Right before the answer, always on its line. */
  aside?: React.ReactNode;
  /** The user took another answer (the resume's template): shown in place of the model's, which is in its tooltip. */
  chosen?: string;
  below?: React.ReactNode;
}) {
  const word = answerWord(id, a);
  const pct = clampPct(a.confidence);
  const points = justificationPoints(id, a);
  const maybeText = maybeOf(id);
  const maybe = a.answer === 'no' && !!maybeText && !far;
  const cls = id === config().templateQuestion.id ? 'neutral' : a.answer === 'yes' ? 'yes' : maybe ? 'maybe' : 'no';
  return (
    <li value={lineNumber(id)}>
      <details open={opensByDefault(id, a)}>
        <summary>
          <span className="q" title={question(id)}>
            {lineNumber(id)}. {shortQuestion(id)}
            {extra}
          </span>
          <span className="a">
            {aside}
            {chosen ? (
              <span title={tr(`Ваш выбор. Модель: ${word} ${pct}%`, `Your choice. The model: ${word} ${pct}%`)}><b className={cls}>{chosen}</b> <span className="muted">✓ {tr('выбрано', 'chosen')}</span></span>
            ) : <>{word && <b className={cls} title={maybe ? maybeText : far ? tr('Зарплата намного ниже минимума', 'The pay is far below the minimum') : undefined}>{word}</b>} <span className={pct < LOW_CONFIDENCE ? 'lowconf' : 'muted'}>{pct}%</span></>}
          </span>
        </summary>
        <Disputable field={id} className="why">
          {points ? <ul>{points.map((p) => <li key={p}>{p}</li>)}</ul> : justificationText(a)}
        </Disputable>
      </details>
      {below}
    </li>
  );
}

/**
 * The line of the master resume (q8) with the resume. Its link creates "<Company> (<Position>)", copies and tailors the master resume (tracked changes),
 * opens it in Word for review. Then "accept all" finalizes it: no tracked changes left, tracking off, saved.
 * The small red ⇄ before the answer does the same from the other template (`other`; none once the application is sent).
 */
export function CvLine({ a, below, sessionId, file, made: madeBefore, wordLink, other, again, chosen, onReady, likely }: {
  a: Answer;
  /** Applying is the likely next step (lib/likely.ts): the link pulses. */
  likely?: boolean;
  below: React.ReactNode;
  sessionId: string;
  file: string;
  /** The vacancy's copy of the resume is there already. */
  made?: boolean;
  /** The copy is in OneDrive: Word on the phone edits it there (docs/mobile.md). */
  wordLink?: string;
  other?: CvTemplate;
  /** Analysed after its application was sent: «Новый отклик» starts another one. */
  again?: boolean;
  /** The resume's template when the user took another than the model's. */
  chosen?: CvTemplate;
  onReady: (a: Application) => void;
}) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  // On the phone: Word on the phone edits the copy in OneDrive when it is there, else it is downloaded and sent back; the
  // changes are on the vacancy's page, in a tab of its own (this page may hold the vacancy: "Leave site?"; docs/mobile.md).
  const [madeNow, setMade] = useState(false);
  const made = madeBefore || madeNow;
  const download = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await downloadCv(await loadSettings(), sessionId, 'docx');
    } catch (err) {
      void logProblem('resume not downloaded: docx', err, { sessionId });
      setMsg(messageOf(err));
    }
  };
  const prepare = async (e: React.MouseEvent, template?: CvTemplate, anew?: boolean) => {
    // Both are in the line's <summary>: a click must not open it.
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    setMsg('…');
    try {
      const r = await prepareCv(await loadSettings(), sessionId, template, anew);
      // Only what the user must know: e.g. the job titles were left as they are (unusual position).
      setMsg(r.note ?? '');
      setMade(true);
      onReady(r.application);
    } catch (err) {
      void logProblem('resume not prepared', err, { sessionId });
      setMsg(messageOf(err));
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
        title={ON_PHONE
          ? tr('Создать папку вакансии и подготовить в ней резюме (на ноутбуке)', 'Create the vacancy folder and prepare the resume in it (on the laptop)')
          : tr('Создать папку вакансии, скопировать туда мастер-резюме и открыть в Word', 'Create the vacancy folder, copy the master resume there and open it in Word')}
        onClick={(e) => prepare(e)}
      >
        {file || tr('резюме', 'resume')} ✎
      </a>
      {msg && <span className="muted small"> {msg}</span>}
      {ON_PHONE && made && (
        <>
          {' '}
          {wordLink ? (
            <a href={wordLink} target="_blank" rel="noopener" onClick={(e) => e.stopPropagation()}>📝 {tr('Открыть в Word', 'Open in Word')}</a>
          ) : (
            <>
              <a href="#" onClick={download}>⬇ .docx</a>{' '}
              <CvUpload id={sessionId} onDone={onReady} />
            </>
          )}{' '}
          <a href={vacancyPage(sessionId)} target="_blank" rel="noopener" onClick={(e) => e.stopPropagation()}>{tr('Правки ↗', 'Changes ↗')}</a>
        </>
      )}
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
  const againButton = again && (
    <div className="accept-row">
      <button
        disabled={busy}
        title={tr(
          'Откликнуться ещё раз: новая папка со свежим резюме по этому анализу. Отправленный отклик останется как есть',
          'Apply once more: a new folder with a fresh resume from this analysis. The application sent stays as it is',
        )}
        onClick={(e) => prepare(e, undefined, true)}
      >
        ＋ {tr('Новый отклик', 'New application')}
      </button>
    </div>
  );
  return <Line id={config().templateQuestion.id} a={a} extra={link} aside={switchButton} chosen={chosen && templateLabel(chosen)} below={<>{againButton}{below}</>} />;
}

/** Accept All Changes and Stop Tracking + save; pale green with a check once accepted (done, no call to act) (readyAt is set only then). */
export function AcceptButton({ sessionId, app, onChange }: { sessionId: string; app: Application; onChange: (a: Application) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const done = !!app.readyAt;
  return (
    <>
      <button
        className={done ? 'accepted' : 'primary'}
        disabled={busy}
        title={tr('Как Review → Accept → Accept All Changes and Stop Tracking, сохранить файл, рядом PDF (прежний перезаписывается) и открыть папку с ним', 'Like Review → Accept → Accept All Changes and Stop Tracking, then save the file, write a PDF next to it (over the older one) and open its folder')}
        onClick={async () => {
          setBusy(true);
          setErr('');
          try {
            const r = await acceptCv(await loadSettings(), sessionId);
            onChange(r.application);
            // Mostly prepared since the resume was opened (`prepareCv`); here for one opened on the phone or before (`accepted` in PrepDeps, docs/forms.md).
            void prepareFormsNow();
            const errs: string[] = [];
            if (!r.pdf) {
              void logProblem('pdf not saved', new Error("see the companion's journal"), { sessionId });
              errs.push(tr('PDF не обновлён (причина в журнале компаньона; если он открыт, закройте и нажмите ещё раз)', "The PDF was not updated (the reason is in the companion's journal; if it is open, close it and press again)"));
            }
            if (!r.shown) {
              void logProblem('folder not opened', new Error("see the companion's journal"), { sessionId });
              errs.push(`${tr('Папку открыть не удалось', 'Could not open the folder')}: ${r.file}`);
            }
            setErr(errs.join('. '));
          } catch (e) {
            void logProblem('changes not accepted', e, { sessionId });
            setErr(messageOf(e));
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

export function CopyButton({ text, label, doneLabel, title, className }: { text: string; label: string; doneLabel?: string; title?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className={className}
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

/** Narrow 📋 between the two: the accepted resume's path (its PDF) to the clipboard again (accept put it there once). */
export const CopyCvPathButton = ({ app }: { app: Application }) => (
  <CopyButton className="narrow" text={cvPath(app)} label="📋" doneLabel="✓" title={tr('Скопировать путь к итоговому резюме', 'Copy the path to the final resume')} />
);

/** The resume to attach: its PDF once the changes are accepted (made then), else (not accepted, or no PDF written) the copy in Word. */
const cvPath = (app: Application) => `${app.folder}\\${app.readyAt && !app.noPdf ? app.cvFile.replace(/\.docx$/i, '.pdf') : app.cvFile}`;

/**
 * A file field of the prepared form (FormsLine.tsx): without a copy of the resume a click makes it as the link of the
 * template line does (the folder, the copy open in Word); with one it copies its path, to paste into the page's file
 * dialog, and "Accept all changes" and "Application sent" are under it, in one row.
 */
export function AttachCv({ text, sessionId, app, onChange }: { text: string; sessionId: string; app: Application | null; onChange: (a: Application | null) => void }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const copy = (path: string) =>
    navigator.clipboard.writeText(path).then(
      () => setMsg(`✓ ${tr('Скопировано', 'Copied')}`),
      // Word may have taken the focus while the copy was made: the next click copies.
      () => setMsg(''),
    );
  const path = app?.cvFile ? cvPath(app) : '';
  return (
    <>
      <a
        href="#"
        title={path ? `${tr('Скопировать путь к резюме', 'Copy the resume’s path')}: ${path}` : tr('Создать папку вакансии, скопировать туда мастер-резюме и открыть в Word', 'Create the vacancy folder, copy the master resume there and open it in Word')}
        onClick={async (e) => {
          e.preventDefault();
          if (busy) return;
          if (path) return void copy(path);
          setBusy(true);
          setMsg('…');
          try {
            const r = await prepareCv(await loadSettings(), sessionId);
            onChange(r.application);
            setMsg(r.note ?? '');
            await copy(cvPath(r.application));
          } catch (err) {
            void logProblem('resume not prepared', err, { sessionId });
            setMsg(messageOf(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        {text} {path ? '📋' : '✎'}
      </a>
      {msg && <span className="muted small"> {msg}</span>}
      {app && path && (
        <div className="accept-row">
          <AcceptButton sessionId={sessionId} app={app} onChange={onChange} />
          <AppliedButton sessionId={sessionId} app={app} onChange={onChange} />
        </div>
      )}
    </>
  );
}

/** "Sent" mark: the user confirms the application went out (letters may have set it before: shared/marks.ts sentByProof). */
export function AppliedButton({ sessionId, app, queued, stay, onChange }: {
  sessionId: string;
  app: Application | null;
  /** The companion must get something else first (see setMark). */
  queued?: boolean;
  /** Another vacancy than the tab's (History): the tab opened from the Hirify window stays (lib/hirify-back.ts). */
  stay?: boolean;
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
      toggle={async () => {
        const a = await setMark(sessionId, 'applied', !applied, queued);
        onChange(a);
        if (!applied && !stay) void backAfterSent();
      }}
    />
  );
}
