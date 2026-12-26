// Every vacancy with what is known about it, for the dashboard. Made in the browser from its own copies, so it works
// without the companion.
import { type AnalysisResult, type QuestionId, type Template, answerOf, appTemplate, failedFilters, strengthIds } from '../../shared/analysis.ts';
import { type UserConfig, config, notMineId } from '../../shared/config.ts';
import { sameCompany } from '../../shared/company.ts';
import { type MailKind, type MailRef, TELEGRAM_CHAT } from '../../shared/mail.ts';
import { meetingEnd, meetingsOf, nextMeeting, tookPlace } from './meetings.ts';
import { sumCosts } from '../../shared/price.ts';
import { hasWords } from '../../shared/similarity.ts';
import { asksOf, writerOf, addressKey, emailsIn } from '../../shared/mail-address.ts';
import { type Note, mergeNotes } from '../../shared/notes.ts';
import { matchAddress } from '../../shared/match.ts';
import { hostOf, vacancyKey, vacancyLinks } from '../../shared/urls.ts';
import { type Application, type SessionMeta, analysisIds } from './companion.ts';
import { type Outcome, type UserOutcome, handInvitedAt } from '../../shared/marks.ts';
import { type UserMarks, outcomeOf, roundsOf } from './marks-of.ts';

/**
 * How far a vacancy got (the user's decision, 2026-12-05: the step and the outcome apart). fits, unfit: only analysed (unfit: a
 * filter failed); draft: a folder, not sent; sent: no answer but an automatic one; talk: somebody wrote; interview: invited, once
 * at least (`rounds`).
 */
export type Phase = 'fits' | 'unfit' | 'draft' | 'sent' | 'talk' | 'interview';
/**
 * How it ended, one at most; none = still in progress. rejected: the company's refusal (a letter or the mark); the others the
 * user's (`lib/duplicates.ts`). The newest wins; an interview after it reopens it (but an offer), and so does a sending after
 * "Not mine", "Duplicate" or "Taken down" set before it.
 */
export type Resolution = 'rejected' | UserOutcome;
/**
 * What the user can do about it. Never "mark it as sent": what proves it was sent marks it (shared/marks.ts sentByProof).
 * meeting: an interview the letters name is ahead (`meeting`); reply: the last letter (but an automatic one that asks for nothing) waits for the user's step (`asks`; of
 * letters judged before it, one of a person), and there is neither an answer (as far as is saved) nor a later note; quiet:
 * nothing for a week. None of them while it waits for the company: `waitingDays`.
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

export interface Analysis {
  id: string;
  clientId?: string;
  url: string;
  /** Kept apart (a collision of ids): its address groups it with nothing. */
  apart?: boolean;
  createdAt: string;
  result: AnalysisResult;
  template: Template;
  /** The original posting found from it (its `source.json`): an analysis of that page is the same vacancy. */
  sourceUrl?: string;
  /** The e-mail addresses in the vacancy's text. */
  emails?: string[];
}

