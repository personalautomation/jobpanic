import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useWaited } from '../../lib/use-waited.ts';
import { CvUpload } from '../../lib/CvUpload.tsx';
import type { SavedTurn } from '../../../shared/chat.ts';
import { tr } from '../../../shared/i18n.ts';
import { type MailRef, type SavedLetter, fromHirifyBot, gmailUrl, inTelegram, mailKindLabel } from '../../../shared/mail.ts';
import { asksOf, mailboxOf, writerOf } from '../../../shared/mail-address.ts';
import { type Mark, refusedNow } from '../../../shared/marks.ts';
import type { OpenTarget } from '../../../shared/open.ts';
import { CopyPath, GmailLink, Letters, ResumeChanges, UNSURE_HINT, fmtDate, statusLabel } from '../../lib/ApplicationInfo.tsx';
import { type Application, CompanionOffline, analysisIds, type SavedAnalysis, type SavedVacancy, markNow, setLetterFacts, setOutcomeIn, openFolder, openThing, saveNote, downloadCv, savedVacancy } from '../../lib/companion.ts';
import { MailError } from '../../lib/GmailHint.tsx';
import { ChatButton, ContinueButton } from '../../lib/ContinueButtons.tsx';
import { useCompanionBack } from '../../lib/companion-back.ts';
import { ErrorBanner } from '../../lib/CopyForClaude.tsx';
import { dashboard, history, prepareCv, prepareFormIn, rememberedVacancy, setMark, storeApplication } from '../../lib/engine-client.ts';
import type { Turn, Vacancy } from '../../lib/dashboard.ts';
import { type Meeting, meetingEnd } from '../../lib/meetings.ts';
import { OUTCOME, meetingLabel, meetingTime, reachedLabel, resolutionLabel, stepDetail, turnLabel } from '../../lib/stage.ts';
import { StateOr, useVacancyStates } from '../../lib/vacancy-state.tsx';
import { useLang } from '../../lib/lang.ts';
import { Question } from '../../lib/Mail.tsx';
import { MarkButton } from '../../lib/MarkButton.tsx';
import { type UserOutcome, outcomeOf, userMarks } from '../../lib/duplicates.ts';
import { type Target, saveOutcome } from '../../lib/outcome.ts';
import { AddEvent, AsksToggle, EventTools, type NewEvent } from './EventTools.tsx';
import { messageOf } from '../../../shared/problems.ts';
import { useAction } from '../../lib/action.ts';
import { HirifyOriginal, HirifySite } from '../../lib/HirifyOriginal.tsx';
import { Answers, ScoreSummary } from '../sidepanel/Analysis.tsx';
import { Disputable, FeedbackAbout } from '../../lib/Disputable.tsx';
import { failedFilters } from '../../../shared/analysis.ts';
import { hirifySlug } from '../../lib/hirify.ts';
import { mount } from '../../lib/mount.tsx';
import { logProblem } from '../../lib/problems.ts';
import { loadSettings } from '../../lib/settings.ts';
import { timeline } from '../../lib/timeline.ts';
import { type MainUrl, hostOf, isNoPosting, namesOneJob, sameLink, vacancyLinks } from '../../../shared/urls.ts';
import { ownLinks } from '../../../shared/match.ts';
import { LinkLetters, type OnLinked, Unlink } from './LinkLetters.tsx';
import { NewNote, type SaveNote, SavedNote } from './Notes.tsx';
import { EditVacancy } from './EditVacancy.tsx';
import { VacancyId } from '../../lib/VacancyId.tsx';
import { JoinVacancy } from '../../lib/JoinVacancy.tsx';
import { DecisionBar, useHold } from '../../lib/DecisionBar.tsx';
import { onDataChanged, useDataTick } from '../../lib/changes.ts';
import { TelegramItem, TelegramState, useTelegramThreads } from '../../lib/TelegramThreads.tsx';
import { ON_PHONE } from '../../lib/platform.ts';
import { openApplyTab } from '../../lib/source.ts';

const ID = new URLSearchParams(location.search).get('id') ?? '';
/** Opened again after its tab was closed without an outcome (lib/decision.ts): it asks for one. */
const DECIDE = new URLSearchParams(location.search).has('decide');

