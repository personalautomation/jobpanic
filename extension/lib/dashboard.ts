// Every vacancy with what is known about it, for the dashboard. Made in the browser from its own copies, so it works
// without the companion.
import { type AnalysisResult, type QuestionId, type Template, failedFilters, templateOfFile } from '../../shared/analysis.ts';
import { sameCompany } from '../../shared/company.ts';
import type { MailKind, MailRef } from '../../shared/mail.ts';
import { sumCosts } from '../../shared/price.ts';
import { writerOf } from '../../shared/mail-address.ts';
import { type Note, mergeNotes } from '../../shared/notes.ts';
import { canonicalUrl, hostOf, vacancyLinks } from '../../shared/urls.ts';
import type { Application, SessionMeta } from './companion.ts';

/**
 * How far a vacancy is; each has one. sent: no answer but an automatic one; talk: somebody wrote; draft: not sent; fits, unfit: only
 * analysed (unfit also when the user marked it "Not mine"); duplicate: marked so by the user (applied before, nothing to do), unless it was sent after all.
 */
export type Stage = 'interview' | 'talk' | 'sent' | 'duplicate' | 'draft' | 'fits' | 'rejected' | 'unfit' | 'gone';
/** What the user can do about it. Never "mark it as sent": what proves it was sent marks it (shared/marks.ts sentByProof). reply: the last letter is a person's, and there is neither an answer (as far as is saved) nor a later note; quiet: nothing for a week. */
export type Todo = 'reply' | 'draft' | 'quiet' | 'fits';
export type Focus = 'ai' | 'dwh' | 'pharma' | 'finance';

const FOCUS: Record<Focus, QuestionId> = { ai: 'q4', dwh: 'q5', pharma: 'q6', finance: 'q7' };
const DAY = 86_400_000;
export const QUIET_DAYS = 7;

export interface Analysis {
  id: string;
  clientId?: string;
  url: string;
  createdAt: string;
  result: AnalysisResult;
  template: Template;
  /** The original posting found from it (its `source.json`): an analysis of that page is the same vacancy. */
  sourceUrl?: string;
}

export interface Vacancy {
  /** Its page is opened by it. */
  id: string;
  /** Every analysis of it and its application's ids: removing it removes them all. */
  ids: string[];
  company: string;
  title: string;
  stage: Stage;
  todo?: Todo;
  /** Marked as sent, or known to be: the company confirmed, invited or refused, or the user wrote to it. */
  sent: boolean;
  /** A person wrote, invited or refused (not an automatic "received"). */
  answered: boolean;
  /** An automatic "received" came. */
  received: boolean;
  interviewAt?: string;
  rejectedAt?: string;
  appliedAt?: string;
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
  emails: string[];
  location: string;
  /** The resume's; without one, what the analysis suggests. */
  template?: Template;
  /** Without an analysis (added by hand) the filters and the focus are not known. */
  analysed: boolean;
  /** The filters it did not pass. */
  failed: QuestionId[];
  /** The user marked it "Not mine". */
  notMine: boolean;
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
  /** Its vacancy folder exists: it can be opened. */
  folder: boolean;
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
  /** The canonical addresses and analysis ids the user marked "Duplicate" (`lib/duplicates.ts`). */
  duplicates?: string[];
  /** Those the user marked "Not mine" (`lib/duplicates.ts`): unfit, whatever the analysis said, unless sent after all. */
  notMine?: string[];
  /** Those the user marked "Taken down" (`lib/duplicates.ts`): no longer open, nothing to do, unless sent after all. */
  gone?: string[];
}

/**
 * It has its outcome (the user's decisions, 2026-12-04): sent, a duplicate, taken down, "Not mine" marked by the user, or
 * the model's "not mine at all" (q1 no). Another filter failed is no outcome: the user is asked (their report, 2026-12-04).
 */
export const isDecided = (v: Pick<Vacancy, 'sent' | 'stage' | 'notMine' | 'failed'>): boolean =>
  v.sent || v.stage === 'duplicate' || v.stage === 'gone' || (v.stage === 'unfit' && (v.notMine || v.failed.includes('q1')));

const newest = <T extends { at: string }>(list: T[]): T | undefined => [...list].sort((a, b) => b.at.localeCompare(a.at))[0];

