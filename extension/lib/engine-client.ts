import type { FormsStatus, PreparedForm } from '../../shared/form-prep.ts';
// The panel's side of the engine (lib/engine.ts runs in the background).
import type { UrlIdReply } from '../../shared/url-id.ts';
import { tr } from '../../shared/i18n.ts';
import type { ChatTurn } from '../../shared/chat.ts';
import type { SentBefore } from '../../shared/company.ts';
import type { SavedForm } from '../../shared/forms.ts';
import type { Mark } from '../../shared/marks.ts';
import type { MemoryEntry } from '../../shared/handoff.ts';
import type { SourceResult, WebSearch, WebVacancy } from '../../shared/source.ts';
import type { Candidate } from './boards.ts';
import * as companion from './companion.ts';
import { type AnalyzeResponse, type Application, CompanionOffline, type SavedVacancy, type SessionMeta, markNow } from './companion.ts';
import type { RepeatBy } from '../../shared/match.ts';
import type { Source } from './dashboard.ts';
import { oneByOne } from '../../shared/once.ts';
import type { Revision } from './store.ts';
import { loadSettings } from './settings.ts';
import type { PageCapture } from './extract.ts';
import { logProblem, withDetails } from './problems.ts';
import { timed } from './perf.ts';
import { BACKGROUND } from './version.ts';
import { ON_PHONE } from './platform.ts';

/** An answer known without the companion: no status, no vacancy folder, no original posting. */
export type LocalAnswer = MemoryEntry['data'] & { clientId?: string; cached: boolean; cachedAt?: string; cachedBy?: RepeatBy };

/** The API refused a call from the browser (why), the companion can make it. */
export type Refused = { useCompanion: string };
/** unsaved: the browser could not store it, so it is only in the panel and never reaches the companion. */
export type Analyzed = { data: LocalAnswer; unsaved?: boolean } | { error: string } | Refused;
/** A card of LinkedIn's job search: its vacancy's overall score (an older analysis has none). */
export type CardScore = { score?: number };
export type AheadReply = CardScore | { error: string } | Refused;
/** sent: saved by the companion, but its answer went to another request. */
export type Saved = { answer: AnalyzeResponse } | { offline: true } | { sent: true };
/** missing: the analysis was deleted from the log, and now from the memory. */
export type Checked = { answer: AnalyzeResponse } | { offline: true } | { missing: true };

/** The history list: the companion's, with what it does not know yet (queued analyses and marks). */
export interface History {
  rows: SessionMeta[];
  /** When the companion gave it; empty when it never did. */
  at: string;
  /** waiting: the browser's copy, the companion was not asked; offline: it did not answer. */
  link: 'waiting' | 'ok' | 'offline';
  /** Marks waiting for the companion. */
  waiting: number;
}

/** The last known status of an analysis's vacancy, and the other applications sent to its company. */
export interface KnownStatus {
  application: Application | null;
  at: string;
  sent: SentBefore[];
}

/** Every vacancy, from the browser's copies; the rest as in History. */
export type Dashboard = Source & Pick<History, 'at' | 'link' | 'waiting'>;
/** The background's answer: without what the page said it has (`have`). */
export type DashboardReply = Partial<Dashboard> & Pick<Dashboard, 'link'> & { rev: Revision };

export interface ChatState {
  title: string;
  company: string;
  turns: ChatTurn[];
  /** False: nothing to chat about was found (then `offline` says whether the companion could be asked). */
  ready: boolean;
  offline: boolean;
  /** The companion (or the browser's memory) answered with an error; what is here is shown all the same. */
  error?: string;
  /** False: starts from the finished report (claude -p), not from Claude's own answer. */
  continues: boolean;
  hasKey: boolean;
  /** An answer is on its way (asked from a page that was closed or another one). */
  busy: boolean;
}

/** Messages of the 'chat' port: a question one way, pieces of the answer the other. */
export type ChatQuestion = { build: string; id: string; question: string };
export type ChatReply = { delta: string } | { turn: ChatTurn } | { error: string } | { old: true; build?: string };

