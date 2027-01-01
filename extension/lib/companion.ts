import { MS_HEADER } from '../../shared/perf.ts';
import { timed } from './perf.ts';
import { type GmailStatus, needsGmail } from '../../shared/gmail.ts';
import type { FormReply } from '../../shared/form-prep.ts';
import { keepConfig, storedConfig } from './user-config.ts';
import type { SavedTurn } from '../../shared/chat.ts';
import type { CvTemplate, PostProcessed } from '../../shared/analysis.ts';
import type { Companies, CvDiff, SentBefore } from '../../shared/company.ts';
import { LANG_HEADER, type Lang, getLang, tr } from '../../shared/i18n.ts';
import type { EmailContact, HirifyApplication, HirifyQueue, EmailDraft, TelegramChatLink, TelegramContact, TelegramThread, TelegramLogin, TelegramSent, TelegramStatus, TextLink } from '../../shared/telegram.ts';
import type { LetterMeeting, MailAnswer, MailAudit, MailCheck, MailOffer, MailProgress, MailQuestion, MailQuestions, MailRef, MailSearch, MailThread, SavedLetter, VacancyEmail } from '../../shared/mail.ts';
import type { ManualAdded, ManualApplication, ManualChoice, VacancyEdit } from '../../shared/manual.ts';
import type { ApplicationStatus, HandMeeting, Mark, Markable, Outcome, Turn } from '../../shared/marks.ts';
import type { Note } from '../../shared/notes.ts';
import type { OpenTarget } from '../../shared/open.ts';
import type { RepeatBy, SeenMatch } from '../../shared/match.ts';
import { withLog } from '../../shared/problems.ts';
import { logProblem, withDetails } from './problems.ts';
import { ON_PHONE } from './platform.ts';
import type { PageCapture } from './extract.ts';
import type { Settings } from './settings.ts';
import type { SourceResult, WebSearch, WebVacancy } from '../../shared/source.ts';
import type { MainUrl } from '../../shared/urls.ts';
import type { UrlIdReply } from '../../shared/url-id.ts';
import type { AheadStatus, HirifyDecisions, HirifyProfile, Prepared } from '../../shared/hirify.ts';
import type { Feedback } from '../../shared/feedback.ts';

/** The ids an analysis is known by: its session's (`sessionId` of an answer, `id` of a saved one), and the browser's before the companion gave it one. */
export const analysisIds = (d: { clientId?: string } & ({ sessionId: string } | { id: string })): string[] =>
  ['sessionId' in d ? d.sessionId : d.id, d.clientId ?? ''].filter(Boolean);

export interface AnalyzeResponse extends PostProcessed {
  sessionId: string;
  sessionPath: string;
  model: string;
  report: string;
  /** An analysis made in the browser keeps it when the companion gives it a session id. */
  clientId?: string;
  /** Master resume file name for the suggested template (empty if masterCV folder is missing). */
  cvFile: string;
  /** True when the vacancy was analysed before and this is that earlier result (no new LLM call). */
  cached: boolean;
  cachedAt?: string;
  /** Of a repeat: how it was found (the same address, the text's similarity in %): how sure it is. */
  cachedBy?: RepeatBy;
  previous: Previous;
  /** Saved result of the original posting search for this session (null if not searched yet). */
  source: SourceResult | null;
  /** Another role on a saved analysis's address (a collision of ids): that address, which finds and marks nothing. */
  apart?: string;
}

export interface Application extends Markable, Companies {
  folder: string;
  /** The folder is not on the disk yet: made with the resume. */
  noFolder?: true;
  createdAt: string;
  company: string;
  /** By hand; without it, the analysis's. */
  location?: string;
  title: string;
  /** The position for the resume (the title is as in the vacancy). */
  position?: string;
  cvFile: string;
  /** Opens the copy for editing in Word on the phone: only when the root folder is in the personal OneDrive (docs/mobile.md). */
  cvWordLink?: string;
  /** The master the copy was made from, by its path in masterCV ("Director/CV_X.docx"; older: a bare name). */
  masterFile?: string;
  /** The user's own pick (⇄) over the model's. */
  chosenTemplate?: CvTemplate;
  sessionIds: string[];
  mail?: MailRef[];
  emails?: VacancyEmail[];
  /** The addresses of its pages. */
  urls?: string[];
  /** The one shown everywhere; older copies and a waiting "sent" mark have none (then the first of `urls`). */
  mainUrl?: MainUrl;
  /** One of `urls` the user picked over it. */
  pickedUrl?: string;
  /** The analysis the resume was made from. */
  cvSessionId?: string;
  notes?: Note[];
  /** Added by hand: its own id, which is no analysis's. */
  manual?: string;
  /** A new application to a vacancy applied to before (companion/src/again.ts). */
  again?: true;
  /** The application sent in Telegram. */
  telegram?: { sent?: TelegramSent[]; contacts?: string[]; removed?: string[]; chats?: TelegramChatLink[] };
}

