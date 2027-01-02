import { SAME_SIMILARITY, SURE_SIMILARITY } from '../../../shared/match.ts';
import { StateBadge, StateOr, useVacancyStates } from '../../lib/vacancy-state.tsx';
import type { Vacancy } from '../../lib/dashboard.ts';
import { useEffect, useState } from 'react';
import type { SentBefore } from '../../../shared/company.ts';
import { tr } from '../../../shared/i18n.ts';
import { type AnalyzeResponse, type Application } from '../../lib/companion.ts';
import { ApplicationLink, CopyPath, ResumeChanges, answerLabel, fmtDate, statusLabel } from '../../lib/ApplicationInfo.tsx';
import { useAction } from '../../lib/action.ts';
import { linkRepeat } from '../../lib/DecisionBar.tsx';
import { canLinkToSent } from '../../lib/likely.ts';
import { OUTCOME } from '../../lib/stage.ts';
import { logProblem } from '../../lib/problems.ts';
import { type KnownStatus, knownStatus } from '../../lib/engine-client.ts';
import { AppliedButton } from './Lines.tsx';

/**
 * Of a repeat found from another address (the same vacancy from another source): how sure it is the same vacancy (the
 * text's similarity), and how that vacancy ended (its outcome, else its phase). Nothing for the same address: "analysed
 * before" told nothing (the user's decision, 2026-12-09).
 */
export function RepeatInfo({ d, v }: { d: AnalyzeResponse; /** That vacancy's row in the browser; none without the companion (the copy may be old). */ v?: Vacancy | null }) {
  const by = d.cachedBy;
  if (!d.cached || !by || by.sameUrl) return null;
  const sure = by.similarity >= SURE_SIMILARITY * 100;
  return (
    <div className="sub">
      {tr('Та же вакансия с другого адреса', 'The same vacancy from another address')}{' '}
      <span
        className={`repeat-by ${sure ? 'sure' : 'unsure'}`}
        title={tr(
          `Повтор находится по тому же адресу или по тексту, совпадающему от ${SAME_SIMILARITY * 100}%. Чем ближе к 100%, тем вернее; при сомнении нажмите ↻.`,
          `A repeat is found by the same address or by a text matching from ${SAME_SIMILARITY * 100}%. The closer to 100%, the surer; when in doubt press ↻.`,
        )}
      >
        {sure ? '✓' : '≈'} {tr(`текст ${by.similarity}%`, `text ${by.similarity}%`)}
      </span>
      {v && <> <StateBadge v={v} /></>}
    </div>
  );
}

/** "Дубль" of a vacancy sent already: the page shown becomes one of its addresses, its application goes on (lib/likely.ts canLinkToSent). */
function LinkToSent({ id, url, onApp }: { id: string; url: string; onApp: (a: Application | null) => void }) {
  const { busy, error, run } = useAction(id);
  return (
    <div className="sub">
      <button
        disabled={busy}
        title={tr('Та же вакансия: привязать к ней эту страницу. Отклик не меняется', 'The same vacancy: link this page to it. The application does not change')}
        onClick={() => void run('repeat address not linked', async () => { const a = await linkRepeat(id, url); if (a) onApp(a); })}
      >
        {OUTCOME.duplicate.icon} {OUTCOME.duplicate.label()}
      </button>
      {error && <div className="small">{error}</div>}
    </div>
  );
}

/** What we know from before: same vacancy analysed earlier, its folder and application status. */
export function PreviousBanner({ d, app, v, url, onApp }: {
  d: AnalyzeResponse;
  app: Application | null;
  v: Vacancy | null | undefined;
  /** The page shown, in the side panel only: the Hirify window has its own "Дубль". */
  url?: string;
  onApp: (a: Application | null) => void;
}) {
  const p = d.previous;
  const similar = p.matches.filter((m) => !m.same);
  const otherSource = d.cached && d.cachedBy?.sameUrl === false;
  if (!otherSource && !similar.length && !app) return null;
  return (
    <div className={`banner ${app?.status === 'applied' ? 'applied' : 'info'}`}>
      {/* One line (the user's request, 2026-12-17: more at first sight): the status, a link to the vacancy's page with its
          application, and the folder, its long path in the tooltip and copied on a click. */}
      {app && (
        <div>
          <ApplicationLink id={d.sessionId}>
            {app.status === 'applied'
              ? `📨 ${p.application?.appliedAt === app.appliedAt ? tr('Уже откликались', 'Already applied') : tr('Отклик отправлен', 'Application sent')} ${fmtDate(app.appliedAt)}`
              : `${tr('Эта вакансия уже в работе', 'This vacancy is already in progress')}: ${statusLabel(app.status, app.noFolder)}, ${tr('отклик не отмечен', 'application not marked as sent')}`}
          </ApplicationLink>
          {app.folder && !app.noFolder && <span> · 📁 <CopyPath path={app.folder} label={tr('Папка', 'Folder')} /></span>}
        </div>
      )}
      <RepeatInfo d={d} v={v} />
      {url && canLinkToSent(d, app, url) && <LinkToSent key={`${d.sessionId} ${url}`} id={d.sessionId} url={url} onApp={onApp} />}
      {similar.length > 0 && (
        <div className="sub">
          {tr('Похожие вакансии (считаются другими: анализы и папки откликов у них отдельные)', 'Similar vacancies (they count as different: their analyses and application folders are separate)')}:
          {similar.map((m) => (
            <div key={m.sessionId}>
              <ApplicationLink id={m.sessionId}>{[m.title, m.company].filter(Boolean).join(' · ') || m.sessionId}</ApplicationLink>
              {`: ${tr(`текст совпадает на ${m.similarity}%, анализ`, `text match ${m.similarity}%, analysed`)} ${fmtDate(m.createdAt)}`}
              {m.status && <>, <b>{statusLabel(m.status, m.noFolder)}{m.appliedAt && ` ${fmtDate(m.appliedAt)}`}</b></>}
            </div>
          ))}
        </div>
      )}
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
          {known.application && <StateOr v={stateOf(d.sessionId)} before=": ">: {statusLabel(known.application.status, known.application.noFolder)}{answerLabel(known.application)}</StateOr>}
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