export type EngineRequest =
  /** since: an analysis made before that is no repeat, here and in 'check'. */
  | { op: 'recall'; page: PageCapture; since?: string }
  | { op: 'analyze'; page: PageCapture; sourceOf?: string }
  /** A card of LinkedIn's job search (lib/linkedin-list.ts): analysed unless known, not shown yet. */
  | { op: 'ahead'; page: PageCapture }
  | { op: 'scores'; urls: string[] }
  | { op: 'save'; clientId: string }
  | { op: 'check'; page: PageCapture; since?: string }
  | { op: 'sync' }
  | { op: 'ping' }
  | { op: 'problems' }
  | { op: 'history'; refresh: boolean }
  | { op: 'dashboard'; refresh: boolean; have?: Revision }
  | { op: 'status'; id: string }
  | { op: 'mark'; mark: Mark }
  /** Changed by a direct click. */
  | { op: 'application'; application: Application }
  | { op: 'vacancy'; id: string }
  | { op: 'chat'; id: string }
  | { op: 'boards'; company: string; title: string }
  /** id: the analysis it is for (session id or clientId), here and in 'source'. */
  | { op: 'web'; id: string; vacancy: WebVacancy }
  | { op: 'source'; id: string; result: SourceResult }
  | { op: 'form'; form: SavedForm }
  /** Prepare the forms of the analyses that want one (the timer, the Hirify window). */
  | { op: 'prepForms' }
  /** What is prepared, on its way and waiting: the settings page. */
  | { op: 'formsStatus' }
  /** "↗ Apply" in the Hirify window, or the resume opened (id: session id or clientId): its form is prepared whatever its score. */
  | { op: 'prepFor'; id: string }
  | { op: 'prepIn'; tabId: number; url: string; id: string }
  | { op: 'answerIn'; tabId: number; url: string; id: string; others: string[] }
  /** The form prepared for the page at `url`, or null. */
  | { op: 'formPrep'; url: string; analysis?: string; openedFor?: string }
  /** «Неверно» beside the vacancy's id: the model reads this page's address and text (shared/url-id.ts). */
  | { op: 'urlId'; url: string; text: string };

/**
 * A new build was copied over the files of the running extension: a page opened after that is new, but the
 * background stays old until the extension is reloaded (and has no listener, or another version of it).
 */
export class OldBackground extends Error {
  readonly expected = true; // for the log of problems

  constructor(readonly backgroundBuild?: string) {
    super(tr('Расширение обновилось не полностью: фоновый процесс ещё старый. Нажмите «⟳ Обновить» и снова откройте панель.', 'The extension is only partly updated: its background is still old. Press “⟳ Update” and open the panel again.'));
  }
}

/** `refresh`: with the companion's answer, not from the browser's copy alone. */
export const opName = (m: EngineRequest): string => m.op + ('refresh' in m && m.refresh ? ' refresh' : '');

const ask = <T>(request: EngineRequest): Promise<T> => (request.op === 'ping' ? sendOp<T>(request) : timed('ask', opName(request), () => sendOp<T>(request)));

async function sendOp<T>(request: EngineRequest): Promise<T> {
  const r = (await browser.runtime.sendMessage({ type: 'engine', build: BACKGROUND, request }).catch((e) => {
    throw /Receiving end does not exist/i.test(String(e?.message)) ? new OldBackground() : e;
  })) as ({ build?: string } & ({ ok: T } | { failed: string })) | { build?: string; old: true } | undefined;
  if (r && ('old' in r || r.build !== BACKGROUND)) throw new OldBackground(r.build);
  if (!r) throw new Error(tr('Фоновый процесс расширения не ответил.', 'The extension background did not answer.'));
  if ('failed' in r) throw withDetails(new Error(r.failed), { logged: true });
  return r.ok;
}

/** For the report: the background's build, or why it is not known. */
export const backgroundBuild = () =>
  ask<void>({ op: 'ping' }).then(() => BACKGROUND, (e) => (e instanceof OldBackground ? (e.backgroundBuild ?? 'old') : `no answer (${e?.message})`));
/** Whether the background runs another code than the one this page was built with. */
export const backgroundIsOld = () => ask<void>({ op: 'ping' }).then(() => false, (e) => e instanceof OldBackground);

// A broken memory must never stop an analysis: then it is simply not a repeat.
export const recall = (page: PageCapture, since?: string) => ask<LocalAnswer | null>({ op: 'recall', page, since }).catch(() => null);
export const analyzeDirect = (page: PageCapture, sourceOf?: string) => ask<Analyzed>({ op: 'analyze', page, sourceOf });
export const analyzeAhead = (page: PageCapture) => ask<AheadReply>({ op: 'ahead', page });
export const scoresOf = (urls: string[]) => ask<Record<string, CardScore>>({ op: 'scores', urls });
export const saveDirect = (clientId: string) => ask<Saved>({ op: 'save', clientId });
export const checkRepeat = (page: PageCapture, since?: string) => ask<Checked>({ op: 'check', page, since });
export const searchBoards = (company: string, title: string) => ask<Candidate[]>({ op: 'boards', company, title });
export const searchWebDirect = (id: string, vacancy: WebVacancy) => ask<WebSearch | Refused>({ op: 'web', id, vacancy });
export const prepareFormFor = (id: string) => ask<void>({ op: 'prepFor', id }).catch((e) => logProblem('form not prepared', e));
/** The form of the tab the user opened to apply, read there (lib/form-prep.ts prepareInTab). */
export const prepareFormIn = (tabId: number, url: string, id: string) => ask<void>({ op: 'prepIn', tabId, url, id }).catch((e) => logProblem('form not prepared', e));
/** ✍ in the panel (lib/form-prep.ts answerHere): the form to fill in on the tab, null when it was left meanwhile. */
export const answerFormIn = (tabId: number, url: string, id: string, others: string[]) => ask<PreparedForm | null>({ op: 'answerIn', tabId, url, id, others });
export const formsStatus = () => ask<FormsStatus>({ op: 'formsStatus' });
export const prepareFormsNow = () => ask<void>({ op: 'prepForms' }).catch((e) => logProblem('forms not prepared', e));
/**
 * `analysis`: the session id or clientId of the analysis shown, when known (its own form, else one of its vacancy's other analyses); `openedFor`: the analysis the
 * tab was opened for (`OpenedFrom.id`), whose form is taken before those others.
 */
