import { StateOr, useVacancyStates } from '../../lib/vacancy-state.tsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useWaited } from '../../lib/use-waited.ts';
import { type Template, templateLabel } from '../../../shared/analysis.ts';
import { locale, tr } from '../../../shared/i18n.ts';
import { usd } from '../../../shared/price.ts';
import { type Application, type SessionMeta, openFolder } from '../../lib/companion.ts';
import { prepareCv } from '../../lib/engine-client.ts';
import { Letters, answerLabel, fmtDate, statusLabel, vacancyPage } from '../../lib/ApplicationInfo.tsx';
import { onDataChanged } from '../../lib/changes.ts';
import { useCompanionBack } from '../../lib/companion-back.ts';
import { ErrorBanner } from '../../lib/CopyForClaude.tsx';
import { ChatButton, ContinueButton } from '../../lib/ContinueButtons.tsx';
import { logProblem } from '../../lib/problems.ts';
import { type History as HistoryList, history, setMark } from '../../lib/engine-client.ts';
import { MarkButton } from '../../lib/MarkButton.tsx';
import { loadSettings } from '../../lib/settings.ts';
import { AppliedButton } from './Lines.tsx';
import { messageOf } from '../../../shared/problems.ts';
import { useAction } from '../../lib/action.ts';
import { ON_PHONE } from '../../lib/platform.ts';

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

/** Sent applications: Explorer on the sent resume (when there is a folder, `disk`) and the saved vacancy text in a new tab, in one click. */
function OpenSentButton({ id, disk }: { id: string; disk: boolean }) {
  const title = !disk ? tr('Открыть описание вакансии', 'Open the job description') : tr('Открыть папку с отправленным резюме и описание вакансии', 'Open the folder with the sent resume and the job description');
  return (
    <MarkButton
      id={id}
      failed="sent application not opened"
      on={false}
      label={disk ? '📂' : '📄'}
      title={title}
      toggle={async () => {
        // The tab first, Explorer over it; neither one's failure stops the other.
        const tab = browser.tabs.create({ url: vacancyPage(id) });
        const folder = ON_PHONE || !disk ? undefined : loadSettings().then((s) => openFolder(s, id)); // Explorer: the laptop's
        const failed = (await Promise.allSettled([tab, folder])).find((r) => r.status === 'rejected');
        if (failed) throw failed.reason;
      }}
    />
  );
}

/** Rows without a vacancy folder: the q8 step from the history (folder, tailored copy, Word); the row then gets "Application sent". */
function ResumeButton({ s, onDone }: { s: SessionMeta; onDone: () => void }) {
  const { busy, error, run } = useAction(s.id);
  const [note, setNote] = useState('');
  return (
    <>
      <button
        disabled={busy}
        title={tr('Создать папку вакансии, подготовить резюме под неё и открыть в Word', 'Create the vacancy folder, tailor the resume to it and open it in Word')}
        onClick={() =>
          void run('resume not prepared', async () => {
            setNote('');
            setNote((await prepareCv(await loadSettings(), s.id)).note ?? '');
            onDone();
          })
        }
      >
        {busy ? tr('Готовлю…', 'Preparing…') : `📄 ${tr('Резюме', 'Resume')}`}
      </button>
      {(error || note) && <span className="muted small">{error || note}</span>}
    </>
  );
}

export function History({ onApplied }: { onApplied: (a: Application) => void }) {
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
        if (n === asked.current) setError(messageOf(e));
      },
    );
  }, []);
  useEffect(() => {
    // The browser's copy at once, the companion's list when it answers.
    load(false).then(() => load(true));
  }, [load]);
  // Changed in another tab: the browser's copy, whatever `load` is doing.
  useEffect(() => onDataChanged(() => void history(false).then((h) => setList((old) => old && { ...h, link: old.link }), (e) => logProblem('history', e))), []);
  const off = useCompanionBack(list?.link === 'offline', () => load(true));
  const change = (s: SessionMeta, to: Partial<SessionMeta>) => {
    setList((h) => h && { ...h, rows: h.rows.map((x) => ((s.application ? x.application === s.application : x.id === s.id) ? { ...x, ...to } : x)) });
    void load(true);
  };
  const sent = (s: SessionMeta, a: Application | null) => {
    change(s, { applicationStatus: a?.status ?? null });
    if (a) onApplied(a);
  };
  const loading = !list || (!list.rows.length && list.link === 'waiting');
  useWaited('history', loading && !error && 'load', { failed: !!error });
  // Above the list: what the browser has stays usable when the companion answers with an error.
  const failed = error && <ErrorBanner message={error} />;
  if (loading) return failed || <p className="muted">{tr('Загружаю…', 'Loading…')}</p>;
  // Behind the marks still waiting: the folder an interview needs may come from one of them.
  const queued = (s: SessionMeta) => !!s.queued || list.waiting > 0;
  const note = (
    <>
      {failed}
      {(off || (list.link === 'ok' && list.waiting > 0)) && (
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
              {s.applicationStatus && <b className={s.applicationStatus === 'applied' ? 'yes' : 'neutral'}> · {statusLabel(s.applicationStatus, s.noFolder)}</b>}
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
            {s.application && (s.applicationStatus === 'applied' || s.interviewAt) ? (
              // Also not sent: an interview mark already set stays removable.
              <>
                <InterviewButton s={s} queued={queued(s)} onChange={(interviewAt) => change(s, { interviewAt })} />
                {s.applicationStatus === 'applied' && <OpenSentButton id={s.id} disk={!s.noFolder} />}
              </>
            ) : s.application && !s.noFolder ? (
              // Not sent yet: an interview can only follow the application.
              <AppliedButton stay sessionId={s.id} app={null} queued={queued(s)} onChange={(a) => sent(s, a)} />
            ) : (
              s.status === 'ok' && s.template && (
                list.link === 'offline' || s.queued ? (
                  // No resume without the companion, but the application may be sent all the same.
                  <AppliedButton stay sessionId={s.id} app={null} queued={queued(s)} onChange={(a) => sent(s, a)} />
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
