// Every vacancy with what is known about it, for the dashboard. Made in the browser from its own copies, so it works
// without the companion.
import { type QuestionId, type Template, type Verdicts, appTemplate, failedFilters, strengthIds } from '../../shared/analysis.ts';
import { type UserConfig, config, notMineId } from '../../shared/config.ts';
import { type Companies, namesGiven, sameCompany, shareCompany } from '../../shared/company.ts';
import { type MailKind, type MailRef, TELEGRAM_CHAT } from '../../shared/mail.ts';
import { meetingEnd, meetingsOf, nextMeeting } from './meetings.ts';
import { sumCosts } from '../../shared/price.ts';
import { hasWords } from '../../shared/similarity.ts';
import { asksOf, writerOf, addressKey, emailsIn } from '../../shared/mail-address.ts';
import { type Note, mergeNotes } from '../../shared/notes.ts';
import { matchAddress } from '../../shared/match.ts';
import { hostOf, vacancyKey, vacancyLinks } from '../../shared/urls.ts';
import type { Application, CostRow } from './companion.ts';
import { type Outcome, type UserOutcome, begunAnewFirst, lastInvite, outcomeNow, refusedNow } from '../../shared/marks.ts';
import { type UserMarks, outcomeOf, roundsOf } from './marks-of.ts';

/**
 * How far a vacancy got (the user's decision, 2026-12-05: the step and the outcome apart). fits, unfit: only analysed (unfit: a
 * filter failed); draft: a folder, not sent; sent: no answer but an automatic one or a refusal; talk: a person wrote, not only to refuse; interview: invited, once
 * at least (`rounds`).
 */
export type Phase = 'fits' | 'unfit' | 'draft' | 'sent' | 'talk' | 'interview';
/**
 * How it ended, one at most; none = still in progress. rejected: the company's refusal (a letter or the mark); the others the
 * user's (`lib/duplicates.ts`). The newest wins; an interview after it reopens it (but an offer), and so does a sending after
 * "Not mine", "Duplicate" or "Taken down" set before it. silent: no outcome, but only sent and nothing for over `SILENT_DAYS`
 * (2026-12-27); worked out each time, never kept, so any letter, mark or "Ждём их" by hand reopens it.
 */
type Decided = 'rejected' | UserOutcome;
export type Resolution = Decided | 'silent';
/**
 * What the user can do about it. Never "mark it as sent": what proves it was sent marks it (shared/marks.ts sentByProof).
 * meeting: an interview the letters name is ahead (`meeting`); reply: the last letter (but an automatic one that asks for nothing) waits for the user's step (`asks`; of
 * letters judged before it, one of a person), and there is neither an answer (as far as is saved) nor a later note; quiet:
 * nothing for a week, and there is somebody to remind (a person wrote, or a contact is known). None of them while it waits for the company: `waitingDays`.
 */
export type Todo = 'meeting' | 'reply' | 'draft' | 'mine' | 'quiet' | 'fits';
/**
 * Whose move it is while it is open (the user's decisions, 2026-12-07: "Ждём их" and "Ждём меня" are two switches): both =
 * each promised something; meeting = neither, an interview ahead (at a time: whatever else is to do is said beside). By
 * itself: meeting when an interview at a time is ahead, the user's when there is a todo of theirs (a last day to do an
 * interview, a letter to answer, an application to send), else the company's once sent. The user can set any of them by hand
 * (`turn` in the application); that holds until a letter (but an automatic one that asks for nothing) or a mark after it.
 */
export type Turn = 'me' | 'them' | 'both' | 'meeting';
/** A strength of the configuration said yes (its id). */
export type Focus = QuestionId;
/** The filter whose "no" means not mine at all (q1). */
export const DAY = 86_400_000;
export const QUIET_DAYS = 7;
/** An application with nothing from the company for longer than this has ended without an answer (the user's decision for the funnel, 2026-12-08). */
export const SILENT_DAYS = 30;