export const formPrepFor = (url: string, analysis?: string, openedFor?: string) => ask<PreparedForm | null>({ op: 'formPrep', url, analysis, openedFor });
export const askUrlId = (url: string, text: string) => ask<UrlIdReply>({ op: 'urlId', url, text });
export const saveSource = (id: string, result: SourceResult) =>
  ask<void>({ op: 'source', id, result }).catch((e) => logProblem('source not saved', e));
export const saveForm = (form: SavedForm) => ask<void>({ op: 'form', form });
export const history = (refresh: boolean) => ask<History>({ op: 'history', refresh });

/** What this page got last: the background sends only what changed since (it is big, and most of it stays). Never changed by who reads it. */
let last: (Dashboard & { rev: Revision }) | undefined;
async function askDashboard(refresh: boolean): Promise<Dashboard> {
  const had = last;
  const r = await ask<DashboardReply>({ op: 'dashboard', refresh, have: had?.rev });
  return (last = { ...had, ...r } as Dashboard & { rev: Revision });
}
const reads = oneByOne();
/** The browser's copy is read one at a time: the parts of a page ask for it together, and all but the first have it then. */
export const dashboard = (refresh: boolean): Promise<Dashboard> => (refresh ? askDashboard(true) : reads(() => askDashboard(false)));
export const knownStatus = (id: string) => ask<KnownStatus>({ op: 'status', id });
export const rememberedVacancy = (id: string) => ask<SavedVacancy | null>({ op: 'vacancy', id });
export const chatState = (id: string) => ask<ChatState>({ op: 'chat', id });

/** Into the browser's copy, which is all there is when the companion is off. Never rejects: a failure is logged. */
export const storeApplication = (application: Application): Promise<void> =>
  ask<void>({ op: 'application', application }).catch((e) => logProblem('application not stored', e));

/**
 * The resume made or its changes accepted, also in the browser's copy before it returns: a page reads that copy again (the
 * Hirify window on focus, after accept opened the folder), and without it would go back to the application before.
 */
export async function prepareCv(...args: Parameters<typeof companion.prepareCv>) {
  const r = await companion.prepareCv(...args);
  if (r.sent) await storeApplication(r.sent); // first: the new one is then found before it
  await storeApplication(r.application);
  // Opening the resume = the user applies: the form is prepared while they read the changes in Word, whatever the score
  // (docs/forms.md). After the application is stored: it names the vacancy's other analyses, one of which may have the form.
  // The phone opens no tabs: the laptop prepares it once it sees the changes accepted.
  if (!ON_PHONE) void prepareFormFor(args[1]);
  return r;
}
export async function acceptCv(...args: Parameters<typeof companion.acceptCv>) {
  const r = await companion.acceptCv(...args);
  await storeApplication(r.application);
  await browser.storage.local.set({ [ACCEPTED]: Date.now() }).catch((e) => logProblem('accept not told to the panels', e));
  return r;
}

/** When a resume's changes were last accepted, on any page: the panels with a form ask for its PDF (docs/forms.md). */
const ACCEPTED = 'resumeAccepted';
/** Calls `on` after each accept, wherever pressed; returns the unsubscribe. */
export function onAccepted(on: () => void): () => void {
  const listener = (changes: Record<string, unknown>, area: string) => void (area === 'local' && ACCEPTED in changes && on());
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

/**
 * A click on a mark: the companion does it at once (and closes what is open); when it is off, or must get
 * something else first (`queued`: the analysis, earlier marks), the mark waits in the extension with the time of
 * the click. Null: the vacancy has no application, and this mark does not make one.
 */
export async function setMark(id: string, kind: Mark['kind'], value: boolean, queued = false): Promise<Application | null> {
  const at = new Date().toISOString();
  if (!queued)
    try {
      const s = await loadSettings();
      const { application } = await markNow(s, id, kind, value, undefined, false); // off: the mark waits, not the user
      await storeApplication(application); // before it returns: the outcome is read from the browser's copy (lib/decision.ts)
      return application;
    } catch (e) {
      if (!(e instanceof CompanionOffline)) throw e;
    }
  return ask<Application | null>({ op: 'mark', mark: { id, kind, value, at } });
}

export const syncMemory = () => ask<void>({ op: 'sync' }).catch((e) => logProblem('memory not synced', e));
