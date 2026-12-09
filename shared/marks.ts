// The marks on a vacancy ("Application sent", "Interview", "Rejected"): the user's clicks, and for the last two also
// letters (companion/src/mail-save.ts setMark: a letter's date is its time, so a later click wins). Clicks can be made without the companion:
// the extension keeps them and sends them later. For those the later change wins, by the same rule on both sides.
// "Application sent" is also set by what proves it (sentByProof: letters, a refusal, an interview), until the user clicks it either way.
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
const USER_OUTCOMES = ['duplicate', 'notMine', 'gone', 'offer', 'withdrawn'] as const;
export type UserOutcome = (typeof USER_OUTCOMES)[number];
export interface Outcome {
  kind: UserOutcome;
  /** When it was set; '' for the marks made before outcomes had times (older than anything). */
  at: string;
}

/**
 * Whose move it is, set by hand (the user's decisions, 2026-12-07: "Ждём их" and "Ждём меня" are two switches, so both is
 * waiting for each other and neither an interview ahead): in effect until a letter or a mark after it (the extension's lib/dashboard.ts).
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

/**
 * The user's marks of no folder, kept in the browser and as <root>/user-marks.json (the extension's lib/user-data.ts, the
 * companion's user-marks.ts): outcomes and rounds by the vacancy's keys (canonical addresses, analysis ids), Hirify's "Later".
 */
/** "Later" of the Hirify window (the user's decision, 2026-12-09: an attribute of the vacancy, as its outcome): put off, to come back to. */
export interface Later {
  at: string;
  title: string;
  /** The page to open: Hirify's, or the letter's thread. */
  url: string;
  /** Its analysis, when it had one. */
  id?: string;
}

export interface UserMarks {
  /** When the browser last changed any of it; '' for a copy made before it was kept. */
  changedAt: string;
  outcomes: Record<string, Outcome>;
  rounds: Record<string, number>;
  /** By the vacancy's keys (its addresses and analyses), as the outcomes. */
  later?: Record<string, Later>;
  /** The list of the older builds (until 2026-12-09), turned into `later` when read. */
  hirifyLater?: unknown[];
}

export const isUserMarks = (x: unknown): x is UserMarks => {
  const d = x as UserMarks;
  return !!d && typeof d.changedAt === 'string' && typeof d.outcomes === 'object' && !!d.outcomes && Object.values(d.outcomes).every(isOutcome) && typeof d.rounds === 'object' && !!d.rounds && (d.later === undefined || (typeof d.later === 'object' && !!d.later)) && (d.hirifyLater === undefined || Array.isArray(d.hirifyLater));
};

export interface Markable {
  status: ApplicationStatus;
  readyAt?: string;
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