export interface Analysis {
  id: string;
  clientId?: string;
  url: string;
  /** Kept apart (a collision of ids): its address groups it with nothing. */
  apart?: boolean;
  createdAt: string;
  result: Verdicts;
  template: Template;
  /** The original posting found from it (its `source.json`): an analysis of that page is the same vacancy. */
  sourceUrl?: string;
  /** The e-mail addresses in the vacancy's text. */
  emails?: string[];
  /** The Telegram names it says to apply to. */
  telegram?: string[];
}

export interface Vacancy extends Companies {
  /** Its page is opened by it. */
  id: string;
  /** Every analysis of it and its application's ids: removing it removes them all. */
  ids: string[];
  company: string;
  title: string;
  phase: Phase;
  resolution?: Resolution;
  /** The same, but only what somebody decided: never `silent`, which is still a sent application. */
  outcome?: Decided;
  /** Interview rounds: those of its timeline that took place or are set for a time (lib/meetings.ts), at least one when invited, at least those set by hand before. */
  rounds: number;
  /** Whose move it is; none when it ended or was only analysed. */
  turn?: Turn;
  /** `turn` was set by the user (still in effect). */
  turnByHand?: boolean;
  /** What the user's outcome and rounds are kept by in the browser (lib/duplicates.ts): its addresses and analyses. */
  keys: string[];
  /** The user's own outcome, the newer of the folder's and the browser's (in effect only when it is `resolution`). */
  userOutcome?: Outcome;
  /** What the browser keeps of it, to be moved to its folder (lib/outcome.ts). */
  pending?: { outcome?: Outcome; rounds: number };
  todo?: Todo;
  /** Marked as sent, or known to be: the company confirmed, invited or refused, or the user wrote to it. */
  sent: boolean;
  /** A person wrote, an interview (a robot's invitation too) or a refusal; an automatic "received" alone is not. */
  answered: boolean;
  /** An automatic "received" came. */
  received: boolean;
  interviewAt?: string;
  rejectedAt?: string;
  /** `refusedNow`. */
  refused: boolean;
  appliedAt?: string;
  /** What a letter says of an interview is not clear: to be checked by hand (shared/mail.ts LetterMeeting `unsure`). */
  doubt?: boolean;
  /** The last letter waits for the user's step (also when an interview ahead is the todo). */
  reply?: boolean;
  /** What that letter asks for, when known. */
  step?: string;
  /** The interview ahead (lib/meetings.ts `nextMeeting`): its time as named, `by` a last day. */
  meeting?: { at: string; by?: boolean };
  /** Added by hand. */
  manual: boolean;
  /** Whole days since anything came or was sent; only while it waits for the company. */
  waitingDays?: number;
  /** The last thing that happened. */
  last: { at: string; what: 'analysis' | 'folder' | 'ready' | 'applied' | 'note' | MailKind; mine?: boolean };
  letters: number;
  /** The newest one. */
  note?: Note;
  notes: number;
  /** To search by: its addresses, those in its analyses' texts and those that wrote its letters (but the user). */
  emails: string[];
  location: string;
  /** The resume's; without one, what the analysis suggests. */
  template?: Template;
  /** Without an analysis (added by hand) the filters and the focus are not known. */
  analysed: boolean;
  /** Its first analysis. */
  analysedAt?: string;
  /** The filters it did not pass. */
  failed: QuestionId[];
  focus: Focus[];
  /** Where it was found (the main link may be the original posting found from there). */
  site: string;
  /** Its pages, the main one first (shared/urls.ts vacancyLinks). */
  links: string[];
  /** Other applications sent to the company. */
  sameCompany: number;
  /** USD spent on it: every analysis, the original posting search and the chats (as in History); null when any part is unknown. */
  costUsd: number | null;
  /** claude -p's own estimate at API prices: the subscription is not charged per call. */
  costApprox: boolean;
  /** It has an application (a folder, or a waiting "sent" mark): every mark can be set. */
  application: boolean;
  /** The companion has its application: a folder, or only the row (`noFolder`). */
  folder: boolean;
  /** Its folder is not on the disk yet (Application). */
  noFolder?: true;
  /** "Sent" is marked (not only known from the letters). */
  marked: boolean;
}

