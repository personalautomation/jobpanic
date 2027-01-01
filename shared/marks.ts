// The marks on a vacancy ("Application sent", "Interview", "Rejected"): the user's clicks, and for the last two also
// letters (companion/src/mail-save.ts setMark: a letter's date is its time, so a later click wins). Clicks can be made without the companion:
// the extension keeps them and sends them later. For those the later change wins, by the same rule on both sides.
// "Application sent" is also set by what proves it (sentByProof: letters, a refusal, an interview), until the user clicks it either way.
import { stamp } from './stamp.ts';
import type { MailRef } from './mail.ts';
import { writerOf } from './mail-address.ts';

export type ApplicationStatus = 'prepared' | 'ready' | 'applied';

export interface Mark {
  /** Session id, or the clientId of an analysis the companion has not saved yet. */
  id: string;
  kind: 'applied' | 'interview' | 'rejected';
  value: boolean;
  /** ISO time of the click. */
  at: string;
}

/** The user's own outcomes of a vacancy (the user's decisions, 2026-12-05): one at a time, a new one replaces the old. */
const USER_OUTCOMES = ['duplicate', 'notMine', 'gone', 'broken', 'offer', 'withdrawn'] as const;
export type UserOutcome = (typeof USER_OUTCOMES)[number];
export interface Outcome {
  kind: UserOutcome;
  /** When it was set; '' for the marks made before outcomes had times (older than anything). */
  at: string;
}

/**
 * An outcome no longer in effect: an interview after it takes it back (not an offer), and so does a sending after an outcome that
 * is no answer to one ("Not mine", "Duplicate", "Taken down", "Does not work": the user applied after all).
 */
export const takenBack = (o: { kind: string; at: string }, sentAt = '', interviewAt = ''): boolean =>
  (o.kind !== 'offer' && interviewAt > o.at) || (['notMine', 'duplicate', 'gone', 'broken'].includes(o.kind) && sentAt > o.at);

/**
 * Whose move it is, set by hand (the user's decisions, 2026-12-07: "Ждём их" and "Ждём меня" are two switches, so both is
 * waiting for each other and neither an interview ahead): in effect until a letter (but an automatic one that asks for nothing) or a mark after it (the extension's lib/dashboard.ts).
 */
export const TURNS = ['them', 'me', 'both', 'meeting'] as const;
export interface Turn {
  kind: (typeof TURNS)[number];
  at: string;
}

/** An interview the user added to the timeline by hand, at its time (ahead or past). */
export interface HandMeeting {
  /** Made in the page. */
  id: string;
  at: string;
  /** When it was added. */
  addedAt?: string;
}

/**
 * When it says they invited: when it was added (older ones: their time). One moment for everything (the user's decision, 2026-12-08,
 * after three review rounds of times ahead): the proof of sending, an answer, and what it reopens (an outcome set before it).
 */
export const handInvitedAt = (m: HandMeeting): string => m.addedAt ?? m.at;

export const isHandMeetings = (l: unknown): l is HandMeeting[] =>
  Array.isArray(l) && l.length <= 50 && l.every((m) => typeof m?.id === 'string' && /^[\w-]{1,64}$/.test(m.id) && typeof m.at === 'string' && !Number.isNaN(Date.parse(m.at)) && (m.addedAt === undefined || (typeof m.addedAt === 'string' && !Number.isNaN(Date.parse(m.addedAt)))));

export const isTurn = (t: unknown): t is Turn => {
  const x = t as Turn;
  return !!x && TURNS.includes(x.kind) && typeof x.at === 'string' && !Number.isNaN(Date.parse(x.at));
};

export const isOutcome = (o: unknown): o is Outcome => {
  const x = o as Outcome;
  return !!x && USER_OUTCOMES.includes(x.kind) && typeof x.at === 'string' && (x.at === '' || !Number.isNaN(Date.parse(x.at)));
};

/** "Later" of the Hirify window (the user's decision, 2026-12-09: an attribute of the vacancy, as its outcome): put off, to come back to. */
export interface Later {
  at: string;
  title: string;
  /** The page to open: Hirify's, or the letter's thread. */
  url: string;
  /** Its analysis, when it had one. */
  id?: string;
}

/**
 * The user's marks of no folder, by the vacancy's keys (canonical addresses, analysis ids): outcomes, rounds, Hirify's
 * "Later". The browser's copy (the extension's lib/user-data.ts) of the companion's table `user_mark` (its user-marks.ts).
 */
export interface UserMarks {
  outcomes: Record<string, Outcome>;
  rounds: Record<string, number>;
  later: Record<string, Later>;
}

