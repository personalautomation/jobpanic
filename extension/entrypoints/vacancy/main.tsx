import { type ReactNode, useCallback, useEffect, useState } from 'react';
import type { SavedTurn } from '../../../shared/chat.ts';
import { tr } from '../../../shared/i18n.ts';
import { type MailRef, type SavedLetter, gmailUrl, mailKindLabel } from '../../../shared/mail.ts';
import { mailboxOf } from '../../../shared/mail-address.ts';
import type { Mark } from '../../../shared/marks.ts';
import type { OpenTarget } from '../../../shared/open.ts';
import { CopyPath, GmailLink, Letters, ResumeChanges, fmtDate, statusLabel } from '../../lib/ApplicationInfo.tsx';
import { type Application, CompanionOffline, type SavedAnalysis, type SavedVacancy, openFolder, openThing, prepareCv, saveNote, savedVacancy } from '../../lib/companion.ts';
import { ChatButton, ContinueButton } from '../../lib/ContinueButtons.tsx';
import { dashboard, history, rememberedVacancy, setMark, storeApplication } from '../../lib/engine-client.ts';
import { type Vacancy, vacancies } from '../../lib/dashboard.ts';
import { resolutionLabel, stateClass, stateLabel } from '../../lib/stage.ts';
import { useLang } from '../../lib/lang.ts';
import { Question } from '../../lib/Mail.tsx';
import { MarkButton } from '../../lib/MarkButton.tsx';
import { type UserOutcome, outcomeOf, roundsOf, userMarks } from '../../lib/duplicates.ts';
import { saveOutcome, saveRounds } from '../../lib/outcome.ts';
import { useAction } from '../../lib/action.ts';
import { HirifyOriginal, HirifySite } from '../../lib/HirifyOriginal.tsx';
import { hirifySlug } from '../../lib/hirify.ts';
import { mount } from '../../lib/mount.tsx';
import { logProblem } from '../../lib/problems.ts';
import { loadSettings } from '../../lib/settings.ts';
import { timeline } from '../../lib/timeline.ts';
import { type MainUrl, canonicalUrl, hostOf, namesOneJob, vacancyLinks } from '../../../shared/urls.ts';
import { LinkLetters, type OnLinked, Unlink } from './LinkLetters.tsx';
import { NewNote, type SaveNote, SavedNote } from './Notes.tsx';
import { EditVacancy } from './EditVacancy.tsx';
import { JoinVacancy } from '../../lib/JoinVacancy.tsx';
import { DecisionBar, useHold, useMarksTick } from '../../lib/DecisionBar.tsx';
import { TelegramItem, TelegramState, useTelegramThreads } from './TelegramThreads.tsx';

const ID = new URLSearchParams(location.search).get('id') ?? '';
/** Opened again after its tab was closed without an outcome (lib/decision.ts): it asks for one. */
const DECIDE = new URLSearchParams(location.search).has('decide');

