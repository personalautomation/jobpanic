import { SAME_SIMILARITY, SURE_SIMILARITY } from '../../../shared/match.ts';
import { StateBadge, StateOr, useVacancyStates } from '../../lib/vacancy-state.tsx';
import type { Vacancy } from '../../lib/dashboard.ts';
import { useEffect, useState } from 'react';
import type { SentBefore } from '../../../shared/company.ts';
import { tr } from '../../../shared/i18n.ts';
import { type AnalyzeResponse, type Application } from '../../lib/companion.ts';
import { ApplicationLink, CopyPath, ResumeChanges, answerLabel, fmtDate, statusLabel } from '../../lib/ApplicationInfo.tsx';
import { logProblem } from '../../lib/problems.ts';
import { type KnownStatus, knownStatus } from '../../lib/engine-client.ts';
import { AppliedButton } from './Lines.tsx';

/**
 * Of a repeat: how sure it is the same vacancy (the same address, else the text's similarity), and how that vacancy ended
 * (its outcome, else its phase), so that "Дубль" is pressed knowing it.
 */
export function RepeatInfo({ d, v }: { d: AnalyzeResponse; /** That vacancy's row in the browser; none without the companion (the copy may be old). */ v?: Vacancy | null }) {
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
export function PreviousBanner({ d, app, v, onForce }: { d: AnalyzeResponse; app: Application | null; v: Vacancy | null | undefined; onForce: () => void }) {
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
export function SentToCompany({ sent }: { sent: SentBefore[] }) {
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

/** Without the companion: the last status it gave, always with its date, and the mark that can be made now. */
export function OfflineStatus({ d }: { d: AnalyzeResponse }) {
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