export interface Previous {
  /** Earlier analyses of the same vacancy (all of them, matches is capped). */
  sameCount: number;
  matches: SeenMatch[];
  application: Application | null;
  /** Other applications sent to the same company, or for this vacancy from another folder; the newest first. */
  sent: SentBefore[];
}

export interface SessionMeta {
  id: string;
  createdAt: string;
  url: string;
  title: string;
  company: string;
  status: 'ok' | 'error';
  template?: string;
  provider?: string;
  /** Name of the vacancy folder (rows of the same vacancy share it), null without one. */
  application: string | null;
  /** That folder is not on the disk yet: made with the resume. */
  noFolder?: true;
  applicationStatus: ApplicationStatus | null;
  /** When they were invited to an interview, or refused: the user's click or the letter's date (null: not marked). */
  interviewAt: string | null;
  rejectedAt: string | null;
  /** The letters of the vacancy. */
  mail?: MailRef[];
  /** USD of this analysis and its original posting search; null when unknown. */
  costUsd: number | null;
  /** USD of every analysis of the vacancy (its application), null without one. */
  applicationCostUsd: number | null;
  /** Set when the analysis was made in the extension. */
  clientId?: string;
  /** Not saved by the companion yet: there is only what the extension knows. */
  queued?: boolean;
}

/** The history as the companion has it. */
export interface HistoryData {
  rows: SessionMeta[];
  applications: Application[];
  /** Of analyses without a vacancy folder, by their ids. */
  notes?: Record<string, Note[]>;
  /** Of every analysis (the rows are only the newest); an older copy has none. */
  costs?: CostRow[];
}

/** What an analysis cost, with its search and chat; null: unknown. `approx`: claude -p's own estimate. */
export interface CostRow { id: string; costUsd: number | null; approx?: true }

/** The companion is not running (as opposed to its answer with an error), or its answer was lost on the way. */
export class CompanionOffline extends Error {
  readonly expected = true; // for the log of problems
}

/** The logs' own: they would log themselves again and again. */
const LOGS = ['/problems', '/perf'];
/** Not in the log of times: a new build is asked for by every page each minute, with the companion off too. */
const UNTIMED = [...LOGS, '/extension/next'];

/** For the log: the same for every session, whose id is kept apart. */
function routeOf(path: string): { route: string; sessionId?: string } {
  const id = path.match(/^\/sessions\/([^/]+)/)?.[1];
  return id ? { route: path.replace(id, ':id'), sessionId: decodeURIComponent(id) } : { route: path };
}

/** The companion answered with an error. Its text can quote the model: the log gets the route and the session only. */
export function companionError(path: string, status: number, data: { error?: string; sessionId?: string } | null): Error {
  const { route, sessionId } = routeOf(path);
  return withDetails(withLog(new Error(data?.error ?? `${tr('Ошибка', 'Error')} ${status}`), `the companion's error: ${route}`), { status, sessionId: data?.sessionId ?? sessionId, ...(needsGmail(data?.error ?? '') && { expected: true }) });
}

/**
 * The companion is there, but gave no answer in time, or one that cannot be read. The caller goes on as when it is
 * off; here it is logged as a problem. Not for the logs' own.
 */
async function logNoAnswer(path: string, e: unknown): Promise<void> {
  if (LOGS.includes(path)) return;
  const { route, sessionId } = routeOf(path);
  const name = e instanceof Error ? e.name : 'empty';
  await logProblem('no answer from the companion', withLog(new Error(), `${route}: ${name === 'TimeoutError' ? 'not in time' : `unreadable (${name})`}`), { sessionId });
}

const urlOf = (s: Settings, path: string) => s.companionUrl.replace(/\/$/, '') + path;