/** A saved vacancy with its analysis and application (opened by 📂 in History, or in a window from the panel): also when the ad is gone. */
function Vacancy() {
  useLang();
  const [v, setV] = useState<SavedVacancy | null>(null);
  /** The letters of every vacancy in the browser's copy: they name the user's mailbox. */
  const [mailbox, setMailbox] = useState<Pick<MailRef, 'url'>[]>([]);
  useEffect(() => {
    history(false).then((h) => setMailbox(h.rows.flatMap((r) => r.mail ?? [])), (e) => logProblem('mailbox not known', e));
  }, []);
  const [error, setError] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  // Again after a change: what is being typed stays.
  const load = useCallback(() =>
    loadSettings()
      .then((s) => savedVacancy(s, ID))
      .catch(async (e) => {
        // Without the companion, or when it does not have the analysis yet: what is in the browser's memory.
        const v = await rememberedVacancy(ID).catch(() => null);
        if (!v) throw e;
        if (!(e instanceof CompanionOffline)) void logProblem('vacancy page from the memory', e, { sessionId: ID });
        return v;
      })
      .then((r) => {
        setV(r);
        setError('');
        document.title = [r.title, r.company].filter(Boolean).join(' · ') || 'JobPanic';
      })
      .catch((e) => (void logProblem('vacancy page', e, { sessionId: ID }), setError(e instanceof Error ? e.message : String(e)))), []);
  useEffect(() => void load(), [load]);
  // With the companion and a folder: the chats and contacts linked to it, read again when they change.
  const linked = v?.statusAt === undefined ? v?.application?.telegram : undefined;
  const decisionIds = v ? [ID, ...v.analyses.flatMap((x) => [x.id, x.clientId ?? ''])].filter(Boolean) : [];
  // All the vacancy's ids: its analyses' and its application's.
  const vacancyIds = [...decisionIds, ...(v?.application?.sessionIds ?? [])];
  const hold = useHold({ ids: decisionIds, urls: v ? vacancyLinks(v.application, v.url) : [], reopen: location.href, site: false, active: DECIDE && !!v, known: v?.application?.status === 'applied', changed: v?.application });
  // Its outcome and phase, as the dashboard has them (the browser's copy with the user's marks).
  // undefined: not read yet; null: the browser has no row of it.
  const [state, setState] = useState<Vacancy | null>();
  const marksTick = useMarksTick();
  useEffect(() => {
    if (!v) return;
    void Promise.all([dashboard(false), userMarks()])
      .then(([d, m]) => setState(vacancies({ ...d, ...m }).find((x) => vacancyIds.some((id) => x.ids.includes(id))) ?? null))
      .catch((e) => void logProblem('vacancy state not read', e, { sessionId: ID }));
  }, [v, marksTick]);
  const telegram = useTelegramThreads(ID, linked && (linked.chats?.length || linked.contacts?.length) ? JSON.stringify([linked.chats?.map((c) => c.chatId), linked.contacts]) : null);
  if (error && !v) return <div className="vacancy-page"><div className="banner error">{error}</div></div>;
  if (!v) return <div className="vacancy-page muted">{tr('Загружаю…', 'Loading…')}</div>;
  const a = v.application;
  // Searched in the user's mailbox, as the saved letters' links are (of any vacancy): account 0 of the browser may be another one.
  const own = mailboxOf([...(a?.mail ?? []), ...mailbox].map((m) => m.url));
  const [main] = v.analyses;
  // From the browser's memory: the companion, which opens Claude, is off or does not have the analysis.
  const here = v.statusAt === undefined;
  // Only the one in effect (a sending or an interview after it takes it back), as far as the browser's row says; without one, as it is.
  const lastOutcome = [state?.browserOutcome, a?.outcome].filter((o) => !!o).sort((x, y) => y.at.localeCompare(x.at))[0];
  const outcome = lastOutcome && state !== undefined && (!state || state.resolution === lastOutcome.kind) ? lastOutcome : undefined;
  const events = timeline(a, v.analyses, v.notes, telegram.threads, outcome);
  const save: SaveNote | undefined = here ? async (note) => {
    const { notes, application } = await saveNote(await loadSettings(), ID, note);
    if (application) storeApplication(application);
    setV((old) => old && { ...old, notes, application: application ?? old.application });
  } : undefined;
  const onLinked: OnLinked = async (r) => {
    r.applications.forEach(storeApplication);
    setProblems(r.problems);
    if (r.problems.length) void logProblem('letters linked, but not everything was done', new Error(`${r.problems.length}`), { sessionId: ID });
    await load();
  };
  const newest = events.find((e) => e.kind === 'letter');
  return (
    <main className="vacancy-page">
      <h1>{v.title}</h1>
      <div className="muted">{v.company}</div>
      {/* At the top, as in the Hirify window (the user's decision, 2026-12-03). */}
      <Marks v={v} here={here} keys={[...vacancyLinks(a, v.url).filter(namesOneJob), ID, ...(a?.sessionIds ?? []), ...v.analyses.flatMap((x) => [x.id, x.clientId ?? ''])]} onChange={(application) => (setV({ ...v, application }), here && void load())} reload={() => void load()} />
      {DECIDE && (
        <DecisionBar id={ID} ids={vacancyIds} urls={vacancyLinks(a, v.url)} company={v.company} online={here} onApp={(application) => void (application && storeApplication(application), load())} hold={hold} />
      )}
      {DECIDE && hold.free && <div className="banner small">{tr('Ответ есть: эту вкладку можно закрыть.', 'Answered: this tab can be closed.')}</div>}
      {here && !hold.held && (
        <JoinVacancy
          id={ID}
          ids={vacancyIds}
          company={v.company}
          onJoined={async (application) => (storeApplication(application), await load())}
        />
      )}
      {error && <div className="banner error">{error}</div>}
      <section className="facts">
        {a ? (
          <div>
            {!here && `${tr(`По данным на ${fmtDate(v.statusAt, 'numeric')} и вашим отметкам после этого`, `As of ${fmtDate(v.statusAt, 'numeric')}, with your marks since then`)}: `}
            <span className="statuses">
              {/* Its outcome, else where it is now (the user's decision, 2026-12-05); the steps are in the timeline below. */}
              {state ? <b className={stateClass(state)}>{stateLabel(state)}</b> : <b className={a.status === 'applied' ? 'yes' : 'neutral'}>📨 {statusLabel(a.status)}</b>}
              {a.manual && <span className="muted">✍ {tr('добавлен вручную', 'added by hand')}</span>}
            </span>
          </div>
        ) : (
          <div>
            {state && <b className={stateClass(state)}>{stateLabel(state)}</b>}{' '}
            {here
              ? tr('Отклика нет: вакансию только анализировали.', 'No application: the vacancy was only analysed.')
              : tr('Об отклике ничего не известно: companion не дал данных.', 'Nothing is known about an application: the companion gave no data.')}
          </div>
        )}
        <Links links={vacancyLinks(a, v.url)} why={a?.mainUrl?.why} />
        {a?.folder && <div>{tr('Папка', 'Folder')}: <CopyPath path={a.folder} /></div>}
        {!!a?.emails?.length && (
          <div>
            {tr('Адреса', 'E-mail addresses')}:{' '}
            {a.emails.map(({ address }, i) => (
              <span key={address}>
                {i > 0 && ', '}
                <a href={gmailUrl(own, `search/${encodeURIComponent(address)}`)} target="_blank" rel="noreferrer" title={tr('Найти переписку в Gmail', 'Find the letters in Gmail')}>{address}</a>
              </span>
            ))}
          </div>
        )}
        {main && <AnalysisButtons analysis={main} here={here} />}
      </section>
      {problems.map((p) => <div key={p} className="banner warn small">{p}</div>)}
      {v.questions?.map((q) => <section key={`${q.id} ${q.linked}`} className="mail"><Question q={q} onAnswer={(r) => void onLinked(r)} /></section>)}
      {save && a?.folder && (
        <EditVacancy id={ID} v={v} app={a} onSaved={async (application) => (storeApplication(application), await load())} />
      )}
      {save && !a?.folder && <div className="muted small">{tr('Изменить данные вакансии и привязать контакты можно, когда у неё есть папка: «📄 Резюме» или «Отклик отправлен».', 'The vacancy’s data and contacts can be changed once it has a folder: “📄 Resume” or “Application sent”.')}</div>}
      {save ? (
        <section className="tools-block">
          <NewNote save={save} />
          {a?.folder ? (
            <LinkLetters id={ID} ids={[ID, ...a.sessionIds]} company={v.company} onLinked={onLinked} />
          ) : (
            <div className="muted small">{tr('Привязать письма можно после отметки «Отклик отправлен»: они хранятся в папке вакансии.', 'Letters can be linked once the application is marked as sent: they are kept in the vacancy folder.')}</div>
          )}
        </section>
      ) : (
        <div className="muted small">{tr('Добавлять заметки и привязывать письма можно, когда работает companion.', 'Notes and letters can be added when the companion is running.')}</div>
      )}
      <TelegramState {...telegram} />
      <ol className="timeline">
        {events.map((e) => (
          <li key={`${e.kind} ${'letter' in e ? e.letter.id : 'note' in e ? e.note.id : 'turn' in e ? `${e.analysis.id} ${e.turn.at}` : 'analysis' in e ? e.analysis.id : 'message' in e ? `${e.thread.chatId} ${e.message.id}` : ''}`} className={e.kind}>
            <time className="muted small" dateTime={e.at}>{fmtDate(e.at, 'numeric')}</time>
            {e.kind === 'letter' ? (
              <Letter letter={e.letter} saved={v.letters?.[e.letter.id]} open={e === newest} here={here}>
                {here && <Unlink id={ID} threadId={e.letter.threadId} letters={a!.mail!.filter((m) => m.threadId === e.letter.threadId).length} onLinked={onLinked} />}
              </Letter>
            ) : e.kind === 'telegram' ? (
              <TelegramItem message={e.message} thread={e.thread} />
            ) : e.kind === 'chat' ? (
              <ChatTurn turn={e.turn} chatId={e.analysis.clientId ?? e.analysis.id} last={e.last} />
            ) : e.kind === 'note' ? (
              <SavedNote note={e.note} save={save} />
            ) : e.kind === 'analysis' ? (
              <details open={e.analysis === main}>
                <summary>
                  <b className="q"><OpenLink id={e.analysis.id} here={here} what="analysis" title={tr('Открыть папку анализа', 'Open the folder of the analysis')}>🔎 {tr('Анализ', 'Analysis')}</OpenLink></b>
                </summary>
                {/* The main one has its buttons at the top. */}
                {e.analysis !== main && <AnalysisButtons analysis={e.analysis} here={here} />}
                {/* The report's only markup: **the answer**. */}
                <div className="text report">{e.analysis.report.split('**').map((t, i) => (i % 2 ? <b key={i}>{t}</b> : t))}</div>
              </details>
            ) : (
              <>
                <div>
                  <b className={e.kind === 'rejected' ? 'no' : e.kind === 'interview' || e.kind === 'applied' || (e.kind === 'outcome' && e.outcome === 'offer') ? 'yes' : undefined}>
                    {e.kind === 'folder' ? (
                      <OpenLink id={ID} here={here} what="folder" title={tr('Открыть папку в Проводнике', 'Open the folder in Explorer')}>{eventLabel(e.kind)}</OpenLink>
                    ) : e.kind === 'ready' || e.kind === 'applied' ? (
                      <OpenLink id={ID} here={here && !!a?.cvFile} what="resume" title={tr('Открыть резюме в Word', 'Open the resume in Word')}>{eventLabel(e.kind)}</OpenLink>
                    ) : 'letterId' in e && e.letterId ? (
                      <a href="#" title={tr('Показать письмо, из которого эта отметка', 'Show the letter this mark comes from')} onClick={(ev) => (ev.preventDefault(), showLetter(e.letterId!))}>{eventLabel(e.kind)}</a>
                    ) : e.kind === 'outcome' ? (
                      resolutionLabel(e.outcome)
                    ) : (
                      eventLabel(e.kind)
                    )}
                  </b>
                </div>
                {'resume' in e && e.resume && v.resume && <Changes resume={v.resume} here={here && !!a?.cvFile} />}
              </>
            )}
          </li>
        ))}
      </ol>
      {/* Copied but neither ready nor sent: no event to show the changes at. */}
      {v.resume && !events.some((e) => 'resume' in e && e.resume) && <Changes resume={v.resume} here={here && !!a?.cvFile} />}
      <h3><OpenLink id={ID} here={here} what="vacancy" title={tr('Открыть сохранённый файл с текстом вакансии', 'Open the saved file with the text of the vacancy')}>{tr('Вакансия', 'Vacancy')}</OpenLink></h3>
      {v.header && <div className="text head">{v.header}</div>}
      {v.description ? <div className="text">{v.description}</div> : <div className="muted">{tr('Текста вакансии нет.', 'There is no text of the vacancy.')}</div>}
    </main>
  );
}

