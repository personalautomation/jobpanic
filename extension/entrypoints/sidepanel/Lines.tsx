import { Disputable } from '../../lib/Disputable.tsx';
import { useState } from 'react';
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
import { type Application } from '../../lib/companion.ts';
import { fmtDate } from '../../lib/ApplicationInfo.tsx';
import { logProblem } from '../../lib/problems.ts';
import { acceptCv, prepareCv, setMark } from '../../lib/engine-client.ts';
import { MarkButton } from '../../lib/MarkButton.tsx';
import { backAfterSent } from '../../lib/hirify-back.ts';
import { loadSettings } from '../../lib/settings.ts';
import { messageOf } from '../../../shared/problems.ts';

/**
 * The lines whose "no" is orange, with its tooltip (the user's decisions, 2026-12-08): q2, the answer stays strict, but the
 * user often applies anyway when the role fits well (US-only, UK-only, another country's office); qs, the pay below the minimum.
 */
const MAYBE: Partial<Record<QuestionId, () => string>> = {
  q2: () => tr('Локация не подходит по тексту, но, может, стоит подать всё равно', 'The location does not fit by the text, but it may be worth applying anyway'),
  qs: () => tr('Зарплата ниже минимума, но о деньгах можно договориться', 'The pay is below the minimum, but it may be negotiable'),
};

/**
 * One question: the summary is "N. question **answer** — NN%", the justification sits in a collapsed
 * <details>, opened by default when unsure (and always for q10). Only the answer is bold.
 */
export function Line({ id, a, extra, aside, below, far }: {
  id: QuestionId;
  a: Answer;
  /** The pay far below the minimum: red, not orange. */
  far?: boolean;
  extra?: React.ReactNode;
  /** Right before the answer, always on its line. */
  aside?: React.ReactNode;
  below?: React.ReactNode;
}) {
  const word = answerWord(id, a);
  const pct = clampPct(a.confidence);
  const points = justificationPoints(id, a);
  const maybe = a.answer === 'no' && !!MAYBE[id] && !far;
  const cls = id === 'q8' ? 'neutral' : a.answer === 'yes' ? 'yes' : maybe ? 'maybe' : 'no';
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
            {word && <b className={cls} title={maybe ? MAYBE[id]!() : far ? tr('Зарплата намного ниже минимума', 'The pay is far below the minimum') : undefined}>{word}</b>} <span className={pct < LOW_CONFIDENCE ? 'lowconf' : 'muted'}>{pct}%</span>
          </span>
        </summary>
        {/* q8 is a choice of template, its justification nothing to dispute. */}
        {id === 'q8' ? (
          <div className="why">{justificationText(a)}</div>
        ) : (
          <Disputable field={id} label={question(id)} className="why">
            {points ? <ul>{points.map((p) => <li key={p}>{p}</li>)}</ul> : justificationText(a)}
          </Disputable>
        )}
      </details>
      {below}
    </li>
  );
}

/**
 * Line 9 (q8) with the resume. Its link creates "<Company> (<Position>)", copies and tailors the master resume (tracked changes),
 * opens it in Word for review. Then "accept all" finalizes it: no tracked changes left, tracking off, saved.
 * The small red ⇄ before the answer does the same from the other template (`other`; none once the application is sent).
 */
export function CvLine({ a, below, sessionId, file, other, onReady, likely }: {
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

/** Narrow 📋 between the two: the accepted resume's path to the clipboard again (accept put it there once). */
export const CopyCvPathButton = ({ app }: { app: Application }) => (
  <CopyButton className="narrow" text={`${app.folder}\\${app.cvFile}`} label="📋" doneLabel="✓" title={tr('Скопировать путь к итоговому резюме', 'Copy the path to the final resume')} />
);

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