export interface Source {
  /** With the waiting marks. One without a folder yet has the ids of its analyses. */
  applications: Application[];
  analyses: Analysis[];
  /** Of analyses without a folder, by their ids. */
  notes: Record<string, Note[]>;
  /** What each analysis cost, from the browser's copy of the history. */
  costs?: CostRow[];
  /** The user's outcomes and rounds, by the canonical addresses and analysis ids (`lib/duplicates.ts`). */
  outcomes?: UserMarks['outcomes'];
  rounds?: UserMarks['rounds'];
}

/**
 * It needs no outcome from the user (the user's decisions, 2026-12-04): sent, resolved, or the model's "not mine at all"
 * (q1 no). Another filter failed is no outcome: the user is asked (their report, 2026-12-04).
 */
export const isDecided = (v: Pick<Vacancy, 'sent' | 'phase' | 'resolution' | 'failed'>): boolean =>
  v.sent || !!v.resolution || (v.phase === 'unfit' && v.failed.includes(notMineId() ?? ''));

/**
 * Still the user's to decide (the user's decisions, 2026-12-08): neither decided (`isDecided`) nor going on, which always has
 * whose move it is (`turn`: waiting for them, for me, for each other, an interview; a draft is "me"). The table's filter "Not decided".
 */
export const isUndecided = (v: Pick<Vacancy, 'sent' | 'phase' | 'resolution' | 'failed' | 'turn'>): boolean => !isDecided(v) && !v.turn;

/**
 * The canonical addresses of the vacancies that need no outcome (`isDecided`), and every key the user gave an outcome
 * by (one may be of a page never analysed: the Hirify window's "Not mine" keeps its page too).
 */
export const decidedPages = (vs: Vacancy[], outcomes: UserMarks['outcomes'] | undefined = {}): Set<string> =>
  new Set([...vs.filter(isDecided).flatMap((v) => v.links.map(vacancyKey)), ...Object.keys(outcomes)].filter(Boolean));

const newest = <T extends { at: string }>(list: T[]): T | undefined => [...list].sort((a, b) => b.at.localeCompare(a.at))[0];