/** Every page of the vacancy (they may be gone), the main one first, larger, with why it is the main one. */
function Links({ links, why }: { links: string[]; why?: MainUrl['why'] }) {
  const [main, ...rest] = links;
  if (!main) return null;
  const note = why === 'original' ? tr('оригинал вакансии', 'the original posting') : why === 'applied' ? tr('с неё отправлен отклик', 'the application was sent from it') : '';
  return (
    <div className="links">
      <div className="main-link">
        <a href={main} target="_blank" rel="noreferrer" title={main}>↗ {hostOf(main)}</a>
        <span className="muted small"> {note ? `${note}; ` : ''}{tr('может быть уже снята', 'it may be gone')}</span>
      </div>
      {rest.length > 0 && (
        <div className="small">
          {tr('Другие страницы', 'Other pages')}:{' '}
          {rest.map((url, i) => (
            <span key={url}>
              {i > 0 && ', '}
              <a href={url} target="_blank" rel="noreferrer" title={url}>{hostOf(url)}</a>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const eventLabel = (kind: 'interview' | 'rejected' | 'applied' | 'ready' | 'folder'): string =>
  kind === 'folder'
    ? `📁 ${tr('создана папка вакансии', 'vacancy folder created')}`
    : kind === 'applied' || kind === 'ready'
      ? `${kind === 'applied' ? '📨' : '📄'} ${statusLabel(kind)}`
      : mailKindLabel(kind);

/** The same marks as in the panel and in History: a click sets one or takes it back. */
/** The user's outcomes (lib/duplicates.ts): one at a time, a new one replaces the old. */
const OUTCOME: Record<UserOutcome, { icon: string; label: () => string; hint: () => string }> = {
  duplicate: { icon: '⧉', label: () => tr('Дубль', 'Duplicate'), hint: () => tr('Подходит, но уже подавался: на дашборде серой строкой, без дел по ней', 'It fits, but you applied before: a grey row on the dashboard, nothing to do about it') },
  notMine: { icon: '✕', label: () => tr('Не моё', 'Not mine'), hint: () => tr('Не подходит: на дашборде без дел по ней', 'Not a fit: nothing to do about it on the dashboard') },
  // Also once sent: the posting may be closed while the answer is awaited.
  gone: { icon: '🪦', label: () => tr('Снята', 'Taken down'), hint: () => tr('Вакансия закрыта: на дашборде без дел по ней', 'The vacancy is closed: nothing to do about it on the dashboard') },
  offer: { icon: '🎉', label: () => tr('Оффер', 'Offer'), hint: () => tr('Предложили работу: конец воронки', 'A job offer: the end of the funnel') },
  withdrawn: { icon: '↩', label: () => tr('Отказался сам', 'Withdrew'), hint: () => tr('Вы сами сняли кандидатуру', 'You withdrew yourself') },
};
const OPEN_OUTCOMES: UserOutcome[] = ['duplicate', 'notMine', 'gone'];
const SENT_OUTCOMES: UserOutcome[] = ['gone', 'withdrawn', 'offer'];

/** `keys`: the vacancy's addresses and analyses, any of which may carry the user's outcome. */
function Marks({ v, here, keys, onChange, reload }: { v: SavedVacancy; here: boolean; keys: string[]; onChange: (a: Application | null) => void; reload: () => void }) {
  const app = v.application;
  const [{ outcome, rounds }, setMarks] = useState<{ outcome?: UserOutcome; rounds: number }>({ rounds: 0 });
  const key = keys.join(' ');
  // Set elsewhere too (the outcomes above, the dashboard): read again.
  const marksChanged = useMarksTick();
  useEffect(() => {
    void userMarks().then((m) => {
      // The newer of the browser's and the folder's.
      const mine = outcomeOf(m, keys);
      const saved = app?.outcome;
      setMarks({ outcome: (mine && (!saved || mine.at > saved.at) ? mine : saved)?.kind, rounds: roundsOf(m, keys) || (app?.interviewRounds ?? 0) });
    });
  }, [key, marksChanged, app?.outcome?.at, app?.interviewRounds]);
  const target = { id: ID, keys, folder: !!app?.folder, online: here, saved: app?.outcome };
  const outcomeAction = useAction(ID);
  const on = { applied: app?.status === 'applied', interview: !!app?.interviewAt, rejected: !!app?.rejectedAt };
  const label = { applied: `📨 ${tr('Отклик отправлен', 'Application sent')}`, interview: `🎤 ${tr('Собес', 'Interview')}`, rejected: `❌ ${tr('Отказ', 'Rejected')}` };
  // Only "sent" makes the folder the others need.
  const kinds: Mark['kind'][] = app ? ['applied', 'interview', 'rejected'] : ['applied'];
  const [main] = v.analyses;
  const hirifyUrl = vacancyLinks(app, v.url).find((u) => hirifySlug(u));
  // "Open the original" with the analysis made from Hirify's page, while no other page of the vacancy was analysed and its
  // original was not found: then the original is known, and a reveal would be spent for nothing.
  const fromHirify = v.analyses.find((x) => x.url && hirifySlug(x.url));
  const original = fromHirify && !fromHirify.sourceFound && v.analyses.every((x) => x.url && hirifySlug(x.url)) && app?.status !== 'applied';
  return (
    <div className="row marks">
      {app?.folder && here && (
        <MarkButton id={ID} failed="vacancy folder not opened" on={false} label={`📂 ${tr('Папка', 'Folder')}`} title={tr('Открыть папку вакансии с резюме', 'Open the vacancy folder with the resume')} toggle={async () => void (await openFolder(await loadSettings(), ID))} />
      )}
      {kinds.map((kind) => (
        <MarkButton
          key={kind}
          id={ID}
          failed={`${kind} mark not changed`}
          on={on[kind]}
          label={on[kind] ? label[kind].replace(/^\S+/, '✓') : label[kind]}
          title={on[kind] ? tr('Снять отметку', 'Take the mark back') : tr('Поставить отметку', 'Set the mark')}
          toggle={async () => {
            // Behind the marks still waiting, as in History.
            const queued = !here || (await history(false)).waiting > 0;
            onChange(await setMark(ID, kind, !on[kind], queued));
          }}
        />
      ))}
      {!app?.folder && main && here && outcome !== 'notMine' && outcome !== 'duplicate' && (
        <MarkButton
          id={ID}
          failed="resume not prepared"
          on={false}
          label={`📄 ${tr('Резюме', 'Resume')}`}
          title={tr('Создать папку вакансии, подготовить резюме под неё и открыть в Word', 'Create the vacancy folder, tailor the resume to it and open it in Word')}
          toggle={async () => {
            await prepareCv(await loadSettings(), ID);
            reload();
          }}
        />
      )}
      {(app?.status === 'applied' ? SENT_OUTCOMES : OPEN_OUTCOMES).map((kind) => (
        <button
          key={kind}
          className={outcome === kind ? 'active' : ''}
          aria-pressed={outcome === kind}
          title={outcome === kind ? tr('Снять отметку', 'Take the mark back') : OUTCOME[kind].hint()}
          disabled={outcomeAction.busy}
          onClick={() =>
            outcomeAction.run('outcome not changed', async () => {
              const changed = await saveOutcome(target, kind, outcome !== kind);
              setMarks((m) => ({ ...m, outcome: outcome === kind ? undefined : kind }));
              if (changed) onChange(changed);
            })
          }
        >
          {outcome === kind ? '✓' : OUTCOME[kind].icon} {OUTCOME[kind].label()}
        </button>
      ))}
      {app?.interviewAt && (
        <label className="rounds" title={tr('Сколько было собеседований (по умолчанию одно)', 'How many interviews there were (one by default)')}>
          {tr('раундов', 'rounds')}{' '}
          <input
            type="number"
            min={1}
            max={20}
            value={Math.max(1, rounds)}
            onChange={(e) => {
              const n = Math.max(1, Math.min(20, Number(e.target.value) || 1));
              setMarks((m) => ({ ...m, rounds: n }));
              void outcomeAction.run('rounds not changed', async () => {
                const changed = await saveRounds(target, n);
                if (changed) onChange(changed);
              });
            }}
          />
        </label>
      )}
      {outcomeAction.error && <span className="no">⚠ {outcomeAction.error}</span>}
      {hirifyUrl && <HirifySite url={hirifyUrl} />}
      {original && (
        <HirifyOriginal
          d={{ sessionId: fromHirify.id, clientId: fromHirify.clientId, result: { vacancy: { title: app?.title || v.title } } }}
          page={{ url: fromHirify.url!, pageTitle: v.title, title: v.title, company: v.company, header: v.header, description: v.description, source: 'page' }}
          inRow
        />
      )}
    </div>
  );
}

const letterElement = (id: string) => `letter-${id}`;

function showLetter(id: string) {
  const el = document.getElementById(letterElement(id));
  if (el instanceof HTMLDetailsElement) el.open = true;
  el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

/** Opens it on the computer; only text when the companion cannot (`here`). `id`: the vacancy's, or the analysis's. */
function OpenLink({ id, here, what, letter, title, children }: OpenTarget & { id: string; here: boolean; title: string; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!here) return <>{children}</>;
  return (
    <>
      <a
        href="#"
        title={title}
        aria-disabled={busy}
        onClick={async (e) => {
          e.preventDefault(); // also keeps a <details> as it is
          if (busy) return; // PowerShell takes a second or two
          setBusy(true);
          setError('');
          try {
            await openThing(await loadSettings(), id, { what, letter });
          } catch (err) {
            void logProblem(`not opened: ${what}`, err, { sessionId: id });
            setError(err instanceof Error ? err.message : String(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        {children}
      </a>
      {busy && <> <span className="spinner-inline" role="status" /></>}
      {error && <span className="muted small"> {error}</span>}
    </>
  );
}

function Changes({ resume, here }: { resume: NonNullable<SavedVacancy['resume']>; here: boolean }) {
  return (
    <>
      <ResumeChanges resume={resume} />
      {here && (
        <div className="small">
          <OpenLink id={ID} here={here} what="changes" title={tr('Открыть файл changes.md', 'Open the file changes.md')}>{tr('Что и почему изменено в резюме', 'What was changed in the resume and why')}</OpenLink>
        </div>
      )}
    </>
  );
}

function AnalysisButtons({ analysis, here }: { analysis: SavedAnalysis; here: boolean }) {
  return (
    <div className="row">
      {here && <ContinueButton id={analysis.id} />}
      <ChatButton id={analysis.clientId ?? analysis.id} />
    </div>
  );
}

/** One question of the chat in the browser about an analysis, with its answer; the newest one goes on with the chat. */
function ChatTurn({ turn, chatId, last }: { turn: SavedTurn; chatId: string; last: boolean }) {
  return (
    <details>
      <summary>
        <span className="q">
          <span className="source">💬 {tr('Чат', 'Chat')}</span> · <b>{turn.question.length > 120 ? `${turn.question.slice(0, 120)}…` : turn.question}</b>
        </span>
      </summary>
      <div className="text report"><b>{tr('Вопрос', 'Question')}:</b> {turn.question}</div>
      <div className="text report">{turn.text}</div>
      {last && <div className="row"><ChatButton id={chatId} label={tr('Продолжить чат', 'Continue the chat')} /></div>}
    </details>
  );
}

/** Its text is the saved one: in Gmail it may be in the trash, or gone. */
function Letter({ letter, saved, open, here, children }: { letter: MailRef; saved?: SavedLetter; open: boolean; here: boolean; children: ReactNode }) {
  if (!saved) return <div id={letterElement(letter.id)}><Letters mail={[letter]} /><div className="row small">{children}</div></div>;
  return (
    <details id={letterElement(letter.id)} open={open}>
      <summary>
        <span className="q">
          {/* A click on the link opens Gmail, one beside it opens or closes the letter here. */}
          <span className="source">✉ Gmail</span> · <b>{mailKindLabel(letter.kind)}</b> · <GmailLink m={letter}>{letter.subject || letter.from}</GmailLink>
          <span className="muted small who">{letter.from}{saved.to && ` → ${saved.to}`}</span>
        </span>
      </summary>
      {here && (
        <div className="row small">
          <OpenLink id={ID} here={here} what="letter" letter={letter.id} title={tr('Открыть письмо, сохранённое в папке вакансии', 'Open the letter saved in the vacancy folder')}>{tr('Открыть сохранённое письмо', 'Open the saved letter')}</OpenLink>
          {children}
        </div>
      )}
      <div className="text report">{saved.text}</div>
    </details>
  );
}

mount(<Vacancy />);