/** How long a page waits for a companion that is off before it says so: Ubuntu may be only starting. */
export const WAIT_MS = 30_000;

/**
 * On the phone, why the laptop did not answer (docs/mobile.md): without Tailscale the tailnet's name is not found, and
 * that fails at once; a laptop asleep or off is silent; a companion that is off, `tailscale serve` answers with 502.
 */
type PhoneCause = 'tailscale' | 'laptop' | 'companion';
let phoneCause: PhoneCause = 'laptop';
const FAST_MS = 2500;
const failedAfter = (start: number): PhoneCause => (phoneCause = Date.now() - start < FAST_MS ? 'tailscale' : 'laptop');

/** Asks /health every second until it answers (true: whatever the answer), at most `ms` and while `go` says so. */
export async function companionUp(s: Settings, ms = WAIT_MS, go = () => true): Promise<boolean> {
  const until = Date.now() + ms;
  while (go()) {
    const start = Date.now();
    const up = await fetch(urlOf(s, '/health'), { signal: AbortSignal.timeout(5000) }).then(
      (r) => {
        if (!(ON_PHONE && r.status === 502)) return true;
        phoneCause = 'companion';
        return false;
      },
      () => (failedAfter(start), false),
    );
    if (up) return true;
    if (Date.now() + 1000 > until) return false;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

/** A page waits for the companion; the background goes on without it. */
const inPage = () => typeof document !== 'undefined';

/**
 * Throws the companion's error, or CompanionOffline when it is not running or its answer did not come (in time, or
 * whole: logged here). Without a timeout by default: claude -p takes minutes.
 * `wait`: first until the companion runs (`companionUp`); never by sending the request again, which could do it twice.
 */
export function request<T>(s: Settings, path: string, body?: unknown, lang: Lang = getLang(), timeoutMs?: number, wait = inPage()): Promise<T> {
  const go = (parts: Record<string, number>) => send<T>(s, path, body, lang, timeoutMs, wait, parts);
  return UNTIMED.includes(path) ? go({}) : timed('request', routeOf(path).route, go);
}

/** `parts`, for the log of times: waiting for the companion to run, its own work; the rest is the way there and back. */
async function send<T>(s: Settings, path: string, body: unknown, lang: Lang, timeoutMs: number | undefined, wait: boolean, parts: Record<string, number>): Promise<T> {
  const offline = () =>
    new CompanionOffline(
      ON_PHONE
        ? phoneOffline()
        : tr(
            `Нет связи с companion на ${s.companionUrl}. Запустите его в WSL: cd ~/jobpanic/companion && npm start`,
            `No connection to the companion at ${s.companionUrl}. Start it in WSL: cd ~/jobpanic/companion && npm start`,
          ),
    );
  const noAnswer = async (e: unknown) => {
    await logNoAnswer(path, e);
    return withDetails(offline(), { logged: true });
  };
  const asked = performance.now();
  if (wait && !(await companionUp(s))) throw offline();
  if (wait) parts.start = performance.now() - asked;
  let res: Response;
  const start = Date.now();
  try {
    res = await fetch(urlOf(s, path), {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', [LANG_HEADER]: lang },
      // Some requests carry the whole settings: the Hirify key goes only with the settings kept by the companion (/settings).
      body: body ? JSON.stringify(body, (k, v) => (k === 'hirifyKey' && path !== '/settings' ? undefined : v)) : undefined,
      signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
    });
  } catch (e) {
    if ((e as Error).name === 'TimeoutError') throw await noAnswer(e);
    failedAfter(start);
    throw offline();
  }
  const its = res.headers?.get(MS_HEADER);
  if (its) parts.companion = Number(its);
  if (ON_PHONE && res.status === 502) {
    phoneCause = 'companion';
    throw offline();
  }
  let failure: unknown;
  const data = await res.json().catch((e) => ((failure = e), null));
  if (!res.ok) throw companionError(path, res.status, data);
  if (!data) throw await noAnswer(failure);
  return data;
}

/** The phone's "no connection", by its cause (the same words as web/static/sw.js, when the page itself does not load). */
const phoneOffline = (): string =>
  ({
    tailscale: tr(
      'Нет связи с компьютером: похоже, на телефоне выключен Tailscale (или нет интернета). Включите Tailscale и обновите страницу.',
      'No connection to the laptop: Tailscale seems to be off on the phone (or there is no internet). Turn Tailscale on and reload the page.',
    ),
    laptop: tr(
      'Компьютер не отвечает через Tailscale: он спит, выключен или без интернета.',
      'The laptop does not answer through Tailscale: it is asleep, off or without internet.',
    ),
    companion: tr(
      'Компьютер на связи, но companion не запущен. В WSL: systemctl --user restart jobpanic-companion',
      'The laptop is there, but the companion is not running. In WSL: systemctl --user restart jobpanic-companion',
    ),
  })[phoneCause];

/** Only the fields the companion needs to find its folders, and how Claude is called (Gmail, the chat in Claude); not the API key. */
export const folders = (s: Settings) => ({
  rootDir: s.rootDir, sessionsDir: s.sessionsDir, masterCvDir: s.masterCvDir, positionMinKeywords: s.positionMinKeywords, provider: s.provider,
});

const inSession = <T>(s: Settings, id: string, action: string, more: object = {}, timeoutMs?: number, wait?: boolean) =>
  request<T>(s, `/sessions/${encodeURIComponent(id)}/${action}`, { ...folders(s), ...more }, getLang(), timeoutMs, wait);

/** A call the API refused to the browser (`reason`), made by the companion; when it is off, the user sees why it is needed. */
export const insteadOfBrowser = <T>(reason: string | undefined, call: Promise<T>): Promise<T> =>
  call.catch((e) => {
    if (reason && e instanceof CompanionOffline) e.message = `${tr('API отказал браузеру', 'The API refused the browser')}: ${reason}. ${e.message}`;
    throw e;
  });

/** `since`: an analysis made before that is no repeat. */
export const analyze = (s: Settings, page: PageCapture, force = false, sourceOf?: string, since?: string, ahead?: boolean) =>
  request<AnalyzeResponse>(s, '/analyze', { page, settings: s, force, sourceOf, since, ahead });

/** A page of LinkedIn kept to tune its reading by (companion/src/pages.ts); without the companion it is not kept. */
export const keepPage = (s: Settings, name: string, url: string, html: string) =>
  request(s, '/pages', { name, html: `<!-- ${url} -->\n${html.slice(0, 3_000_000)}` }, undefined, undefined, false).catch(() => {}); // logged there
/** Step 3 of the search for the original posting, by the companion (it saves the search to the session). */
export const searchWebThere = (s: Settings, sessionId: string, vacancy: WebVacancy) =>
  request<Pick<WebSearch, 'candidates' | 'companyWebsite'>>(s, '/source/candidates', { settings: s, sessionId, vacancy });

/** The model's answers of a form prepared ahead, when the browser cannot ask it (claude -p, or the API refused the browser). */
export const answerFormThere = (s: Settings, system: string, user: string) =>
  request<FormReply>(s, '/forms/answer', { settings: s, system, user }, getLang(), 180_000, false);

/** «Неверно» beside the vacancy's id, through the companion (shared/url-id.ts). */
export const askUrlIdThere = (s: Settings, system: string, user: string) =>
  request<UrlIdReply>(s, '/url-id', { settings: s, system, user }, getLang(), 180_000, false);

export const continueSession = (s: Settings, id: string) =>
  inSession<{ how: string; sessionPath: string }>(s, id, 'continue', { target: s.continueTarget });

/** The approved resume's PDF for a form (base64), null before "Accept all changes" or without a folder. */
export const resumePdf = (s: Settings, id: string) => inSession<{ file: { name: string; data: string } | null }>(s, id, 'cv/pdf', {}, 30_000);

/** `template`: the user's choice instead of the answer to question 8. */
export const prepareCv = (s: Settings, id: string, template?: CvTemplate, again?: boolean) =>
  /** `sent`: the earlier application, which «Новый отклик» (`again`) took this analysis from. */
  inSession<{ created: boolean; file: string; note?: string; application: Application; sent?: Application }>(s, id, 'cv', { template, again });

export interface Health {
  /** The code the companion runs. */
  version?: { commit: string; dirty: boolean; startedAt: string };
}

export async function health(s: Settings): Promise<Health | null> {
  try {
    const r = await fetch(urlOf(s, '/health'), { signal: AbortSignal.timeout(5000) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

/** The copy edited in Word on the phone, back in the vacancy's folder (docs/mobile.md); `data` the file in base64. */
export const uploadCv = (s: Settings, id: string, data: string) =>
  inSession<{ application: Application }>(s, id, 'cv/upload', { data }, 60_000);

export const acceptCv = (s: Settings, id: string) =>
  inSession<{ accepted: number; pdf: boolean; shown: boolean; file: string; application: Application }>(s, id, 'cv/accept');

/** `when`: the date the user gave the event; none = now. `wait`: as in `request`. */
export const markNow = (s: Settings, id: string, kind: Mark['kind'], value: boolean, when?: string, wait?: boolean) =>
  inSession<{ application: Application }>(s, id, kind, { [kind]: value, ...(when && { when }) }, undefined, wait);
/** Corrects what the model read in these letters of the vacancy: whether they wait for an answer, the interview's time (null: none). */
export const setLetterFacts = (s: Settings, id: string, letters: string[], change: { asks?: boolean; meeting?: LetterMeeting | null; checked?: true }) =>
  inSession<{ application: Application }>(s, id, 'letters', { letters, ...change });

/**
 * Reads the new letters in Gmail (with Claude: minutes at first). `hirify`: the applications sent through Hirify (`hirifyApplications`), read in the browser with its key, which never goes to the companion.
 */
export const checkMail = (s: Settings, hirify: HirifyApplication[] = []) => request<MailCheck<Application>>(s, '/mail/check', { settings: s, sentOnSite: hirify });

/** How far the check is; null when that is not known. Asked every second, so no error is logged. */
export const mailProgress = (s: Settings): Promise<MailProgress | null> =>
  fetch(urlOf(s, '/mail/progress'), {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(folders(s)), signal: AbortSignal.timeout(5000),
  }).then(async (r) => (r.ok ? (await r.json()).progress : null)).catch(() => null);

export const answerMail = (s: Settings, id: string, yes: boolean) => request<MailAnswer<Application>>(s, '/mail/answer', { settings: s, id, yes });

export const mailQuestions = (s: Settings) => request<MailQuestions>(s, '/mail/questions', folders(s));
/** What was changed in outside services (Gmail) and what is linked where, for the dashboard's audit page. */
export const audit = (s: Settings) => request<MailAudit>(s, '/audit', folders(s));
/** By Claude, as all calls to Gmail: some seconds. */
export const searchMail = (s: Settings, query: string) => request<MailSearch>(s, '/mail/search', { settings: s, query });
/** Links a conversation to the vacancy of this analysis, whatever it was linked to, or takes it away. */
export const changeLink = (s: Settings, change: 'link' | 'unlink', id: string, threadId: string) =>
  request<MailAnswer<Application>>(s, `/mail/${change}`, { settings: s, id, threadId });

export const addManual = (s: Settings, application: ManualApplication, choice?: ManualChoice) =>
  request<ManualAdded<Application>>(s, '/manual', { settings: folders(s), application, choice });

/** An empty text deletes it. Returns all notes of the vacancy. */
export const saveNote = (s: Settings, id: string, note: Pick<Note, 'id' | 'text'>) =>
  inSession<{ notes: Note[]; application: Application | null }>(s, id, 'notes', { note });

/** The resume's copy (docx) or its PDF, saved by the browser: on the phone, where Word and Explorer are not (docs/mobile.md). */
export async function downloadCv(s: Settings, id: string, kind: 'docx' | 'pdf'): Promise<void> {
  const path = `/sessions/${encodeURIComponent(id)}/cv/file`;
  const r = await fetch(urlOf(s, path), {
    method: 'POST',
    headers: { 'content-type': 'application/json', [LANG_HEADER]: getLang() },
    body: JSON.stringify({ ...folders(s), kind }),
  }).catch(() => null);
  if (!r) throw new CompanionOffline(tr('Нет связи с companion.', 'No connection to the companion.'));
  if (!r.ok) throw companionError(path, r.status, await r.json().catch(() => null));
  const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? `resume.${kind}`);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await r.blob());
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

export const openFolder = (s: Settings, id: string) =>
  inSession<{ ok: true }>(s, id, 'open-folder');

/** Opens something of a vacancy on the computer. */
export const openThing = (s: Settings, id: string, target: OpenTarget) =>
  inSession<{ ok: true }>(s, id, 'open', target);

/** An analysis of a vacancy, for its page. */
export interface SavedAnalysis {
  id: string;
  clientId?: string;
  createdAt: string;
  /** The page it was made from (older companions: none). */
  url?: string;
  /** Kept apart (a collision of ids): its page, which is not the vacancy's address. */
  apart?: string;
  /** Its original posting was found (`source.json`). */
  sourceFound?: boolean;
  /** In the interface language. */
  report: string;
  /** Its answers, shown as in the side panel (older companions: none, the report then). */
  result?: AnalyzeResponse['result'];
  template?: AnalyzeResponse['template'];
  /** Its chat in the browser, as the companion saved it (chat.json); none from the browser's memory. */
  chat?: SavedTurn[];
}

/** Saved vacancy text: the application folder's, or an analysis's when that one is only a scrap. */
export interface SavedVacancy {
  company: string;
  title: string;
  url: string;
  header: string;
  description: string;
  /** All that were not deleted, the main one first: the one asked for, else the newest. */
  analyses: SavedAnalysis[];
  /** The texts of the letters by their ids; only the companion has them. */
  letters?: Record<string, SavedLetter>;
  /** The newest first. */
  notes: Note[];
  /** About its letters; only the companion has them. */
  questions?: MailQuestion[];
  application: Application | null;
  /** Telegram contacts linked by themselves: to apply to, in the vacancy's text or given by Hirify. */
  telegramAuto?: { username: string; why: 'vacancy' | 'hirify' }[];
  /** From the browser's memory (the companion did not give it): when the status was last known ('' = never). */
  statusAt?: string;
  /** Only the companion can compare it; none without an application. */
  resume?: CvDiff | { problem: string };
}

/** "The same vacancy as…" another one: the one without a folder joins the other's folder. */
export const joinVacancy = (s: Settings, id: string, other: string) =>
  inSession<{ application: Application }>(s, id, 'join', { other });

/** "Дубль" of a repeat: the page shown becomes an address of the vacancy analysed before (its folder; null: none yet). */
export const addAddress = (s: Settings, id: string, url: string) =>
  inSession<{ application: Application | null }>(s, id, 'address', { url });

/** Not waited for: its page shows the browser's copy meanwhile. */
export const savedVacancy = (s: Settings, id: string) =>
  inSession<SavedVacancy>(s, id, 'vacancy', {}, undefined, false);

/**
 * Telegram's login, kept by the companion (never in the browser): its state, one step of it, the end of the session.
 * Its time covers two of the companion's waits for Telegram (30 s each: the bridge's start, then an answer).
 */
const TELEGRAM_MS = 90_000;
export const telegramStatus = (s: Settings) => request<TelegramStatus>(s, '/telegram/status', {}, getLang(), TELEGRAM_MS);
export const telegramLogin = (s: Settings, login: TelegramLogin) => request<TelegramStatus>(s, '/telegram/login', { login }, getLang(), TELEGRAM_MS);
export const telegramLogout = (s: Settings) => request<TelegramStatus>(s, '/telegram/logout', {}, getLang(), TELEGRAM_MS);

/** The user's own access to Gmail with the provider `api`, kept by the companion: its state, the address of Google's login page, the end of it. */
export const gmailStatus = (s: Settings) => request<GmailStatus>(s, '/gmail/status', {}, getLang(), 15_000);
export const gmailLogin = (s: Settings, client: { clientId?: string; clientSecret?: string }) => request<{ url: string }>(s, '/gmail/login', client, getLang(), 15_000);
export const gmailLogout = (s: Settings) => request<GmailStatus>(s, '/gmail/logout', {}, getLang(), 30_000);

/** The vacancy's Telegram contacts (those in its text, with the kind of each chat when signed in), and those already sent to. */
export const telegramContacts = (s: Settings, id: string) =>
  inSession<{ contacts: TelegramContact[]; telegramError: string; sent: TelegramSent[]; caption: string; captionLink?: TextLink; emails: EmailContact[]; drafts: EmailDraft[]; letter: string; link: string }>(s, id, 'telegram', {}, TELEGRAM_MS);
/** The dashboard's 🗑: the vacancy's folder and every analysis of it move to <root>\\deleted. */
export const deleteVacancy = (s: Settings, ids: string[]) => request<{ to: string; folder: boolean; sessions: string[] }>(s, '/vacancy/delete', { ...folders(s), ids });
export const editVacancy = (s: Settings, id: string, edit: VacancyEdit) => inSession<{ application: Application }>(s, id, 'edit', { edit });
/** The latest messages of the vacancy's linked chats and contacts. */
export const telegramThreads = (s: Settings, id: string) => inSession<{ threads: TelegramThread[] }>(s, id, 'telegram/messages', {}, TELEGRAM_MS);
/** The latest messages with these contacts of the vacancy (usernames), for the "Send" button. */
export const telegramWith = (s: Settings, id: string, to: string[]) => inSession<{ threads: TelegramThread[] }>(s, id, 'telegram/with', { to }, TELEGRAM_MS);
/** Hirify's contacts of the analysis: its Telegram ones are linked to the vacancy by themselves. */
export const saveHirifyContacts = (s: Settings, id: string, revealed: { links: string[]; contacts: string[]; auto?: boolean }) => inSession<{ saved: boolean }>(s, id, 'hirify', revealed, undefined, false); // at once: its tab may close meanwhile
/** The cover letter in the vacancy's folder; `write`: the model writes it when there is none (slow); `language`: of the form it is for (ISO 639-1). */
export const coverLetter = (s: Settings, id: string, write: boolean, language?: string) => inSession<{ letter: string | null }>(s, id, 'cover', { write, language }, 180_000);
/** The cover letter of an application on Hirify itself, written by the model (slow: a call of Claude). */
export const hirifyCover = (s: Settings, id: string) => inSession<{ letter: string; profiles: HirifyProfile[]; template: string }>(s, id, 'hirify/cover', {}, 180_000);
/** Applies on Hirify with the letter the user read, from the profile they picked; journaled by the companion (it waits for Hirify 30 s itself). */
export const hirifyApply = (s: Settings, slug: string, letter: string, title: string, profileId: number) => request<{ at: string }>(s, '/hirify/apply', { ...folders(s), slug, letter, title, profileId }, getLang(), 45_000);
/** What the reveal gave for the analysis, as the companion keeps it (null: not revealed, or it did not get it). */
export const readHirifyReveal = (s: Settings, id: string) => inSession<{ revealed: { links: string[]; contacts: string[] } | null }>(s, id, 'hirify/read', {});

/** The queue of vacancies: the Hirify bot's messages not read yet. */
export const hirifyQueue = (s: Settings) => request<HirifyQueue>(s, '/hirify/queue', {}, getLang(), TELEGRAM_MS);
/** When the Hirify bot's vacancies came over the last days (only times; null without Telegram). */
export const hirifyArrivals = (s: Settings, days: number) => request<{ at: string[] | null }>(s, '/hirify/arrivals', { days }, getLang(), TELEGRAM_MS);
/** A vacancy of the queue gone through: its message, with those before it, marked read in the bot's chat. */
export const markHirifyRead = (s: Settings, messageId: number, title: string) => request<{ read: true }>(s, '/hirify/read', { ...folders(s), messageId, title }, getLang(), TELEGRAM_MS);
/** The newer of the disk's configuration and the browser's (as the sync), kept in the browser: the companion off, nothing changes. */
export const configFromCompanion = async (s: Settings) => {
  const mine = await storedConfig();
  return keepConfig(await request<unknown>(s, '/config', { settings: folders(s), ...(mine && { config: mine }) }, getLang(), 5_000, false));
};
/** The settings, kept by the companion for the work it does by itself (the Hirify queue prepared ahead), the Hirify key too. */
export const pushSettings = (s: Settings) => request<{ saved: boolean }>(s, '/settings', { settings: s }, getLang(), 15_000, false);
/** The Hirify queue's state kept by the companion: what it prepared (no texts), the items read in the window, the item it shows. */
export const hirifyPrepared = (s: Settings) =>
  request<HirifyDecisions & { prepared: Record<string, Omit<Prepared, 'read'> & { archived?: boolean; revealed?: boolean }>; ready: boolean }>(s, '/hirify/prepared', folders(s), getLang(), 15_000);
/** The state of the queue prepared ahead (the settings page). */
export const aheadStatus = (s: Settings) => request<AheadStatus>(s, '/hirify/status', {}, getLang(), 15_000);
/** The window shows this vacancy: the companion prepares it and the next ones (`force`: analysed again). */
export const hirifyPrepare = (s: Settings, key: string, force = false) => request<object>(s, '/hirify/prepare', { ...folders(s), key, force }, getLang(), 15_000);
/** One item whole: what Hirify gave, and its analysis once done (one made ahead for it as new: `ahead`). */
export const hirifyItem = (s: Settings, key: string) => request<{ prepared: Prepared | null; ahead?: boolean; result?: AnalyzeResponse }>(s, '/hirify/item', { ...folders(s), key });
/** Items read in the window, kept by the companion until their message is marked read. */
export const addHirifySeen = (s: Settings, keys: string[]) => request<object>(s, '/hirify/seen', { ...folders(s), keys }, getLang(), 15_000);
/** Shown to the user: an analysis made ahead comes to the dashboard (shown.json in its folder). */
export const markSessionShown = (s: Settings, id: string) => inSession<{ shownAt: string }>(s, id, 'shown', {});
/** The letters offering a job found by the mail checks, not decided yet (the queue of the Hirify window too). */
export const mailOffers = (s: Settings) => request<{ offers: MailOffer[] }>(s, '/mail/offers', folders(s));
/** One of them decided in the queue: not offered there again. */
export const decideMailOffer = (s: Settings, threadId: string) => request<{ decided: true }>(s, '/mail/offers/decide', { ...folders(s), threadId });

/** The newest Telegram chats, to link one to a vacancy. */
export const telegramChats = (s: Settings) => request<{ chats: TelegramChatLink[] }>(s, '/telegram/chats', {}, getLang(), TELEGRAM_MS);
/** The position written by hand: the application's title. */
export const setTitle = (s: Settings, id: string, title: string) => inSession<{ application: Application }>(s, id, 'title', { title });
/** The user's outcome and interview rounds in the application: a field given replaces the old, null takes it away. */
export const setOutcomeIn = (s: Settings, id: string, change: { outcome?: Outcome | null; rounds?: number | null; turn?: Turn | null; meetings?: HandMeeting[] }) =>
  inSession<{ application: Application }>(s, id, 'outcome', change);
/** One Gmail draft of the application (the resume attached) to the ticked addresses; never sent. No time limit, as `emailSend`: another click would make a second one. */
export const emailDraft = (s: Settings, id: string, to: string[]) => inSession<{ draft: EmailDraft }>(s, id, 'email/draft', { to });
/** The letters there are with the vacancy's e-mail addresses (a run of Claude: seconds). */
export const emailWith = (s: Settings, id: string) => inSession<{ threads: MailThread[] }>(s, id, 'email/with', {}, 300_000);
/** The letter itself, sent at once; marks the application sent. */
// No time limit: Word and the Gmail run may take longer than any wait here, and the letter goes out whatever the panel does.
export const emailSend = (s: Settings, id: string, to: string[]) => inSession<{ draft: EmailDraft; application: Application }>(s, id, 'email/send', { to });
/** Sends the application (the resume and its caption) to the ticked contacts; marks it sent when one went out (confirmed). */
export const telegramSend = (s: Settings, id: string, to: string[]) =>
  // No time limit: each contact may take minutes of upload, and the companion goes on whatever the panel does.
  inSession<{ sent: TelegramSent[]; failed: { to: string; error: string }[]; application: Application }>(s, id, 'telegram/send', { to });

/** The disagreements with the model sent for review: the companion writes them into a folder of their own and opens Claude there. */
export const reviewFeedback = (s: Settings, items: Feedback[]) =>
  request<{ how: string; folder: string }>(s, '/feedback/review', { ...folders(s), items, target: s.continueTarget });

/** A form the phone asked the laptop to fill in (companion/src/phone.ts `LaptopFill`). */
export interface LaptopFill {
  at?: string;
  opened?: boolean;
  filled?: Record<'sure' | 'unsure' | 'unknown', number>;
  resume?: boolean;
}
/** «💻 Заполнить на компьютере» (docs/mobile.md): the laptop's Chrome opens the form at `url` for the analysis `id`. */
export const fillOnLaptop = (s: Settings, id: string, url: string) => inSession<{ ok: true }>(s, id, 'fill-on-laptop', { url }, 40_000);
export const laptopFill = (s: Settings, id: string) => request<LaptopFill>(s, '/fill-on-laptop/status', { id }, getLang(), 10_000, false);
/** The laptop's panel tells how far it got. */
export const reportLaptopFill = (s: Settings, id: string, state: LaptopFill) => request<{ ok: true }>(s, '/fill-on-laptop/state', { id, ...state }, getLang(), 10_000, false);