/** One of them: a row of that table. What is taken away is a change too (`value` null), or another browser would bring it back. */
export interface UserMark {
  key: string;
  what: keyof UserMarks;
  /** When it was changed: the later one wins. '' of outcomes made before they had times. */
  at: string;
  value: Outcome | number | Later | null;
}

export const isUserMark = (x: unknown): x is UserMark => {
  const m = x as UserMark;
  return !!m && typeof m.key === 'string' && !!m.key && typeof m.at === 'string' && ['outcomes', 'rounds', 'later'].includes(m.what)
    && (m.value === null || (m.what === 'outcomes' ? isOutcome(m.value) : m.what === 'rounds' ? Number.isInteger(m.value) : typeof (m.value as Later).url === 'string'));
};

/** What the companion answers: the rows changed after `since` (its counter), and the counter now. */
export interface UserMarksAnswer {
  rows: UserMark[];
  seq: number;
  /** When the copy of before the table (one document, until 2026-12-27) was last changed. */
  from: string;
}

export interface Markable {
  status: ApplicationStatus;
  readyAt?: string;
  /** The accept wrote no PDF (held by a viewer): an older one may be left under its name. */
  noPdf?: boolean;
  appliedAt?: string;
  /** "Sent" was set by proof (sentByProof), not clicked: 'letter' by a letter, 'mark' by a refusal or an interview; `appliedAt` is the earliest one's date. */
  appliedBy?: 'letter' | 'mark';
  /** Invited to an interview (independent of status). */
  interviewAt?: string;
  /** The company refused (independent of status). */
  rejectedAt?: string;
  /** Time of the last click on each mark, also when it was taken back (older files lack them). */
  appliedChangedAt?: string;
  interviewChangedAt?: string;
  rejectedChangedAt?: string;
  /** The user's outcome (the extension weighs it against the refusal and the interview by time). */
  outcome?: Outcome;
  /** Interview rounds set by hand before they were counted from the timeline (2026-12-07): the count is at least this. */
  interviewRounds?: number;
  /** Whose move it is, set by hand. */
  turn?: Turn;
  /** Interviews added by hand. */
  meetings?: HandMeeting[];
}

type Marked = Pick<Markable, 'outcome' | 'rejectedAt' | 'appliedAt' | 'interviewAt' | 'meetings'> & { mail?: Pick<MailRef, 'kind' | 'date'>[] };

/**
 * When the company last refused or invited: a mark keeps its first letter's date, but the last letter decides between the two (invited,
 * refused, invited again: the user's decision, 2026-12-28), so it is read from the letters. '' without the mark (none, or taken back).
 */
function lastOf(a: Marked, kind: 'rejected' | 'interview'): string {
  const first = a[`${kind}At`];
  return first ? [first, ...(a.mail ?? []).filter((m) => m.kind === kind).map((m) => m.date)].sort().at(-1)! : '';
}
/** Interviews added by hand too. */
export const lastInvite = (a: Marked): string => [lastOf(a, 'interview'), ...(a.meetings ?? []).map(handInvitedAt)].sort().at(-1)!;

/** Refused, and not invited after it: the mark as its button shows it (a click on one a later invitation took back sets it anew). */
export const refusedNow = (a: Marked): boolean => !!a.rejectedAt && lastInvite(a) <= lastOf(a, 'rejected');

/** The newest outcome and its time, a refusal too, while it is in effect (`takenBack`). The dashboard gives the outcome kept in the browser and the sending it knows of. */
export function outcomeNow(a: Marked, user = a.outcome, sentAt = a.appliedAt): { kind: UserOutcome | 'rejected'; at: string } | undefined {
  const refusedAt = lastOf(a, 'rejected');
  const last = refusedAt && !(user && user.at > refusedAt) ? { kind: 'rejected' as const, at: refusedAt } : user;
  return last && !takenBack(last, sentAt, lastInvite(a)) ? last : undefined;
}
/** Whether the application is over: the mail check no longer follows it. */
export const isClosed = (a: Marked): boolean => !!outcomeNow(a);

/** A mark that waited: applied unless a later change is there already; returns whether it was applied. */
export function applyMark(app: Markable, m: Pick<Mark, 'kind' | 'value' | 'at'>): boolean {
  // A mark the letters set is the user's to change, whenever they clicked.
  const last = m.kind === 'applied' && app.appliedBy ? undefined : (app[`${m.kind}ChangedAt`] ?? app[`${m.kind}At`]);
  if (last && m.at <= last) return false;
  applyClick(app, m);
  return true;
}