/** An analysis belongs to the application that lists it, else has its address. The rest with one address and company are one vacancy. */
export function vacancies({ applications, analyses, notes, costs = [], duplicates = [], notMine = [], gone = [] }: Source, now = Date.now()): Vacancy[] {
  const groups = new Map<Application, Analysis[]>(applications.map((a) => [a, []]));
  const loose: Analysis[][] = [];
  for (const x of [...analyses].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const url = canonicalUrl(x.url);
    const app =
      applications.find((a) => a.sessionIds.some((id) => id === x.id || id === x.clientId)) ??
      (url ? applications.find((a) => a.urls?.some((u) => canonicalUrl(u) === url)) : undefined);
    const same = !app && url ? loose.find(([y]) => canonicalUrl(y!.url) === url && sameCompany(y!.result.vacancy.company, x.result.vacancy.company)) : undefined;
    if (app) groups.get(app)!.push(x);
    else if (same) same.push(x);
    else loose.push([x]);
  }
  // An analysis of an original posting found from another one joins that one's vacancy, also without a folder.
  const origins = (list: Analysis[]) => list.flatMap((y) => (y.sourceUrl ? [canonicalUrl(y.sourceUrl)] : []));
  for (const g of [...loose]) {
    const home = [...groups.values(), ...loose].find((h) => h !== g && g.some((x) => origins(h).includes(canonicalUrl(x.url))));
    if (!home) continue;
    home.push(...g);
    home.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    loose.splice(loose.indexOf(g), 1);
  }
  const notesOf = (list: Analysis[], app?: Application) => mergeNotes(...[...list.map((x) => x.id), ...(app?.sessionIds ?? [])].map((id) => (Object.hasOwn(notes, id) ? notes[id] : [])), app?.notes);
  const all = [
    ...[...groups].map(([app, list]) => ({ ...vacancy(list, notesOf(list, app), now, app, duplicates, notMine, gone), ...costOf(costs, list, app) })),
    ...loose.map((list) => ({ ...vacancy(list, notesOf(list), now, undefined, duplicates, notMine, gone), ...costOf(costs, list) })),
  ];
  for (const v of all) v.sameCompany = all.filter((x) => x !== v && x.sent && sameCompany(x.company, v.company)).length;
  return all;
}

/**
 * The application's cost as the companion counts it (all its analyses, their searches and chats), else the sum of its
 * analyses' own. A manual application without an analysis cost nothing.
 */
export function costOf(rows: CostRow[], analyses: Analysis[], app?: Application): Pick<Vacancy, 'costUsd' | 'costApprox'> {
  const rowOf = (id: string) => rows.find((r) => r.id === id || r.clientId === id);
  const own = [...new Set([...analyses.flatMap((x) => [x.id, x.clientId ?? '']), ...(app?.sessionIds ?? [])])].filter(Boolean);
  const found = own.map(rowOf).filter((r): r is CostRow => !!r);
  const costApprox = found.some((r) => r.provider === 'subscription');
  const whole = app?.folder ? found.find((r) => r.application && r.applicationCostUsd != null) : undefined;
  if (whole) return { costUsd: whole.applicationCostUsd, costApprox };
  if (!analyses.length) return { costUsd: app?.manual && !found.length ? 0 : null, costApprox };
  return { costUsd: sumCosts(analyses.map((x) => rowOf(x.id)?.costUsd ?? (x.clientId ? rowOf(x.clientId)?.costUsd : undefined))), costApprox };
}