export interface Vacancy {
  /** Its page is opened by it. */
  id: string;
  /** Every analysis of it and its application's ids: removing it removes them all. */
  ids: string[];
  company: string;
  title: string;
  phase: Phase;
  resolution?: Resolution;
  /** Interview rounds: those that took place in its timeline (lib/meetings.ts), at least one when invited, at least those set by hand before. */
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

/** What the browser's copy of the history knows of an analysis's cost. */
export type CostRow = Pick<SessionMeta, 'id' | 'clientId' | 'costUsd' | 'applicationCostUsd' | 'application' | 'provider'>;

export interface Source {
  /** With the waiting marks. One without a folder yet has the ids of its analyses. */
  applications: Application[];
  analyses: Analysis[];
  /** Of analyses without a folder, by their ids. */
  notes: Record<string, Note[]>;
  /** The history's rows, for the costs; older backgrounds send none. */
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
  // Each address's key found once: the matching below compares every analysis with every vacancy. A list's has none: it joins
  // nothing (vacancyKey).
  const known = new Map<string, string>();
  const canon = (u: string) => known.get(u) ?? known.set(u, vacancyKey(u)).get(u)!;
  // The first application that lists the id, or has the address (as a search in their order would find).
  const byId = new Map<string, number>(); // the index of the first application that lists the id
  const byUrl = new Map<string, Application>();
  applications.forEach((a, i) => {
    for (const id of a.sessionIds) if (!byId.has(id)) byId.set(id, i);
    for (const u of a.urls ?? []) if (canon(u) && !byUrl.has(canon(u))) byUrl.set(canon(u), a);
  });
  const listing = (id?: string) => (id ? byId.get(id) : undefined) ?? Infinity;
  const groups = new Map<Application, Analysis[]>(applications.map((a) => [a, []]));
  const loose: Analysis[][] = [];
  for (const x of [...analyses].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const url = x.apart ? '' : canon(x.url);
    const app = applications[Math.min(listing(x.id), listing(x.clientId))] ?? (url ? byUrl.get(url) : undefined);
    const same = !app && url ? loose.find(([y]) => !y!.apart && canon(y!.url) === url && sameCompany(y!.result.vacancy.company, x.result.vacancy.company)) : undefined;
    if (app) groups.get(app)!.push(x);
    else if (same) same.push(x);
    else loose.push([x]);
  }
  // An analysis of an original posting found from another one joins that one's vacancy, also without a folder.
  const origins = (list: Analysis[]) => list.flatMap((y) => (y.sourceUrl && canon(y.sourceUrl) ? [canon(y.sourceUrl)] : []));
  for (const g of [...loose]) {
    const home = [...groups.values(), ...loose].find((h) => h !== g && g.some((x) => !x.apart && origins(h).includes(canon(x.url))));
    if (!home) continue;
    home.push(...g);
    home.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    loose.splice(loose.indexOf(g), 1);
  }
  const notesOf = (list: Analysis[], app?: Application) => mergeNotes(...[...list.map((x) => x.id), ...(app?.sessionIds ?? [])].map((id) => (Object.hasOwn(notes, id) ? notes[id] : [])), app?.notes);
  // A row by its id or clientId, the first one as a search in their order would find.
  const rowById = new Map<string, CostRow>();
  for (const r of costs) for (const k of [r.id, r.clientId]) if (k && !rowById.has(k)) rowById.set(k, r);
  const rowOf = (id: string) => rowById.get(id);
  const all = [
    ...[...groups].map(([app, list]) => ({ ...vacancy(list, notesOf(list, app), now, marks, app), ...costOf(rowOf, list, app) })),
    ...loose.map((list) => ({ ...vacancy(list, notesOf(list), now, marks), ...costOf(rowOf, list) })),
  ];
  const sent = all.filter((x) => x.sent);
  for (const v of all) v.sameCompany = sent.filter((x) => x !== v && sameCompany(x.company, v.company)).length;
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
 * The application's cost as the companion counts it (all its analyses, their searches and chats), else the sum of its
 * analyses' own. A manual application without an analysis cost nothing.
 */
function costOf(rowOf: (id: string) => CostRow | undefined, analyses: Analysis[], app?: Application): Pick<Vacancy, 'costUsd' | 'costApprox'> {
  const own = [...new Set([...analyses.flatMap(analysisIds), ...(app?.sessionIds ?? [])])].filter(Boolean);
  const found = own.map(rowOf).filter((r): r is CostRow => !!r);
  const costApprox = found.some((r) => r.provider === 'subscription');
  const whole = app?.folder ? found.find((r) => r.application && r.applicationCostUsd != null) : undefined;
  if (whole) return { costUsd: whole.applicationCostUsd, costApprox };
  if (!analyses.length) return { costUsd: app?.manual && !found.length ? 0 : null, costApprox };
  return { costUsd: sumCosts(analyses.map((x) => rowOf(x.id)?.costUsd ?? (x.clientId ? rowOf(x.clientId)?.costUsd : undefined))), costApprox };
}

function vacancy(analyses: Analysis[], notes: Note[], now: number, marks: UserMarks, app?: Application): Omit<Vacancy, 'costUsd' | 'costApprox'> {
  const main = analyses.find((x) => x.id === app?.cvSessionId) ?? analyses[0];
  const about = main?.result.vacancy;
  const mail = [...(app?.mail ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  // A recruiter's message in Telegram has no address, but a person wrote it; Hirify's bot there is a robot.
  const person = (m: MailRef) => writerOf(m) === 'person' || m.id.startsWith(TELEGRAM_CHAT);
  const fromPerson = (m: MailRef) => m.kind !== 'received' && person(m);
  const { interviewAt, rejectedAt, appliedAt } = app ?? {};
  // An interview added by hand is an invitation too, from when it was added (shared/marks.ts handInvitedAt): it proves the sending,
  // is an answer and reopens an outcome set before it.
  const invites = [interviewAt, ...(app?.meetings ?? []).map(handInvitedAt)].filter((x): x is string => !!x).sort();
  const marked = app?.status === 'applied';
  // Also before the copy has the mark that proof sets (sentByProof).
  const sent = marked || !!rejectedAt || invites.length > 0 || mail.some((m) => m.kind === 'received' || writerOf(m) === 'me');
  const failed = main ? failedFilters(main.result) : [];
  const talked = mail.some(fromPerson);
  /** What the user's marks in the browser are kept by. */
  const keys = [...analyses.flatMap((x) => [matchAddress(x) && vacancyKey(matchAddress(x)), x.id, x.clientId]), ...(app?.urls ?? []).map(vacancyKey), ...(app?.sessionIds ?? [])];
  const browserOutcome = outcomeOf(marks, keys);
  const browserRounds = roundsOf(marks, keys);
  const byHand = browserRounds || (app?.interviewRounds ?? 0);
  const meetings = meetingsOf(mail, app?.meetings);
  const phase: Phase = interviewAt || byHand || meetings.length ? 'interview' : talked ? 'talk' : sent ? 'sent' : app && !app.noFolder ? 'draft' : failed.length ? 'unfit' : 'fits';
  const userOutcome = newest([browserOutcome, app?.outcome].filter((o) => !!o));
  const resolution = resolve(newest([userOutcome, rejectedAt ? { kind: 'rejected' as const, at: rejectedAt } : undefined].filter((o) => !!o)), sent ? (appliedAt ?? mail[0]?.date) : undefined, invites.at(-1));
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
  const open = (sent || phase === 'talk' || phase === 'interview') && !resolution;
  const ahead = resolution ? undefined : nextMeeting(meetings, now);
  const meeting = ahead && { at: ahead.time, ...(ahead.by && { by: true }) };
  // Its own words when the model read them; before, a person's letter was taken to wait for an answer.
  // A receipt only when the model said it asks for a step (a link to click, a questionnaire: the user, 2026-12-08).
  const asks = (m: MailRef) => writerOf(m) !== 'me' && asksOf(m);
  // Right after an interview, with nothing new since, the move is the company's (the user, 2026-12-07): what a letter before it asked is done.
  // As an ISO time in UTC, as the letters' dates: compared as text.
  const past = newest(meetings.filter((m) => m.held || meetingEnd(m.time) < now).map((m) => ({ at: new Date(m.held || !m.time ? Date.parse(m.at) : meetingEnd(m.time)).toISOString() })))?.at ?? '';
  const reply = !resolution && !!lastLetter && asks(lastLetter) && lastLetter.date > past && !(notes[0] && notes[0].at > lastLetter.date);
  const own = meeting ? 'meeting' : reply ? 'reply' : phase === 'draft' ? 'draft' : undefined;
  // The user's word holds until something comes (but such a letter, nor "sent" marked by it) or is marked after it.
  const told = newest([{ at: (app?.appliedBy !== 'letter' && appliedAt) || '' }, { at: interviewAt ?? '' }, { at: rejectedAt ?? '' }, { at: past }, { at: lastLetter?.date ?? '' }])!.at;
  const news = newest([{ at: told }, { at: appliedAt ?? '' }, { at: mail.at(-1)?.date ?? '' }])!.at;
  const byHandTurn = !resolution && (sent || !!app) && app?.turn && app.turn.at > told ? app.turn.kind : undefined;
  const turn: Turn | undefined = resolution ? undefined : (byHandTurn ?? (meeting && !meeting.by ? 'meeting' : own ? 'me' : open ? 'them' : undefined));
  const heard = newest([{ at: news }, ...(byHandTurn ? [{ at: app!.turn!.at }] : [])])!.at;
  const waitingDays = open && (turn === 'them' || turn === 'both') && heard ? Math.max(0, Math.floor((now - Date.parse(heard)) / DAY)) : undefined;
  const todo: Todo | undefined =
    resolution ? undefined
    : turn === 'me' || turn === 'both' ? (own ?? 'mine')
    : turn === 'meeting' ? own
    : turn === 'them' ? ((waitingDays ?? 0) >= QUIET_DAYS ? 'quiet' : undefined)
    : phase === 'fits' ? 'fits' : undefined;
  return {
    id: app?.cvSessionId ?? app?.sessionIds[0] ?? main?.id ?? '',
    ids: [...new Set([...analyses.map((x) => x.id), ...(app?.sessionIds ?? [])])],
    company: app?.company || about?.company || '',
    title: app?.title || about?.title || '',
    phase,
    resolution,
    rounds: phase === 'interview' ? Math.max(1, byHand, meetings.filter((m) => tookPlace(m, now)).length) : 0,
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
    // Any interview is an answer too (a robot's invitation, one marked by hand): each round is a step of the funnel after "answered".
    answered: sent && (talked || phase === 'interview' || invites.length > 0 || !!rejectedAt),
    received: sent && mail.some((m) => m.kind === 'received'),
    interviewAt, rejectedAt, appliedAt,
    ...(meeting && { meeting }),
    manual: !!app?.manual,
    waitingDays,
    last: newest(events)!,
    letters: mail.length,
    note: notes[0],
    notes: notes.length,
    emails: [...new Set([...(app?.emails ?? []).map((e) => e.address), ...analyses.flatMap((x) => x.emails ?? []), ...mail.filter((m) => writerOf(m) !== 'me').flatMap((m) => emailsIn(m.from))])],
    location: about?.location ?? '',
    template: appTemplate(app, main?.template),
    analysed: !!main,
    ...(analyses.length && { analysedAt: analyses.map((x) => x.createdAt).sort()[0] }),
    failed,
    focus: main ? strengthIds().filter((id) => answerOf(main.result, id)?.answer === 'yes') : [],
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
interface WorkDay { day: Date; sent: number; other: number; came: number }

type WorkFields = Pick<Vacancy, 'appliedAt' | 'sent' | 'userOutcome' | 'phase' | 'failed' | 'analysedAt' | 'keys'>;
/** An outcome of the user's that is a decision (an offer is not). */
const decisionAt = (o: Outcome | undefined) => (o && o.at && o.kind !== 'offer' ? o.at : undefined);
/** When a vacancy not sent was decided: an outcome of the user's or the model's "not mine at all", whichever came first. */
const refusedAt = (v: WorkFields) => [decisionAt(v.userOutcome), v.phase === 'unfit' && v.failed.includes(notMineId() ?? '') ? v.analysedAt : undefined].filter((x): x is string => !!x).sort()[0];

/**
 * The user's work on each of the last days, the oldest first (the user's decision, 2026-12-08: every decision counts):
 * the applications sent (by their time), and the vacancies decided without one, on the day of the decision: an outcome
 * of the user's (not an offer), or the model's "not mine at all" (q1, on the day of its first analysis), whichever came
 * first. An outcome of a page never analysed (the Hirify window's "Not mine") counts too, once per click. `arrivals`: when the
 * Hirify bot's vacancies came.
 */
export function workByDay(list: WorkFields[], outcomes: Record<string, Outcome>, arrivals: string[], days: number, now = new Date()): WorkDay[] {
  const out = Array.from({ length: days }, (_, i) => ({ day: new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1 - i)), sent: 0, other: 0, came: 0 }));
  const byDay = new Map(out.map((d) => [d.day.toDateString(), d]));
  const dayOf = (at: string | undefined) => (at ? byDay.get(new Date(at).toDateString()) : undefined);
  for (const at of arrivals) {
    const d = dayOf(at);
    if (d) d.came++;
  }
  for (const v of list) {
    if (v.sent) {
      const d = dayOf(v.appliedAt);
      if (d) d.sent++;
      continue;
    }
    const d = dayOf(refusedAt(v));
    if (d) d.other++;
  }
  // One click keeps its outcome under every key it was given (a page, the analysis): counted once, and not again when
  // one of them is a vacancy's.
  const known = new Set(list.flatMap((v) => v.keys));
  const entries = Object.entries(outcomes);
  const counted = new Set(entries.filter(([k]) => known.has(k)).map(([, o]) => o.at));
  const loose = new Set(entries.filter(([k]) => !known.has(k)).map(([, o]) => decisionAt(o)).filter((x): x is string => !!x && !counted.has(x)));
  for (const at of loose) {
    const d = dayOf(at);
    if (d) d.other++;
  }
  return out;
}

export interface Share {
  key: string;
  sent: number;
  answered: number;
  interview: number;
  rejected: number;
}

/** The sent applications by what `keysOf` says of them, the most numerous first. */
export function shares(list: Vacancy[], keysOf: (v: Vacancy) => string[]): Share[] {
  const all = new Map<string, Share>();
  for (const v of list.filter((x) => x.sent))
    for (const key of keysOf(v)) {
      const s = all.get(key) ?? { key, sent: 0, answered: 0, interview: 0, rejected: 0 };
      s.sent++;
      s.answered += Number(v.answered);
      s.interview += Number(v.phase === 'interview');
      s.rejected += Number(v.resolution === 'rejected');
      all.set(key, s);
    }
  return [...all.values()].sort((a, b) => b.sent - a.sent || a.key.localeCompare(b.key));
}

export interface FunnelStep {
  step: 'sent' | 'answered' | 'interview';
  /** Of an interview: the round, from 1 (the user's decision, 2026-12-05: a step for each). */
  round?: number;
  count: number;
  /** Those that ended at this step, by how: they got this far and no further. */
  ended: Partial<Record<Resolution, number>>;
}

/** How far the vacancies got, each step a part of the one before; an interview counts once held, whatever came after; then each round. */
export function funnel(list: Vacancy[]): FunnelStep[] {
  const sent = list.filter((v) => v.sent);
  const answered = sent.filter((v) => v.answered);
  const rounds = Math.max(0, ...sent.map((v) => v.rounds));
  const reached = (n: number) => sent.filter((v) => v.rounds >= n);
  const ended = (at: Vacancy[], next: Vacancy[]) => {
    const out: FunnelStep['ended'] = {};
    for (const v of at) if (v.resolution && !next.includes(v)) out[v.resolution] = (out[v.resolution] ?? 0) + 1;
    return out;
  };
  return [
    { step: 'sent', count: sent.length, ended: ended(sent, answered) },
    { step: 'answered', count: answered.length, ended: ended(answered, reached(1)) },
    ...Array.from({ length: Math.max(1, rounds) }, (_, i) => ({ step: 'interview' as const, round: i + 1, count: reached(i + 1).length, ended: ended(reached(i + 1), reached(i + 2)) })),
  ];
}

/**
 * The newest outcome, if it is still in effect: an interview after it takes it back (not an offer), and so does a sending after an
 * outcome that is no answer to one ("Not mine", "Duplicate", "Taken down", "Does not work": the user applied after all).
 */
function resolve(last: { kind: Resolution; at: string } | undefined, sentAt?: string, interviewAt?: string): Resolution | undefined {
  if (!last) return undefined;
  if (last.kind !== 'offer' && interviewAt && interviewAt > last.at) return undefined;
  if ((last.kind === 'notMine' || last.kind === 'duplicate' || last.kind === 'gone' || last.kind === 'broken') && sentAt && sentAt > last.at) return undefined;
  return last.kind;
}

/** The search by words over vacancies, by e-mail addresses too: with the dots before the @ or without (`addressKey`; Gmail's list leaves them out). */
export const foundBy = (query: string, v: Pick<Vacancy, 'company' | 'title' | 'emails'>, ...more: (string | undefined)[]): boolean =>
  query.split(/\s+/).every((w) => hasWords(w, v.company, v.title, ...v.emails, ...more) || (w.includes('@') && hasWords(addressKey(w), ...v.emails.map(addressKey))));