/** A click made now: always applied, also when the clock went back after the last one. */
export function applyClick(app: Markable, m: Pick<Mark, 'kind' | 'value' | 'at'>): void {
  app[`${m.kind}ChangedAt`] = m.at;
  if (m.kind !== 'applied') {
    if (m.value) app[`${m.kind}At`] = m.at;
    else delete app[`${m.kind}At`];
    return;
  }
  delete app.appliedBy;
  if (m.value) {
    app.status = 'applied';
    app.appliedAt = m.at;
  } else {
    app.status = app.readyAt ? 'ready' : 'prepared';
    delete app.appliedAt;
  }
}

type SavedLetter = { kind: string; from: string; url: string; date: string };

/** The first letter that says the application was sent: a receipt, a refusal, an invitation, or the user's own letter. */
const sentLetter = (mail: SavedLetter[] = []): SavedLetter | undefined =>
  [...mail].sort((a, b) => a.date.localeCompare(b.date)).find((m) => m.kind !== 'other' || writerOf(m) === 'me');

/** What says it was sent without its mark: the first such letter, a refusal or an interview (clicked, by a letter or added by hand); the earliest. */
function proofOf(app: Markable & { mail?: SavedLetter[] }): { at: string; by: 'letter' | 'mark' } | undefined {
  const letter = sentLetter(app.mail);
  // An interview added by hand in the timeline proves it as the mark does, from when it says they invited. A mark's date is never
  // ahead (the companion refuses it).
  const mark = [app.interviewAt, app.rejectedAt, ...(app.meetings ?? []).map(handInvitedAt)].filter((x): x is string => !!x).sort()[0];
  if (letter && !(mark && mark < letter.date)) return { at: letter.date, by: 'letter' };
  return mark ? { at: mark, by: 'mark' } : undefined;
}

/**
 * "Sent" by what proves it (the user's decisions, 2026-12-02: a refusal, an interview, a receipt or the user's own
 * letter means it was sent, so it is never left for the user to mark): as long as the user has not clicked the mark
 * either way, it follows them, with the earliest one's date, and goes when they go (a conversation taken away, a mark
 * taken back). Nothing is closed in Explorer or Word, as a click does. Returns whether it changed.
 */
export function sentByProof(app: Markable & { mail?: SavedLetter[] }): boolean {
  if (app.appliedChangedAt || (app.status === 'applied' && !app.appliedBy)) return false;
  const proof = proofOf(app);
  if (proof) {
    if (app.status === 'applied' && app.appliedAt === proof.at && app.appliedBy === proof.by) return false;
    app.status = 'applied';
    app.appliedAt = proof.at;
    app.appliedBy = proof.by;
    return true;
  }
  if (!app.appliedBy) return false;
  app.status = app.readyAt ? 'ready' : 'prepared';
  delete app.appliedAt;
  delete app.appliedBy;
  return true;
}

/** The others need the vacancy's folder, which "Application sent" may create: that goes first. */
export const inOrder = (marks: Mark[]): Mark[] =>
  [...marks].sort((a, b) => a.kind.localeCompare(b.kind) || a.at.localeCompare(b.at));

export const isMark = (v: any): v is Mark =>
  typeof v?.id === 'string' && ['applied', 'interview', 'rejected'].includes(v.kind) && typeof v.value === 'boolean' && typeof v.at === 'string' && !Number.isNaN(Date.parse(v.at));

/** Sorts the applications begun anew (`again`) first, the newest first, the others in their order: a search by address finds them before the one sent. */
export const begunAnewFirst = (a: { again?: true; createdAt: string }, b: { again?: true; createdAt: string }): number =>
  (b.again ? b.createdAt : '').localeCompare(a.again ? a.createdAt : '');

/**
 * The analyses made after the application was sent (an analysis's id starts with its local time, a manual one has none): the vacancy posted again, or
 * analysed again to apply once more. None when nothing would stay with the application sent. «Новый отклик» takes them (companion/src/again.ts).
 */
export function analysedAfterSent(app: { status: ApplicationStatus; appliedAt?: string; appliedChangedAt?: string; sessionIds: string[] }): string[] {
  const sent = [app.appliedAt ?? '', app.appliedChangedAt ?? ''].sort().at(-1);
  if (app.status !== 'applied' || !sent) return [];
  const at = stamp(new Date(sent));
  const later = app.sessionIds.filter((id) => /^\d{4}-\d\d-\d\d_/.test(id) && id.slice(0, 17) > at);
  return later.length < app.sessionIds.length ? later : [];
}