function vacancy(analyses: Analysis[], notes: Note[], now: number, app?: Application, duplicates: string[] = [], notMine: string[] = [], gone: string[] = []): Omit<Vacancy, 'costUsd' | 'costApprox'> {
  const main = analyses.find((x) => x.id === app?.cvSessionId) ?? analyses[0];
  const about = main?.result.vacancy;
  const mail = [...(app?.mail ?? [])].sort((a, b) => a.date.localeCompare(b.date));
  const fromPerson = (m: MailRef) => m.kind !== 'received' && writerOf(m) === 'person';
  const { interviewAt, rejectedAt, appliedAt } = app ?? {};
  const marked = app?.status === 'applied';
  // Also before the copy has the mark that proof sets (sentByProof).
  const sent = marked || !!rejectedAt || !!interviewAt || mail.some((m) => m.kind === 'received' || writerOf(m) === 'me');
  const failed = main ? failedFilters(main.result) : [];
  const talked = mail.some(fromPerson);
  /** What the user's marks in the browser are kept by. */
  const keys = [...analyses.flatMap((x) => [x.url && canonicalUrl(x.url), x.id, x.clientId]), ...(app?.urls ?? []).map(canonicalUrl), ...(app?.sessionIds ?? [])];
  const markedNotMine = keys.some((k) => !!k && notMine.includes(k));
  const stage: Stage =
    rejectedAt && !(interviewAt && interviewAt > rejectedAt) ? 'rejected'
    : interviewAt ? 'interview'
    : talked ? 'talk'
    : sent ? 'sent'
    : keys.some((k) => k && gone.includes(k)) ? 'gone'
    : keys.some((k) => k && duplicates.includes(k)) ? 'duplicate'
    : markedNotMine ? 'unfit'
    : app ? 'draft'
    : failed.length ? 'unfit' : 'fits';
  const events: Vacancy['last'][] = [
    ...mail.map((m) => ({ at: m.date, what: m.kind, mine: writerOf(m) === 'me' })),
    // After the letters: of the same moment the mark's letter is named, with who wrote it.
    ...(['interview', 'rejected'] as const).map((what) => ({ at: app?.[`${what}At`] ?? '', what })),
    { at: appliedAt ?? '', what: 'applied' },
    { at: app?.readyAt ?? '', what: 'ready' },
    { at: app?.createdAt ?? '', what: 'folder' },
    ...analyses.map((x) => ({ at: x.createdAt, what: 'analysis' as const })),
    ...notes.map((n) => ({ at: n.at, what: 'note' as const })),
  ];
  const lastLetter = mail.at(-1);
  const open = sent && (stage === 'sent' || stage === 'talk' || stage === 'interview');
  const reply = (stage === 'talk' || stage === 'interview') && !!lastLetter && fromPerson(lastLetter) && !(notes[0] && notes[0].at > lastLetter.date);
  const heard = newest([{ at: appliedAt ?? '' }, { at: interviewAt ?? '' }, ...mail.map((m) => ({ at: m.date }))])!.at;
  const waitingDays = open && !reply && heard ? Math.max(0, Math.floor((now - Date.parse(heard)) / DAY)) : undefined;
  return {
    id: app?.cvSessionId ?? app?.sessionIds[0] ?? main?.id ?? '',
    ids: [...new Set([...analyses.map((x) => x.id), ...(app?.sessionIds ?? [])])],
    company: app?.company || about?.company || '',
    title: app?.title || about?.title || '',
    stage,
    todo: reply ? 'reply' : stage === 'draft' || stage === 'fits' ? stage : (waitingDays ?? 0) >= QUIET_DAYS ? 'quiet' : undefined,
    sent,
    answered: sent && (talked || !!interviewAt || !!rejectedAt),
    received: sent && mail.some((m) => m.kind === 'received'),
    interviewAt, rejectedAt, appliedAt,
    manual: !!app?.manual,
    waitingDays,
    last: newest(events)!,
    letters: mail.length,
    note: notes[0],
    notes: notes.length,
    emails: (app?.emails ?? []).map((e) => e.address),
    location: about?.location ?? '',
    template: app?.cvFile ? templateOfFile(app.cvFile) : main?.template,
    analysed: !!main,
    failed,
    notMine: markedNotMine,
    focus: main ? (Object.keys(FOCUS) as Focus[]).filter((f) => main.result.answers[FOCUS[f]]?.answer === 'yes') : [],
    site: hostOf(main?.url.startsWith('linkedin:') ? 'https://linkedin.com' : (main?.url ?? app?.urls?.[0] ?? '')),
    links: vacancyLinks(app, ...analyses.map((x) => x.url)),
    sameCompany: 0,
    application: !!app,
    folder: !!app?.folder,
    marked,
  };
}

/** How many were sent on each of the last days (the browser's own), the oldest first. */
export function sentByDay(list: Pick<Vacancy, 'appliedAt' | 'sent'>[], days: number, now = new Date()): { day: Date; count: number }[] {
  const out = Array.from({ length: days }, (_, i) => ({ day: new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1 - i)), count: 0 }));
  for (const v of list) {
    const at = v.sent && v.appliedAt ? new Date(v.appliedAt) : undefined;
    const found = at && out.find(({ day }) => day.toDateString() === at.toDateString());
    if (found) found.count++;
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
      s.interview += Number(v.stage === 'interview');
      s.rejected += Number(!!v.rejectedAt);
      all.set(key, s);
    }
  return [...all.values()].sort((a, b) => b.sent - a.sent || a.key.localeCompare(b.key));
}

export interface FunnelStep {
  step: 'all' | 'sent' | 'answered' | 'interview';
  count: number;
  /** Refused at this step: it got this far and no further. */
  refused: number;
}

/** How far the vacancies got, each step a part of the one before; an interview counts once held, refused after or not. */
export function funnel(list: Vacancy[]): FunnelStep[] {
  const sent = list.filter((v) => v.sent);
  const answered = sent.filter((v) => v.answered);
  const interview = sent.filter((v) => v.interviewAt);
  return [
    { step: 'all', count: list.length, refused: 0 },
    { step: 'sent', count: sent.length, refused: sent.filter((v) => v.rejectedAt && !v.answered).length },
    { step: 'answered', count: answered.length, refused: answered.filter((v) => v.rejectedAt && !v.interviewAt).length },
    { step: 'interview', count: interview.length, refused: interview.filter((v) => v.stage === 'rejected').length },
  ];
}