/** An analysis belongs to the application that lists it, else has its address. The rest with one address and company are one vacancy. */
export function vacancies({ applications, analyses, notes, costs = [], outcomes = {}, rounds = {} }: Source, now = Date.now()): Vacancy[] {
  const marks = { outcomes, rounds };
  // The first application that lists the id, or has the address (as a search in their order would find); one begun anew (`again`) before the one sent, whichever changed last.
  const byId = new Map<string, number>(); // the index of the first application that lists the id
  const byUrl = new Map<string, Application>();
  applications.forEach((a, i) => {
    for (const id of a.sessionIds) if (!byId.has(id)) byId.set(id, i);
  });
  for (const a of [...applications].sort(begunAnewFirst))
    for (const key of (a.urls ?? []).map(vacancyKey)) if (key && !byUrl.has(key)) byUrl.set(key, a); // a list's address has no key: it joins nothing
  const listing = (id?: string) => (id ? byId.get(id) : undefined) ?? Infinity;
  const groups = new Map<Application, Analysis[]>(applications.map((a) => [a, []]));
  const loose: Analysis[][] = [];
  // Those without an application by the address of their first analysis: one of a list is of several companies.
  const looseAt = new Map<string, Analysis[][]>();
  for (const x of [...analyses].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const url = x.apart ? '' : vacancyKey(x.url);
    const app = applications[Math.min(listing(x.id), listing(x.clientId))] ?? (url ? byUrl.get(url) : undefined);
    const here = looseAt.get(url) ?? [];
    const same = !app && url ? here.find(([y]) => sameCompany(y!.result.vacancy.company, x.result.vacancy.company)) : undefined;
    if (app) groups.get(app)!.push(x);
    else if (same) same.push(x);
    else {
      const own = [x];
      loose.push(own);
      if (url) looseAt.set(url, [...here, own]);
    }
  }
  // An analysis of an original posting found from another one joins that one's vacancy, also without a folder.
  const origins = (list: Analysis[]) => list.map((y) => (y.sourceUrl ? vacancyKey(y.sourceUrl) : '')).filter(Boolean);
  const found = new Set(origins(analyses));
  for (const g of [...loose]) {
    const pages = g.filter((x) => !x.apart).map((x) => vacancyKey(x.url)).filter((k) => found.has(k));
    const home = pages.length ? [...groups.values(), ...loose].find((h) => h !== g && origins(h).some((k) => pages.includes(k))) : undefined;
    if (!home) continue;
    home.push(...g);
    home.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    loose.splice(loose.indexOf(g), 1);
  }
  const notesOf = (list: Analysis[], app?: Application) => mergeNotes(...[...list.map((x) => x.id), ...(app?.sessionIds ?? [])].map((id) => (Object.hasOwn(notes, id) ? notes[id] : [])), app?.notes);
  // An address of two applications, one begun anew («Новый отклик»), is the new one's: what the browser keeps by it is not said of the one sent.
  const notOf = (app: Application) => (key: string) => !!byUrl.get(key)?.again && byUrl.get(key) !== app;
  const costById = new Map(costs.map((r) => [r.id, r]));
  const all = [
    ...[...groups].map(([app, list]) => ({ ...vacancy(list, notesOf(list, app), now, marks, app, notOf(app)), ...costOf(costById, list, app) })),
    ...loose.map((list) => ({ ...vacancy(list, notesOf(list), now, marks), ...costOf(costById, list) })),
  ];
  const sent = all.filter((x) => x.sent);
  for (const v of all) v.sameCompany = sent.filter((x) => x !== v && shareCompany(x, v)).length;
  return all;
}

let made: { config: UserConfig; data: Source; marks: string; at: number; list: Vacancy[] } | undefined;
/** `vacancies` of the page's data, not worked out again while nothing changed: the parts of a page ask for it together. Never changed by who reads it. */
export function vacanciesOf(data: Source, m: Pick<UserMarks, 'outcomes' | 'rounds'>): Vacancy[] {
  const marks = JSON.stringify([m.outcomes, m.rounds]);
  const now = Date.now();
  // A minute: whether an interview is over goes by the clock.
  if (made?.marks === marks && made.config === config() && now - made.at < 60_000 && (['applications', 'analyses', 'notes', 'costs'] as const).every((k) => made!.data[k] === data[k])) return made.list;
  const list = vacancies({ ...data, outcomes: m.outcomes, rounds: m.rounds }, now);
  made = { config: config(), data, marks, at: now, list };
  return list;
}

/**
 * Of a vacancy with a folder every analysis it lists, as History counts it (but its manual id, which cost nothing); else of its
 * analyses. Each with its search and chat; unknown when any of them is.
 */
function costOf(known: Map<string, CostRow>, analyses: Analysis[], app?: Application): Pick<Vacancy, 'costUsd' | 'costApprox'> {
  const ids = app?.folder ? app.sessionIds.filter((id) => id !== app.manual) : analyses.map((x) => x.id);
  if (!ids.length && !app?.manual) return { costUsd: null, costApprox: false };
  return { costUsd: sumCosts(ids.map((id) => known.get(id)?.costUsd ?? null)), costApprox: ids.some((id) => !!known.get(id)?.approx) };
}