/** The vacancy's links its marks are kept by: not the page of an analysis kept apart (a collision of ids), another vacancy's address too. */
const markLinks = (v: SavedVacancy) => v.analyses.reduce((links, x) => ownLinks(links, x.apart), vacancyLinks(v.application, v.url));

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
  const [tool, setToolOnly] = useState<string | null>(null);
  // The note, once opened, stays (hidden while another tool is): what is typed is kept. The others start anew at each opening.
  const [noteKept, setNoteKept] = useState(false);
  const setTool = (key: string | null): void => {
    setToolOnly(key);
    if (key === 'note') setNoteKept(true);
  };
  const [offline, setOffline] = useState(false);
  // Again after a change: what is being typed stays.
  const load = useCallback(() =>
    loadSettings()
      .then((s) => savedVacancy(s, ID))
      .then((r) => (setOffline(false), r))
      .catch(async (e) => {
        setOffline(e instanceof CompanionOffline);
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
      .catch((e) => (void logProblem('vacancy page', e, { sessionId: ID }), setError(messageOf(e)))), []);
  useEffect(() => void load(), [load]);
  // Its application changed, in another tab or here: read again (only then: the companion is asked). Not while a mark waits: the
  // companion's answer has it only once it is settled, which is a change too.
  const served = useRef(true);
  const idsNow = useRef<string[]>([ID]);
  useEffect(() => {
    let was: string | undefined;
    const check = async (first: boolean) => {
      const { applications, waiting } = await dashboard(false);
      const app = applications.find((a) => a.sessionIds.some((id) => idsNow.current.includes(id)));
      const now = app && JSON.stringify(app);
      if (!first && waiting && served.current) return;
      if (!first && now !== was) void load();
      was = now;
    };
    const run = (first: boolean) => void check(first).catch((e) => logProblem('vacancy page: changes not read', e, { sessionId: ID }));
    run(true);
    return onDataChanged(() => run(false));
  }, [load]);
  // The marks made meanwhile go first (the background sends what waits, then reads the history): the companion's answer has them then.
  const off = useCompanionBack(offline, () => history(true).catch(() => undefined).then(load));
  // Off, the page waits for the companion a while before it says so.
  const failed = !!error && !v && (!offline || off);
  useWaited('vacancy', !v && !failed && 'load', { opened: true, failed });
  // With the companion and a folder: the chats and contacts linked to it, read again when they change.
  const linked = v?.statusAt === undefined ? v?.application?.telegram : undefined;
  const decisionIds = v ? [ID, ...v.analyses.flatMap(analysisIds)].filter(Boolean) : [];
  // All the vacancy's ids: its analyses' and its application's.
  const vacancyIds = [...decisionIds, ...(v?.application?.sessionIds ?? [])];
  idsNow.current = [ID, ...vacancyIds];
  served.current = !offline && v?.statusAt === undefined;
  const hold = useHold({ ids: decisionIds, urls: v ? markLinks(v) : [], reopen: location.href, site: false, active: DECIDE && !!v, known: v?.application?.status === 'applied', changed: v?.application });
  // Its outcome and phase, as the dashboard has them (the browser's copy with the user's marks).
  const stateOf = useVacancyStates(v);
  const state = v ? stateOf(...vacancyIds) : undefined;
  const telegram = useTelegramThreads(ID, linked && (linked.chats?.length || linked.contacts?.length) ? JSON.stringify([linked.chats?.map((c) => c.chatId), linked.contacts]) : null);
  if (failed) return <div className="vacancy-page"><ErrorBanner message={error} /></div>;
  if (!v) return <div className="vacancy-page muted">{tr('Загружаю…', 'Loading…')}</div>;
  const a = v.application;
  // Searched in the user's mailbox, as the saved letters' links are (of any vacancy): account 0 of the browser may be another one.
  const own = mailboxOf([...(a?.mail ?? []), ...mailbox].map((m) => m.url));
  const [main] = v.analyses;
  // From the browser's memory: the companion, which opens Claude, is off or does not have the analysis.
  const here = v.statusAt === undefined;
  // The newer of the row's and the folder's (the row may lag behind it); only the one in effect, as far as the row says.
  const lastOutcome = [state?.userOutcome, a?.outcome].filter((o) => !!o).sort((x, y) => y.at.localeCompare(x.at))[0];
  const outcome = lastOutcome && state !== undefined && (!state || state.resolution === lastOutcome.kind) ? lastOutcome : undefined;
  const events = timeline(a, v.analyses, v.notes, telegram.threads, outcome);
  // What a disagreement with the model is about (lib/Disputable.tsx), as in the side panel.
  const about = !main ? null : { id: main.clientId ?? main.id, title: main.result?.vacancy.title ?? v.title, company: (main.result?.vacancy.company ?? v.company) || undefined };
  const keys = [...markLinks(v).filter(namesOneJob), ID, ...(a?.sessionIds ?? []), ...v.analyses.flatMap(analysisIds)];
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
  /** The files the others sent, the newest first. */
  const received = [...(a?.mail ?? [])].reverse().filter((m) => writerOf(m) !== 'me').flatMap((m) => (v.letters?.[m.id]?.files ?? []).map((f) => ({ m, f })));
  // Corrections of the timeline (the user's decision, 2026-12-07): with the companion and the folder, where they are kept.
  const editable = here && !!a?.folder;
  /** What the companion answered: stored as the browser's copy. */
  const changed = async (application: Application) => {
    await storeApplication(application);
    setV((old) => old && { ...old, application });
  };
  const markOn = async (kind: Mark['kind'], when: string) => changed((await markNow(await loadSettings(), ID, kind, true, when)).application);
  // Behind the marks still waiting, as in History.
  // A queued mark's answer is the waiting marks' stand-in (engine's withMarks): shown, never stored. Without the companion the page
  // reads the browser's memory, which has the waiting marks.
  const setMarkTo = async (kind: Mark['kind'], value: boolean) => {
    const queued = !here || (await history(false)).waiting > 0;
    const app = await setMark(ID, kind, value, queued);
    // Only the mark's own fields over what the companion served: the stand-in is an older copy, and the page saves whole lists from it.
    if (queued && here && app)
      setV((old) => old && { ...old, application: old.application && { ...old.application, status: app.status, appliedAt: app.appliedAt, appliedBy: app.appliedBy, [`${kind}At`]: app[`${kind}At`], [`${kind}ChangedAt`]: app[`${kind}ChangedAt`] } });
    else await load();
  };
  const saveMeetings = async (list: NonNullable<Application['meetings']>) => changed((await setOutcomeIn(await loadSettings(), ID, { meetings: list })).application);
  const letterFacts = async (ids: string[], change: Parameters<typeof setLetterFacts>[3]) => changed((await setLetterFacts(await loadSettings(), ID, ids, change)).application);
  const meetingTools = (m: Meeting) => {
    if (!editable) return null;
    const hand = a?.meetings ?? [];
    return m.hand ? (
      <EventTools at={m.time} failed="interview not changed" onSave={(at) => saveMeetings(hand.map((h) => (h.id === m.hand ? { ...h, at } : h)))} onRemove={() => saveMeetings(hand.filter((h) => h.id !== m.hand))} />
    ) : (
      <EventTools at={m.time} day={!!m.time && m.time.length === 10} failed="interview not changed"
        onSave={m.time ? (at) => letterFacts(m.letterIds, { meeting: { at, ...(m.by && { by: true }), ...(m.held && { held: true }) } }) : undefined}
        onRemove={() => letterFacts(m.letterIds, { meeting: null })} />
    );
  };
  const addEvent = async (kind: NewEvent, when: string) => {
    // Without the companion the mark waits in the queue, with the time of the click.
    if (kind === 'applied') return here ? markOn('applied', when) : void (await setMark(ID, 'applied', true, true), await load());
    if (!a?.folder) throw new Error(tr('Собес хранится в папке вакансии: сначала отметьте отклик отправленным.', 'An interview is kept in the vacancy folder: mark the application as sent first.'));
    await saveMeetings([...(a.meetings ?? []), { id: `m-${Date.now().toString(36)}`, at: when, addedAt: new Date().toISOString() }]);
  };
  const target: Target = { id: ID, keys, folder: !!a?.folder, online: here, saved: a?.outcome };
  const links = vacancyLinks(a, v.url);
  // Its state, in the header: the outcome, else where it is now (the user's decision, 2026-12-05); the steps are in the timeline.
  const status = a ? (
    <>
      {!here && <span className="muted small">{tr(`По данным на ${fmtDate(v.statusAt, 'numeric')} и вашим отметкам после этого`, `As of ${fmtDate(v.statusAt, 'numeric')}, with your marks since then`)}:</span>}
      <span className="statuses">
        <StateOr v={state}><b className={a.status === 'applied' ? 'yes' : 'neutral'}>📨 {statusLabel(a.status, a.noFolder)}</b></StateOr>
        {state && stepDetail(state) && <span>{stepDetail(state)}</span>}
        {state && reachedLabel(state) && <span className="muted">{reachedLabel(state)}</span>}
        {a.manual && <span className="muted">✍ {tr('добавлен вручную', 'added by hand')}</span>}
      </span>
    </>
  ) : (
    <span className="statuses">
      <StateOr v={state} />
      <span className="muted">
        {here
          ? tr('Отклика нет: вакансию только анализировали.', 'No application: the vacancy was only analysed.')
          : tr('Об отклике ничего не известно: companion не дал данных.', 'Nothing is known about an application: the companion gave no data.')}
      </span>
    </span>
  );
  // The tools over the timeline (the user's decision, 2026-12-17: folded, one open at a time), each with why it is off.
  const noFolder = tr('Изменить данные вакансии и привязать контакты можно после «📄 Резюме», «Отклик отправлен» или привязки письма.', 'The vacancy’s data and contacts can be changed after “📄 Resume”, “Application sent” or linking a letter.');
  // Anew once sent («📨 Откликнулся» while it is open): never the sent mark's kind or time left in it. Without the companion
  // the event alone (a sent mark waits in the queue).
  const event: Tool[] = editable || a?.status !== 'applied'
    ? [{ key: 'event', label: `＋ ${tr('Событие', 'Event')}`, body: () => <AddEvent key={String(a?.status === 'applied')} sent={a?.status === 'applied'} interview={editable} now={!here} onAdd={addEvent} onClose={() => setTool(null)} /> }]
    : [];
  const tools: Tool[] = save
    ? [
        { key: 'note', label: `📝 ${tr('Заметка', 'Note')}`, body: () => <NewNote save={async (n) => (await save(n), setTool(null))} /> },
        ...event,
        {
          key: 'letters',
          label: `✉ ${tr('Письмо', 'Letter')}`,
          body: () => <LinkLetters id={ID} ids={[ID, ...(a?.sessionIds ?? [])]} company={v.company} onLinked={onLinked} />,
        },
        {
          key: 'edit',
          label: `✎ ${tr('Данные', 'Data')}`,
          title: tr('Компания и другие её названия, позиция, место, ссылки и текст вакансии; её e-mail, Telegram-контакты и чаты', 'The company and its other names, the position, location, links and text of the vacancy; its e-mail addresses, Telegram contacts and chats'),
          off: a?.folder ? undefined : noFolder,
          body: () => <EditVacancy id={ID} v={v} app={a!} onSaved={async (application) => (storeApplication(application), await load())} />,
        },
      ]
    : event;
  const open = tools.find((t) => t.key === tool && !t.off);
  return (
    <main className="vacancy-page">
      <header className="vp-head">
        <div className="vp-title">
          <h1>{v.title}</h1>
          <div className="muted">{[[v.company, ...(a?.companies ?? [])].join(', '), a?.location ?? v.analyses[0]?.result?.vacancy.location].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="vp-state">{status}</div>
      </header>
      <section className="vp-meta">
        <Links links={links} why={a?.pickedUrl ? 'user' : a?.mainUrl?.why} />
        {links[0] && <VacancyId key={links[0]} url={links[0]} text={[v.header, v.description].filter(Boolean).join('\n\n')} />}
        {a?.folder && !a.noFolder && <div className="small"><span className="muted">{tr('Папка', 'Folder')}:</span> <CopyPath path={a.folder} /></div>}
        {!!a?.emails?.length && (
          <div className="small">
            <span className="muted">{tr('Адреса', 'E-mail addresses')}:</span>{' '}
            {a.emails.map(({ address }, i) => (
              <span key={address}>
                {i > 0 && ', '}
                <a href={gmailUrl(own, `search/${encodeURIComponent(address)}`)} target="_blank" rel="noreferrer" title={tr('Найти переписку в Gmail', 'Find the letters in Gmail')}>{address}</a>
              </span>
            ))}
          </div>
        )}
      </section>
      {/* At the top, as in the Hirify window (the user's decision, 2026-12-03); in three groups (2026-12-17). */}
      <Marks v={v} state={state} target={target} onChange={(application) => (setV({ ...v, application }), here && void load())} reload={() => void load()} setMarkTo={setMarkTo}
        join={here && !hold.held ? <JoinVacancy id={ID} ids={vacancyIds} names={{ company: v.company, companies: a?.companies }} short onJoined={async (application) => (storeApplication(application), await load())} /> : null} />
      {DECIDE && (
        <DecisionBar id={ID} ids={vacancyIds} urls={markLinks(v)} names={{ company: v.company, companies: a?.companies }} online={here} onApp={() => void load()} hold={hold} />
      )}
      {DECIDE && hold.free && <div className="banner small">{tr('Ответ есть: эту вкладку можно закрыть.', 'Answered: this tab can be closed.')}</div>}
      {error && (!offline || off) && <ErrorBanner message={error} />}
      {problems.map((p) => <div key={p} className="banner warn small"><MailError text={p} /></div>)}
      {editable && a?.mail?.some((m) => m.meeting?.unsure) && (
        <div className="banner warn small">⚠ {tr('Не всё, что письма говорят о собесах, понятно: проверьте строки с ⚠ в хронологии, поправьте ✎ или ✕ или нажмите «✓ проверено».', 'Not all the letters say of interviews is clear: check the rows with ⚠ in the timeline, correct them with ✎ or ✕, or press “✓ checked”.')}</div>
      )}
      {v.questions?.map((q) => <section key={`${q.id} ${q.linked}`} className="mail"><Question q={q} onAnswer={(r) => void onLinked(r)} /></section>)}
      <div className="vp-cols">
      <aside className="vp-side">
      {main?.result?.score && <FeedbackAbout.Provider value={about}><ScoreSummary score={main.result.score} failed={main.template !== 'not_mine' && failedFilters(main.result).length > 0} /></FeedbackAbout.Provider>}
      <h3>{tr('Ход дела', 'What happened')}</h3>
      {tools.length > 0 && (
        <div className="vp-tools">
          {tools.map((t) => (
            <button key={t.key} className={t === open ? 'active' : ''} aria-pressed={t === open} disabled={!!t.off} title={t.off ?? t.title} onClick={() => setTool(tool === t.key ? null : t.key)}>
              {t.label}
            </button>
          ))}
        </div>
      )}
      {tools.filter((t) => t === open || (t.key === 'note' && noteKept)).map((t) => <div key={t.key} className="vp-tool" hidden={t !== open}>{t.body()}</div>)}
      {!save && <div className="muted small">{tr('Добавлять заметки и привязывать письма можно, когда работает companion.', 'Notes and letters can be added when the companion is running.')}</div>}
      <TelegramState {...telegram} />
      {/* A detailed job description comes attached now and then, to be found at once (the user's request, 2027-01-01). */}
      {received.length > 0 && (
        <div className="small">
          📎 {tr('Прислали', 'Files received')}:{' '}
          {received.map(({ m, f }, i) => (
            <span key={`${m.id} ${f}`} title={`${fmtDate(m.date, 'numeric')}, ${m.from}: ${tr('открыть письмо в Gmail', 'open the letter in Gmail')}`}>{i > 0 && ', '}<GmailLink m={m}>{f}</GmailLink></span>
          ))}
        </div>
      )}
      <ol className="timeline">
        {events.map((e) => (
          <li key={`${e.kind} ${'letter' in e ? e.letter.id : 'note' in e ? e.note.id : 'turn' in e ? `${e.analysis.id} ${e.turn.at}` : 'analysis' in e ? e.analysis.id : 'message' in e ? `${e.thread.chatId} ${e.message.id}` : 'meeting' in e ? (e.meeting.hand ?? e.meeting.letterIds.join(' ')) : ''}`} className={e.kind}>
            <time className="muted small" dateTime={e.at}>{fmtDate(e.at, 'numeric')}</time>
            {e.kind === 'letter' ? (
              <Letter letter={e.letter} saved={v.letters?.[e.letter.id]} open={e === newest} here={here}>
                {here && <Unlink id={ID} threadId={e.letter.threadId} letters={a!.mail!.filter((m) => m.threadId === e.letter.threadId).length} onLinked={onLinked} />}
                {/* Without a saved text the letter's line has its ⚠ already. */}
                {e.letter.meeting?.unsure && v.letters?.[e.letter.id] && <span className="small" title={UNSURE_HINT()}>⚠ {tr('собес в письме неясен', 'the interview in the letter is not clear')}</span>}
                {editable && e.letter.meeting?.unsure && <Checked onClick={() => letterFacts([e.letter.id], { checked: true })} />}
                {/* A cancellation has no row of its own (nor an unclear letter's interview): what the letter says of an interview is taken away here. */}
                {editable && (e.letter.meeting?.unsure || e.letter.meeting?.cancelled) && (
                  <EventTools at={e.letter.date} failed="letter not changed" removeTitle={e.letter.meeting?.cancelled ? tr('Убрать отмену: отменённый собес вернётся, письмо останется', 'Take the cancellation away: the interview comes back, the letter stays') : tr('Убрать собес из письма: само письмо останется', 'Take the interview out of the letter: the letter stays')} onRemove={() => letterFacts([e.letter.id], { meeting: null })} />
                )}
                {editable && writerOf(e.letter) !== 'me' && (
                  <AsksToggle asks={asksOf(e.letter)} onChange={(asks) => letterFacts([e.letter.id], { asks })} />
                )}
              </Letter>
            ) : e.kind === 'meeting' ? (
              <div>
                <b className="yes">
                  {e.meeting.letterIds.length ? (
                    <a href="#" title={tr('Показать письмо, где это сказано', 'Show the letter that says it')} onClick={(ev) => (ev.preventDefault(), showLetter(e.meeting.letterIds.at(-1)!))}>{meetingEvent(e.meeting)}</a>
                  ) : (
                    `${meetingEvent(e.meeting)} ✍`
                  )}
                </b>
                {e.meeting.unsure && <span title={UNSURE_HINT()}> ⚠</span>}
                {meetingTools(e.meeting)}
                {editable && e.meeting.unsure && <Checked onClick={() => letterFacts(e.meeting.letterIds, { checked: true })} />}
              </div>
            ) : e.kind === 'telegram' ? (
              <TelegramItem message={e.message} thread={e.thread} />
            ) : e.kind === 'chat' ? (
              <ChatTurn turn={e.turn} chatId={e.analysis.clientId ?? e.analysis.id} last={e.last} />
            ) : e.kind === 'note' ? (
              <SavedNote note={e.note} save={save} />
            ) : e.kind === 'analysis' ? (
              e.analysis === main ? (
                // Its report is with the vacancy's text, its buttons at the top.
                <div>
                  <b className="q"><AnalysisLink id={e.analysis.id} here={here} /></b> {/* Not an anchor: the address, which a tab asking for an outcome reopens, stays without a hash. */}
                  <button className="linklike small" onClick={() => document.getElementById('analysis')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{tr('показать отчёт', 'show the report')}</button>
                </div>
              ) : (
                <details>
                  <summary>
                    <b className="q"><AnalysisLink id={e.analysis.id} here={here} /></b>
                  </summary>
                  <AnalysisButtons analysis={e.analysis} here={here} />
                  <Report text={e.analysis.report} />
                </details>
              )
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
                  {/* Without the companion a mark is taken back through the queue; its date needs the companion. */}
                  {!!a && (editable || !here) && (e.kind === 'applied' || e.kind === 'interview' || e.kind === 'rejected') && (
                    <EventTools at={e.at} past failed={`${e.kind} mark not changed`} onSave={editable ? (when) => markOn(e.kind as Mark['kind'], when) : undefined} onRemove={() => setMarkTo(e.kind as Mark['kind'], false)} />
                  )}
                  {here && e.kind === 'outcome' && (
                    <EventTools at={e.at} failed="outcome not changed" onRemove={async () => {
                      // Null: it was kept in the browser (no folder, or the companion off).
                      const app = await saveOutcome(target, e.outcome, false);
                      await (app ? changed(app) : load());
                    }} />
                  )}
                </div>
                {'resume' in e && e.resume && v.resume && <Changes resume={v.resume} here={here && !!a?.cvFile} ready={!!a?.readyAt} wordLink={a?.cvWordLink} />}
              </>
            )}
          </li>
        ))}
      </ol>
      {/* Copied but neither ready nor sent: no event to show the changes at. */}
      {v.resume && !events.some((e) => 'resume' in e && e.resume) && <Changes resume={v.resume} here={here && !!a?.cvFile} ready={!!a?.readyAt} wordLink={a?.cvWordLink} />}
      </aside>
      <div className="vp-main">
        {main && (
          <section className="vp-analysis" id="analysis">
            <h3><AnalysisLink id={main.id} here={here} /> <span className="when">{fmtDate(main.createdAt, 'numeric')}</span></h3>
            {/* As in the side panel (the user's request, 2026-12-17); an older companion sends the report alone. */}
            {main.result ? (
              <FeedbackAbout.Provider value={about}>
                <Answers r={main.result} />
                <h3>{tr('Что они ищут', 'What they look for')}</h3>
                <Disputable field="looking_for"><div className="text">{main.result.looking_for}</div></Disputable>
              </FeedbackAbout.Provider>
            ) : (
              <Report text={main.report} />
            )}
          </section>
        )}
        {/* Kept by the companion; changed with «✎ Данные». */}
        <h3>{tr('Вакансия', 'Vacancy')}</h3>
        {v.header && <div className="text head">{v.header}</div>}
        {v.description ? <div className="text">{v.description}</div> : <div className="muted">{tr('Текста вакансии нет.', 'There is no text of the vacancy.')}</div>}
      </div>
      </div>
    </main>
  );
}

const AnalysisLink = ({ id, here }: { id: string; here: boolean }) => (
  <OpenLink id={id} here={here} what="analysis" title={tr('Открыть папку анализа', 'Open the folder of the analysis')}>🔎 {tr('Анализ', 'Analysis')}</OpenLink>
);

/** A tool over the timeline: `off` says why it cannot be used now. */
type Tool = { key: string; label: string; title?: string; off?: string; body: () => ReactNode };

/** The report's only markup: **the answer**. */
const Report = ({ text }: { text: string }) => <div className="text report">{text.split('**').map((t, i) => (i % 2 ? <b key={i}>{t}</b> : t))}</div>;

/** Every page of the vacancy (they may be gone), the main one first, larger, with why it is the main one. */
function Links({ links, why }: { links: string[]; why?: MainUrl['why'] | 'user' }) {
  const [main, ...rest] = links;
  if (!main) return null;
  const note = why === 'original' ? tr('оригинал вакансии', 'the original posting') : why === 'user' ? tr('выбрана вами', 'picked by you') : why === 'applied' ? tr('с неё отправлен отклик', 'the application was sent from it') : '';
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

/** Takes the flag "not clear" away: the user looked and it is right. */
function Checked({ onClick }: { onClick: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  return (
    <span className="small">
      {' '}<button className="linklike" disabled={busy} onClick={() => void run('letter not changed', onClick)}>✓ {tr('проверено', 'checked')}</button>
      {error && <span className="error-text"> {error}</span>}
    </span>
  );
}

/** Ahead, past, or a last day; a past time is taken to be held: a letter about a missed one would move or cancel it. */
const meetingEvent = ({ time: at, by, held }: Meeting): string =>
  held ? `🎤 ${tr('собес прошёл', 'interview held')}${at ? ` (${meetingTime(at)})` : ''}`
  : meetingEnd(at) >= Date.now() ? meetingLabel({ at, by })
  : by ? `🗓 ${tr('собес: срок был до', 'interview: the last day was')} ${meetingTime(at)}`
  : `🎤 ${tr('собес был', 'interview was')} ${meetingTime(at)}`;

const eventLabel = (kind: 'interview' | 'rejected' | 'applied' | 'ready' | 'folder'): string =>
  kind === 'folder'
    ? `📁 ${tr('создана папка вакансии', 'vacancy folder created')}`
    : kind === 'applied' || kind === 'ready'
      ? `${kind === 'applied' ? '📨' : '📄'} ${statusLabel(kind)}`
      : mailKindLabel(kind);

/** The same marks as in the panel and in History: a click sets one or takes it back. */
const OPEN_OUTCOMES: UserOutcome[] = ['duplicate', 'notMine', 'gone', 'broken'];
const SENT_OUTCOMES: UserOutcome[] = ['gone', 'withdrawn', 'offer'];

/** `target.keys`: the vacancy's addresses and analyses, any of which may carry the user's outcome; `state`: its row (lib/dashboard.ts). */
/**
 * The buttons at the top, in three groups (the user's decision, 2026-12-17): the next step, what opens elsewhere
 * (quiet links), and the vacancy's outcome (one at a time, to the right; `join`: «🔗 Та же, что…» among them).
 */
function Marks({ v, state, target, onChange, reload, setMarkTo, join }: { v: SavedVacancy; state: Vacancy | null | undefined; target: Target; onChange: (a: Application) => void; reload: () => void; setMarkTo: (kind: Mark['kind'], value: boolean) => Promise<void>; join: ReactNode }) {
  const app = v.application;
  const { keys, online: here } = target;
  // The folder's at once; the browser's, when newer, once read.
  const [last, setOutcome] = useState<UserOutcome | undefined>(app?.outcome?.kind);
  // Not one its row says is over ("Taken down", then applied after all: `outcomeNow` in shared/marks.ts).
  const outcome = state && state.userOutcome?.kind === last && state.resolution !== last ? undefined : last;
  const key = keys.join(' ');
  // Set elsewhere too (the outcomes above, the dashboard): read again.
  const marksChanged = useDataTick();
  useEffect(() => {
    void userMarks().then((m) => {
      // The newer of the browser's and the folder's.
      const mine = outcomeOf(m, keys);
      const saved = app?.outcome;
      setOutcome((mine && (!saved || mine.at > saved.at) ? mine : saved)?.kind);
    }, (e) => void logProblem('vacancy marks not read', e, { sessionId: ID }));
  }, [key, marksChanged, app?.outcome?.at]);
  const outcomeAction = useAction(ID);
  const turnAction = useAction(ID);
  // The user's own last word on it (a mark set or taken back) is the application's status, as for the companion (sentByProof): the
  // row may lag behind it (not read again, an old background), and a mark taken back must show the button again.
  const sent = app?.status === 'applied' || (!app?.appliedChangedAt && !!state?.sent);
  const rejected = !!app && refusedNow(app);
  // Whose move: two switches by hand while sent and open (the user's decisions, 2026-12-07); kept in the folder.
  const waits = { them: state?.turn === 'them' || state?.turn === 'both', me: state?.turn === 'me' || state?.turn === 'both' };
  const saveTurn = (turn: { kind: Turn; at: string } | null) =>
    turnAction.run('turn not changed', async () => {
      const { application } = await setOutcomeIn(await loadSettings(), ID, { turn });
      await storeApplication(application);
      onChange(application);
    });
  const flip = (side: 'them' | 'me') => {
    const next = { ...waits, [side]: !waits[side] };
    void saveTurn({ kind: next.them && next.me ? 'both' : next.them ? 'them' : next.me ? 'me' : 'meeting', at: new Date().toISOString() });
  };
  const [main] = v.analyses;
  const links = vacancyLinks(app, v.url);
  const isPage = (u: string) => !hirifySlug(u) && !isNoPosting(u);
  const hirifyUrl = links.find((u) => hirifySlug(u));
  // "Open the original" with the analysis made from Hirify's page, while no other page of the vacancy is known and its
  // original was not found: then the original is known, and a reveal would be spent for nothing.
  const fromHirify = v.analyses.find((x) => x.url && hirifySlug(x.url));
  const original = fromHirify && !fromHirify.sourceFound && v.analyses.every((x) => x.url && !isPage(x.url)) && !links.some(isPage) && app?.status !== 'applied';
  // The page to apply on, once known (the user's decision, 2026-12-18): its first link that is one (the main one first), opened
  // in a new tab with its panel, where its form is read and filled in (lib/form-prep.ts prepareInTab). No reveal is spent. Both buttons, 📄 and 📨 stay
  // after an outcome without applying: the user may apply at any stage (their decision, 2026-12-28).
  const applyAt = !original && !sent ? links.find(isPage) : undefined;
  return (
    <div className="vp-actions">
      <div className="group next">
        {(!app?.folder || (app.noFolder && !sent)) && main && here && (
          <MarkButton
            id={ID}
            failed="resume not prepared"
            on={false}
            className={original ? '' : 'primary'}
            label={`📄 ${tr('Резюме', 'Resume')}`}
            title={tr('Создать папку вакансии, подготовить резюме под неё и открыть в Word', 'Create the vacancy folder, tailor the resume to it and open it in Word')}
            toggle={async () => {
              await prepareCv(await loadSettings(), ID);
              reload();
            }}
          />
        )}
        {original && (
          <HirifyOriginal
            d={{ sessionId: fromHirify.id, clientId: fromHirify.clientId, result: { vacancy: { title: app?.title || v.title } } }}
            page={{ url: fromHirify.url!, pageTitle: v.title, title: v.title, company: v.company, header: v.header, description: v.description, source: 'hirify' }}
            inRow
          />
        )}
        {applyAt && (
          <button
            title={tr(`Открыть страницу подачи (${hostOf(applyAt)}) в новой вкладке`, `Open the page to apply on (${hostOf(applyAt)}) in a new tab`)}
            onClick={() => {
              // Its form is read in that tab and answered for this analysis (the page's own, else the first with an address not kept apart).
              const mine = ON_PHONE ? [] : v.analyses.filter((x) => x.url && !x.apart);
              const by = mine.find((x) => sameLink(x.url!, applyAt)) ?? mine[0];
              if (!by?.url) return void window.open(applyAt, '_blank', 'noopener');
              void openApplyTab(applyAt, by.id, by.url).then((tabId) => prepareFormIn(tabId, applyAt, by.id), (e) => logProblem('apply tab not opened', e, { sessionId: ID }));
            }}
          >
            ↗ {tr('Откликнуться', 'Apply')}
          </button>
        )}
        {/* The user's decision, 2026-12-17: the sent mark as a button too, until it is set; its date and ✕ in the timeline. */}
        {!sent && main && (
          <MarkButton
            id={ID}
            failed="sent mark not set"
            on={false}
            className="next-step"
            label={`📨 ${tr('Откликнулся', 'Applied')}`}
            title={tr('Отклик отправлен: отметить сейчас (другую дату — «＋ Событие» над хронологией)', 'Application sent: mark it now (another date: “＋ Event” over the timeline)')}
            toggle={() => setMarkTo('applied', true)}
          />
        )}
        {sent && !state?.outcome && app?.folder && here && (['them', 'me'] as const).map((side) => (
          <button
            key={side}
            className={waits[side] ? 'active' : ''}
            aria-pressed={waits[side]}
            disabled={turnAction.busy}
            title={tr('Включить или выключить вручную: до следующего письма (кроме автоматического, которое ничего не просит) или события. Оба выключены: ждём собеса; оба включены: ждём друг друга', 'Switch it on or off by hand: until the next letter (but an automatic one that asks for nothing) or event. Both off: waiting for the interview; both on: waiting for each other')}
            onClick={() => flip(side)}
          >
            {waits[side] ? turnLabel(side).replace(/^\S+/, '✓') : turnLabel(side)}
          </button>
        ))}
        {state?.turnByHand && here && (
          <button className="linklike small" disabled={turnAction.busy} title={tr('Снять ручную отметку: решат письма и события', 'Take the hand mark back: the letters and events decide')} onClick={() => void saveTurn(null)}>
            ↺ {tr('по письмам', 'by the letters')}
          </button>
        )}
        {turnAction.error && <span className="no">⚠ {turnAction.error}</span>}
      </div>
      <div className="group open">
        {app?.folder && !app.noFolder && here && !ON_PHONE && (
          <MarkButton id={ID} failed="vacancy folder not opened" on={false} label={`📂 ${tr('Папка', 'Folder')}`} title={tr('Открыть папку вакансии с резюме', 'Open the vacancy folder with the resume')} toggle={async () => void (await openFolder(await loadSettings(), ID))} />
        )}
        {hirifyUrl && <HirifySite url={hirifyUrl} />}
        {main && here && <ContinueButton id={main.id} />}
        {main && <ChatButton id={main.clientId ?? main.id} />}
      </div>
      <div className="group outcome" role="group" aria-label={tr('Итог', 'Outcome')}>
        <span className="muted small">{tr('Итог', 'Outcome')}:</span>
        {app && (
          <MarkButton
            id={ID}
            failed="rejected mark not changed"
            on={rejected}
            className={rejected ? 'active' : ''}
            label={`${rejected ? '✓' : '❌'} ${tr('Отказ', 'Rejected')}`}
            title={rejected ? tr('Снять отметку', 'Take the mark back') : tr('Компания отказала', 'The company said no')}
            toggle={() => setMarkTo('rejected', !rejected)}
          />
        )}
        {(sent ? SENT_OUTCOMES : OPEN_OUTCOMES).map((kind) => (
          <button
            key={kind}
            className={outcome === kind ? 'active' : ''}
            aria-pressed={outcome === kind}
            title={outcome === kind ? tr('Снять отметку', 'Take the mark back') : OUTCOME[kind].hint()}
            disabled={outcomeAction.busy}
            onClick={() =>
              outcomeAction.run('outcome not changed', async () => {
                const changed = await saveOutcome(target, kind, outcome !== kind);
                setOutcome(outcome === kind ? undefined : kind);
                if (changed) onChange(changed);
              })
            }
          >
            {outcome === kind ? '✓' : OUTCOME[kind].icon} {OUTCOME[kind].label()}
          </button>
        ))}
        {join}
        {outcomeAction.error && <span className="no">⚠ {outcomeAction.error}</span>}
      </div>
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
function OpenLink({ id, here, what, title, children }: OpenTarget & { id: string; here: boolean; title: string; children: ReactNode }) {
  const { busy, error, run } = useAction(id);
  if (!here || ON_PHONE) return <>{children}</>; // Explorer, Word, Notepad: the laptop's
  return (
    <>
      <a
        href="#"
        title={title}
        aria-disabled={busy}
        onClick={(e) => {
          e.preventDefault(); // also keeps a <details> as it is
          // One at a time: PowerShell takes a second or two.
          void run(`not opened: ${what}`, async () => void (await openThing(await loadSettings(), id, { what })));
        }}
      >
        {children}
      </a>
      {busy && <> <span className="spinner-inline" role="status" /></>}
      {error && <span className="muted small"> {error}</span>}
    </>
  );
}

/** On the phone: the resume's files to download, as Word and Explorer give them on the laptop (docs/mobile.md). */
function CvFiles({ ready, wordLink }: { ready: boolean; wordLink?: string }) {
  const { busy, error, run } = useAction(ID);
  const get = (kind: 'docx' | 'pdf') => void run(`resume not downloaded: ${kind}`, async () => downloadCv(await loadSettings(), ID, kind));
  return (
    <div className="row small">
      <button disabled={busy} onClick={() => get('docx')}>⬇ {tr('Резюме', 'Resume')} .docx</button>
      {ready && <button disabled={busy} onClick={() => get('pdf')}>⬇ PDF</button>}
      {wordLink ? (
        <a href={wordLink} target="_blank" rel="noopener">📝 {tr('Открыть в Word', 'Open in Word')}</a>
      ) : (
        // The page reads the vacancy again: the copy is not accepted any more.
        <CvUpload id={ID} onDone={() => location.reload()} />
      )}
      {error && <span className="muted"> {error}</span>}
    </div>
  );
}

function Changes({ resume, here, ready, wordLink }: { resume: NonNullable<SavedVacancy['resume']>; here: boolean; ready: boolean; wordLink?: string }) {
  return (
    <>
      <ResumeChanges resume={resume} />
      {here && ON_PHONE && <CvFiles ready={ready} wordLink={wordLink} />}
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
          <span className="source">{fromHirifyBot(letter.id) ? '✈ Telegram · Hirify' : inTelegram(letter.id) ? '✈ Telegram' : '✉ Gmail'}</span> · <b>{mailKindLabel(letter.kind)}</b> · <GmailLink m={letter}>{letter.subject || letter.from}</GmailLink>
          <span className="muted small who">{letter.from}{saved.to && ` → ${saved.to}`}</span>
          {/* The companion has only their names: the files are in Gmail. */}
          {saved.files?.map((f) => <span key={f} className="small who" title={tr('Открыть письмо с вложением в Gmail', 'Open the letter with the attachment in Gmail')}>📎 <GmailLink m={letter}>{f}</GmailLink></span>)}
        </span>
      </summary>
      {here && <div className="row small">{children}</div>}
      <div className="text report">{saved.text}</div>
    </details>
  );
}

mount(<Vacancy />);