function vacancy(analyses: Analysis[], notes: Note[], now: number, marks: UserMarks, app?: Application, notIts?: (key: string) => boolean): Omit<Vacancy, 'costUsd' | 'costApprox'> {
  const main = analyses.find((x) => x.id === app?.cvSessionId) ?? analyses[0];
  const about = main?.result.vacancy;
  const mail = [...(app?.mail ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  // A recruiter's message in Telegram has no address, but a person wrote it; Hirify's bot there is a robot.
  const person = (m: MailRef) => writerOf(m) === 'person' || m.id.startsWith(TELEGRAM_CHAT);
  const fromPerson = (m: MailRef) => m.kind !== 'received' && person(m);
  const { interviewAt, rejectedAt, appliedAt } = app ?? {};
  // An interview added by hand is an invitation too, from when it was added (shared/marks.ts lastInvite): it proves the sending,
  // is an answer and reopens an outcome set before it.
  const invited = !!app && !!lastInvite(app);
  const marked = app?.status === 'applied';
  // Also before the copy has the mark that proof sets (sentByProof).
  const sent = marked || !!rejectedAt || invited || mail.some((m) => m.kind === 'received' || writerOf(m) === 'me');
  const failed = main ? failedFilters(main.result) : [];
  // A refusal a person signed is no conversation (the user, 2026-12-27: the funnel): it is an answer only. But one whose mark
  // the user took back was no refusal: a person's letter as any.
  const talked = mail.some((m) => fromPerson(m) && !(m.kind === 'rejected' && rejectedAt));
  /** What the user's marks in the browser are kept by. */
  const keys = [...analyses.flatMap((x) => [matchAddress(x) && vacancyKey(matchAddress(x)), x.id, x.clientId]), ...(app?.urls ?? []).map(vacancyKey), ...(app?.sessionIds ?? [])].filter((k) => !k || !notIts?.(k));
  const browserOutcome = outcomeOf(marks, keys);
  const browserRounds = roundsOf(marks, keys);
  const byHand = browserRounds || (app?.interviewRounds ?? 0);
  const meetings = meetingsOf(mail, app?.meetings);
  const phase: Phase = interviewAt || byHand || meetings.length ? 'interview' : talked ? 'talk' : sent ? 'sent' : app && !app.noFolder ? 'draft' : failed.length ? 'unfit' : 'fits';
  const userOutcome = newest([browserOutcome, app?.outcome].filter((o) => !!o));
  const ended = outcomeNow(app ?? {}, userOutcome, sent ? (appliedAt ?? mail[0]?.date) : undefined);
  const outcome = ended?.kind;
  const events: Vacancy['last'][] = [
    ...mail.map((m) => ({ at: m.date, what: m.kind, mine: writerOf(m) === 'me' })),
    // After the letters: of the same moment the mark's letter is named, with who wrote it.
    ...(['interview', 'rejected'] as const).map((what) => ({ at: app?.[`${what}At`] ?? '', what })),
    { at: appliedAt ?? '', what: 'applied' },
    { at: app?.readyAt ?? '', what: 'ready' },
    { at: (!app?.noFolder && app?.createdAt) || '', what: 'folder' },
    ...analyses.map((x) => ({ at: x.createdAt, what: 'analysis' as const })),
    ...notes.map((n) => ({ at: n.at, what: 'note' as const })),
  ];
  // An automatic letter that asks for nothing, a receipt or another (a voluntary survey: their decision, 2026-12-24), settles nothing: "Complete the application", its receipt 19 s later; nor does a later one,
  // however late: the user clears it by hand (the letter's toggle, "Ждём их" or a note; their decision, 2026-12-24).
  // A robot's word of an interview (cancelled, moved) is news.
  const robot = (m: MailRef) => m.kind === 'other' && writerOf(m) === 'nobody' && !person(m) && !m.meeting;
  const lastLetter = mail.filter((m) => asksOf(m) || !(m.kind === 'received' || robot(m))).at(-1);
  // A person wrote or an interview, even if "sent" is not known: the company's move too (the user's decision, 2026-12-08:
  // what goes on has whose move it is, so it is never "Not decided"; any other letter is on a draft, the user's move).
  const open = (sent || phase === 'talk' || phase === 'interview') && !outcome;
  const ahead = outcome ? undefined : nextMeeting(meetings, now);
  const meeting = ahead && { at: ahead.time, ...(ahead.by && { by: true }) };
  // Its own words when the model read them; before, a person's letter was taken to wait for an answer.
  // A receipt only when the model said it asks for a step (a link to click, a questionnaire: the user, 2026-12-08).
  const asks = (m: MailRef) => writerOf(m) !== 'me' && asksOf(m);
  // Right after an interview, with nothing new since, the move is the company's (the user, 2026-12-07): what a letter before it asked is done.
  // As an ISO time in UTC, as the letters' dates: compared as text.
  const past = newest(meetings.filter((m) => m.held || meetingEnd(m.time) < now).map((m) => ({ at: new Date(m.held || !m.time ? Date.parse(m.at) : meetingEnd(m.time)).toISOString() })))?.at ?? '';
  const reply = !outcome && !!lastLetter && asks(lastLetter) && lastLetter.date > past && !(notes[0] && notes[0].at > lastLetter.date);
  const own = meeting ? 'meeting' : reply ? 'reply' : phase === 'draft' ? 'draft' : undefined;
  // The user's word holds until something comes (but such a letter, nor "sent" marked by it) or is marked after it.
  const told = newest([{ at: (app?.appliedBy !== 'letter' && appliedAt) || '' }, { at: interviewAt ?? '' }, { at: rejectedAt ?? '' }, { at: past }, { at: lastLetter?.date ?? '' }])!.at;
  const news = newest([{ at: told }, { at: appliedAt ?? '' }, { at: mail.at(-1)?.date ?? '' }])!.at;
  const byHandTurn = !outcome && (sent || !!app) && app?.turn && app.turn.at > told ? app.turn.kind : undefined;
  const move: Turn | undefined = outcome ? undefined : (byHandTurn ?? (meeting && !meeting.by ? 'meeting' : own ? 'me' : open ? 'them' : undefined));
  const heard = newest([{ at: news }, ...(byHandTurn ? [{ at: app!.turn!.at }] : [])])!.at;
  const silentDays = open && (move === 'them' || move === 'both') && heard ? Math.max(0, Math.floor((now - Date.parse(heard)) / DAY)) : undefined;
  const resolution: Resolution | undefined = outcome ?? (phase === 'sent' && !byHandTurn && (silentDays ?? 0) > SILENT_DAYS ? 'silent' : undefined);
  const turn = resolution ? undefined : move;
  const waitingDays = resolution ? undefined : silentDays;
  const contact = phase === 'talk' || phase === 'interview' || !!app?.emails?.length || analyses.some((x) => x.telegram?.some((u) => !app?.telegram?.removed?.includes(u.toLowerCase()))) || !!(app?.telegram?.contacts?.length || app?.telegram?.sent?.length || app?.telegram?.chats?.length);
  const todo: Todo | undefined =
    resolution ? undefined
    : turn === 'me' || turn === 'both' ? (own ?? 'mine')
    : turn === 'meeting' ? own
    : turn === 'them' ? ((waitingDays ?? 0) >= QUIET_DAYS && contact ? 'quiet' : undefined)
    : phase === 'fits' ? 'fits' : undefined;
  return {
    id: app?.cvSessionId ?? app?.sessionIds[0] ?? main?.id ?? '',
    ids: [...new Set([...analyses.map((x) => x.id), ...(app?.sessionIds ?? [])])],
    company: app?.company || about?.company || '',
    ...(app?.companies && { companies: app.companies }),
    title: app?.title || about?.title || '',
    phase,
    resolution,
    outcome,
    // One set for a time is a round already (the user's decision, 2027-01-01: invited to the next = the one before is passed), unless it all ended before it; a last day is none.
    rounds: phase === 'interview' ? Math.max(1, byHand, meetings.filter((m) => m.held || (!m.by && (!ended?.at || Date.parse(m.at) < Date.parse(ended.at)))).length) : 0,
    ...(turn && { turn }),
    ...(reply && { reply }),
    ...(reply && lastLetter.step && { step: lastLetter.step }),
    ...(mail.some((m) => m.meeting?.unsure) && { doubt: true }),
    ...(byHandTurn && { turnByHand: true }),
    keys: keys.filter((k): k is string => !!k),
    userOutcome,
    pending: browserOutcome || browserRounds ? { outcome: browserOutcome, rounds: browserRounds } : undefined,
    todo,
    sent,
    // Any interview is an answer too (a robot's invitation, one marked by hand): each round is a step of the funnel after the contact.
    answered: sent && (mail.some(fromPerson) || phase === 'interview' || invited || !!rejectedAt),
    received: sent && mail.some((m) => m.kind === 'received'),
    interviewAt, rejectedAt, refused: !!app && refusedNow(app), appliedAt,
    ...(meeting && { meeting }),
    manual: !!app?.manual,
    waitingDays,
    last: newest(events)!,
    letters: mail.length,
    note: notes[0],
    notes: notes.length,
    emails: [...new Set([...(app?.emails ?? []).map((e) => e.address), ...analyses.flatMap((x) => x.emails ?? []), ...mail.filter((m) => writerOf(m) !== 'me').flatMap((m) => emailsIn(m.from))])],
    location: app?.location ?? about?.location ?? '',
    template: appTemplate(app, main?.template),
    analysed: !!main,
    ...(analyses.length && { analysedAt: analyses.map((x) => x.createdAt).sort()[0] }),
    failed,
    focus: main ? strengthIds().filter((id) => main.result.answers[id]?.answer === 'yes') : [],
    site: hostOf(main?.url.startsWith('linkedin:') ? 'https://linkedin.com' : (main?.url ?? app?.urls?.[0] ?? '')),
    links: vacancyLinks(app, ...analyses.map((x) => x.url)),
    sameCompany: 0,
    application: !!app,
    folder: !!app?.folder,
    noFolder: app?.noFolder,
    marked,
  };
}

/** A day of the chart "Applications by day": sent that day, decided otherwise (not to apply), and the Hirify bot's vacancies that came. */
interface WorkDay {
  day: Date;
  sent: number;
  other: number;
  /** Of `other`, those of pages never analysed: they are no vacancies, so no list can show them. */
  loose: number;
  came: number;
}

type WorkFields = Pick<Vacancy, 'appliedAt' | 'sent' | 'userOutcome' | 'phase' | 'failed' | 'analysedAt' | 'keys'>;
/** An outcome of the user's that is a decision (an offer is not). */
const decisionAt = (o: Outcome | undefined) => (o && o.at && o.kind !== 'offer' ? o.at : undefined);
/** When a vacancy not sent was decided: an outcome of the user's or the model's "not mine at all", whichever came first. */
const refusedAt = (v: WorkFields) => [decisionAt(v.userOutcome), v.phase === 'unfit' && v.failed.includes(notMineId() ?? '') ? v.analysedAt : undefined].filter((x): x is string => !!x).sort()[0];

/** The user's decision on a vacancy: to apply or not, and when. */
export const workOf = (v: WorkFields): { kind: 'sent' | 'other'; at?: string } => (v.sent ? { kind: 'sent', at: v.appliedAt } : { kind: 'other', at: refusedAt(v) });

/**
 * The user's work on each of the last days, the oldest first (the user's decision, 2026-12-08: every decision counts):
 * the applications sent (by their time), and the vacancies decided without one, on the day of the decision: an outcome
 * of the user's (not an offer), or the model's "not mine at all" (q1, on the day of its first analysis), whichever came
 * first. An outcome of a page never analysed (the Hirify window's "Not mine") counts too, once per click. `arrivals`: when the
 * Hirify bot's vacancies came.
 */
export function workByDay(list: WorkFields[], outcomes: Record<string, Outcome>, arrivals: string[], days: number, now = new Date()): WorkDay[] {
  const out = Array.from({ length: days }, (_, i) => ({ day: new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1 - i)), sent: 0, other: 0, loose: 0, came: 0 }));
  const byDay = new Map(out.map((d) => [d.day.toDateString(), d]));
  const dayOf = (at: string | undefined) => (at ? byDay.get(new Date(at).toDateString()) : undefined);
  for (const at of arrivals) {
    const d = dayOf(at);
    if (d) d.came++;
  }
  for (const v of list) {
    const { kind, at } = workOf(v);
    const d = dayOf(at);
    if (d) d[kind]++;
  }
  // One click keeps its outcome under every key it was given (a page, the analysis): counted once, and not again when
  // one of them is a vacancy's.
  const known = new Set(list.flatMap((v) => v.keys));
  const entries = Object.entries(outcomes);
  const counted = new Set(entries.filter(([k]) => known.has(k)).map(([, o]) => o.at));
  const loose = new Set(entries.filter(([k]) => !known.has(k)).map(([, o]) => decisionAt(o)).filter((x): x is string => !!x && !counted.has(x)));
  for (const at of loose) {
    const d = dayOf(at);
    if (d) (d.other++, d.loose++);
  }
  return out;
}

/** The company is interested: a person wrote (not to refuse) or invited, whatever came after. Of the sent ones. */
export const inContact = (v: Pick<Vacancy, 'sent' | 'phase'>): boolean => v.sent && (v.phase === 'talk' || v.phase === 'interview');

/** What a share counts, of the sent ones. */
export const SHARE_COUNTS = {
  sent: (v: Vacancy) => v.sent,
  contact: inContact,
  interview: (v: Vacancy) => v.sent && v.phase === 'interview',
  rejected: (v: Vacancy) => v.sent && v.resolution === 'rejected',
};
export type ShareCount = keyof typeof SHARE_COUNTS;
type Share = { key: string } & Record<ShareCount, number>;

/** The sent applications by what `keysOf` says of them, the most numerous first. */
export function shares(list: Vacancy[], keysOf: (v: Vacancy) => string[]): Share[] {
  const all = new Map<string, Share>();
  for (const v of list.filter((x) => x.sent))
    for (const key of keysOf(v)) {
      const s = all.get(key) ?? { key, sent: 0, contact: 0, interview: 0, rejected: 0 };
      for (const c of Object.keys(SHARE_COUNTS) as ShareCount[]) s[c] += Number(SHARE_COUNTS[c](v));
      all.set(key, s);
    }
  return [...all.values()].sort((a, b) => b.sent - a.sent || a.key.localeCompare(b.key));
}

export interface FunnelStep {
  step: 'sent' | 'contact' | 'interview';
  /** Of an interview: the round, from 1 (the user's decision, 2026-12-05: a step for each). */
  round?: number;
  /** It got this far. */
  reached: (v: Vacancy) => boolean;
  /** It got this far and no further. */
  stopped: (v: Vacancy) => boolean;
  count: number;
}

/** How far the applications got, each step a part of the one before; a refusal is no step but an end, at the step it came at; an interview counts once invited, whatever came after; then each round, once set for a time. */
export function funnel(list: Vacancy[]): FunnelStep[] {
  const rounds = Math.max(1, ...list.filter((v) => v.sent).map((v) => v.rounds));
  const steps: Pick<FunnelStep, 'step' | 'round' | 'reached'>[] = [
    { step: 'sent', reached: (v) => v.sent },
    { step: 'contact', reached: inContact },
    ...Array.from({ length: rounds }, (_, i) => ({ step: 'interview' as const, round: i + 1, reached: (v: Vacancy) => v.sent && v.rounds > i })),
  ];
  return steps.map((s, i) => ({ ...s, stopped: (v) => s.reached(v) && !steps[i + 1]?.reached(v), count: list.filter(s.reached).length }));
}

/** The search by words over vacancies, by e-mail addresses too: with the dots before the @ or without (`addressKey`; Gmail's list leaves them out). */
export const foundBy = (query: string, v: Pick<Vacancy, 'company' | 'companies' | 'title' | 'emails'>, ...more: (string | undefined)[]): boolean =>
  query.split(/\s+/).every((w) => hasWords(w, ...namesGiven(v), v.title, ...v.emails, ...more) || (w.includes('@') && hasWords(addressKey(w), ...v.emails.map(addressKey))));
