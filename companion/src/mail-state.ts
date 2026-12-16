import { config } from '../../shared/config.ts';
import { DEFAULT_CONFIG } from '../../shared/default-config.ts';
import fs from 'node:fs';
import { tr } from '../../shared/i18n.ts';
import path from 'node:path';
import { type AuditEntry, type MailBrief, type MailKind, type MailOffer, type MailQuestion, type MailRef, type MailReport, isGmail, offerUrl, inTelegram } from '../../shared/mail.ts';
import { NOBODY, addressKey, addressesIn, mailboxOf, ownAddresses } from '../../shared/mail-address.ts';
import { audit as auditJournal } from './audit.ts';
import { type ApplicationRef, reportedOf, shownSession } from './applications.ts';
import type { Gmail } from './gmail.ts';
import type { HirifyApplication, HirifySkipped, TelegramChatLink, TelegramThread } from '../../shared/telegram.ts';
import { canonicalUrl } from '../../shared/urls.ts';
import { readDoc, readIn, store, write, writeDoc } from './store.ts';

export interface Letter {
  id: string;
  threadId: string;
  url: string;
  date: string;
  from: string;
  to: string[];
  subject: string;
  text: string;
  attachments: string[];
  /** Calendar invitations attached (.ics), as Gmail lists them: their times are added to the text by `addInvites`. */
  invites?: { id: string; filename: string; mimeType: string }[];
  /** Written by the user. */
  sent: boolean;
}

/** The model's answer about a letter besides its kind. */
export type Facts = { asks: boolean; meeting: string; deadline: boolean; held: boolean; cancelled: boolean; unsure: boolean };

export type JudgedLetter = Letter & { kind: MailKind; sure: boolean } & Pick<MailRef, 'asks' | 'meeting'>;

export interface Question {
  id: string;
  /** An analysis of the application: its folder can be renamed. */
  application: string;
  linked: boolean;
  /** Those to save, or the one to mark. */
  letters: JudgedLetter[];
}

export interface State {
  /** The day of the last check in which everything worked. */
  until?: string;
  /** Letters already dealt with. */
  seen: string[];
  questions: Question[];
  /** "thread application" of each no: not linked by the address, nor asked again when the thread gets a new letter. */
  refused?: string[];
  /** The same of each thread read again for its address, whatever came of it: once is enough. */
  revisited?: string[];
  /** Letters the user took away from their vacancies; their texts stay in the database (letter_text), by message id. */
  unlinked?: MailRef[];
  /** RULES of the last check in which everything worked. */
  rules?: number;
  /** Of the last check that did something. */
  report?: MailReport;
  /**
   * Letters about work to get the label of the configuration (gmailLabel) in Gmail (tried again by each check); `workLabel` is its id, `workLabelName` its name then. One by one:
   * Gmail refuses label_thread for many threads ("The caller does not have permission"), never label_message. A string: the id
   * of a thread from before, which is its first letter's.
   */
  toLabel?: (string | MailBrief)[];
  workLabel?: string;
  workLabelName?: string;
  /**
   * Hirify's refusals of applications that are no vacancy here (sent on Hirify without an analysis): to the trash in Gmail
   * (the user's decision, 2026-12-03), their texts saved first (letter_text); tried again by each check. Kept once
   * trashed (`trash` its time): one taken back from the trash is never trashed again.
   */
  trashLoose?: MailRef[];
  /** The threads linked before labels were set have been given theirs. */
  labeledOld?: boolean;
  /**
   * When Hirify's bot in Telegram was last read with every message judged: the next reading starts a day before it
   * (the first one at the first application). Its own: a broken Telegram does not hold Gmail's days back.
   */
  telegramUntil?: string;
  /** Letters offering a job (the model's `offer`), for the Hirify window's queue; a decided one stays, so it is not added again. */
  offers?: MailOffer[];
  /** The user's mailbox, as Gmail's links name it (dots and all): never a contact of a vacancy (`knownMailbox`, `ownOf`). */
  mailbox?: string;
  /** The user's other addresses, those in the master resumes (as keys), set by each check: never a contact either (`ownOf`). */
  addresses?: string[];
}

/** The model's answer about one thread. */
export interface Judgement {
  thread: number;
  /** Number in the list, 0: none. */
  application: number;
  sure: boolean;
  /** About the job search at all: gets the label, also when it is about no application. */
  work?: boolean;
  /** A job offered to the user personally (a recruiter's letter): a vacancy of the queue when it is about no application. */
  offer?: boolean;
  letters: ({ letter: number; kind: MailKind; sure: boolean; quote: string } & Partial<Facts>)[];
}

type Ask = <T>(system: string, user: string, schema: object) => Promise<{ result: T; costUsd: number | null }>;

export interface MailDeps {
  gmail: Gmail;
  ask: Ask;
  now: () => Date;
  sessionsDir: string;
  /** The applications sent through Hirify (read by the extension with its key): its letters name them. */
  hirify?: HirifyApplication[];
  /** The user's addresses in the master resumes (`resumeAddresses`): letters come to them too; kept as `addresses` in the mail state. */
  addresses?: string[];
  /** The messages of Hirify's bot in Telegram that name no vacancy, since a time; null: Telegram is not set up. */
  telegram?: (since: Date) => Promise<HirifySkipped[] | null>;
  /** The latest messages of these chats and contacts' private chats (`telegramThreads`); null: Telegram is not set up. */
  chats?: (chats: TelegramChatLink[], usernames: string[]) => Promise<TelegramThread[] | null>;
}

// ---- State

// In the database (store.ts, docs/storage.md): the letters seen a row each (`mail_seen`), the rest one document. `rootDir`:
// where <root>\mail\state.json was before it (`importState`).
const DOC = 'mail-state';
const stateFile = (rootDir: string) => path.join(rootDir, 'mail', 'state.json');

/**
 * An old state.json not read in: nothing is written over it (what reads only goes on with the stored state). Called also
 * first by what changes letters before the state (linking by hand, answers), so that it changes nothing.
 */
export function stateWritable(): void {
  if (unread) throw new Error(tr(`Состояние проверки почты не прочитано (${unread}): см. журнал companion.`, `The mail check's state was not read in (${unread}): see the companion's journal.`));
}

export function readState(_rootDir?: string): State {
  const rest = readDoc<Omit<State, 'seen'>>(DOC);
  if (!rest) return { seen: [], questions: [] };
  const seen = (store().prepare('SELECT message_id FROM mail_seen ORDER BY rowid').all() as { message_id: string }[]).map((r) => r.message_id);
  const s: State = { ...rest, seen };
  s.workLabelName ??= DEFAULT_CONFIG.gmailLabel; // a state of before the configuration: the label then had this name
  return s;
}

const save = (state: State) =>
  write(() => {
    const { seen, ...rest } = state;
    writeDoc(DOC, rest);
    const add = store().prepare('INSERT OR IGNORE INTO mail_seen (message_id) VALUES (?)');
    for (const id of seen) add.run(id);
  });

/** Read and written at once, in one transaction: a question can be answered during a check. The letters seen only grow. */
export function changeState(rootDir: string, change: (s: State) => void): State {
  stateWritable();
  return write(() => {
    const state = readState(rootDir);
    change(state);
    save(state);
    return state;
  });
}

/** At the start: <root>\mail\state.json of before the database read in and removed. */
export function importState(rootDir: string): void {
  if (!readIn(stateFile(rootDir), (text) => save(JSON.parse(text))) && fs.existsSync(stateFile(rootDir))) unread = stateFile(rootDir);
}
/** A state of before that could not be read in: no check starts from nothing meanwhile (it would ask and label everything again). */
let unread: string | undefined;

export const pair = (threadId: string, application: string) => `${threadId} ${application}`;

/** Writes down what was done in Gmail (or tried): the audit page of the dashboard. */
export const audit = (rootDir: string, entries: AuditEntry[]) => auditJournal(rootDir, 'gmail', entries);

export const vacancyOf = ({ app }: ApplicationRef) => reportedOf(app);

export const briefly = ({ id, url, date, from, subject, kind }: MailBrief): MailBrief => ({ id, url, date, from, subject, kind });

/** A letter known only by its id (one of `toLabel` from before): shown so where it is not saved. */
export const unknownLetter = (id: string): MailBrief => ({ id, url: '', date: '', from: '', subject: '', kind: 'other' });

export const shown = (questions: Question[], apps: ApplicationRef[]): MailQuestion[] =>
  questions.flatMap(({ id, application, linked, letters }) => {
    const app = apps.find((a) => a.app.sessionIds.includes(application))?.app;
    return app
      ? // About the vacancy: a yes saves an unsure kind as a letter (and asks about it on its own), so it is shown so.
        { id, linked, application: shownSession(app), company: app.company, title: app.title, letters: letters.map((l) => ({ ...briefly(linked || l.sure ? l : { ...l, kind: 'other' }), ...(l.asks !== undefined && { asks: l.asks }) })) }
      : []; // its folder was deleted
  });

// ---- Letters offering a job (the queue of the Hirify window)

/**
 * The offer of a thread: its newest letter not from the user, from a person (not a no-reply address), in Gmail. The
 * text has its sender and subject: the analysis takes the sender's address from it as the contact to answer.
 */
export function offerOf(letters: Letter[], known: string[], knownMailbox = ''): MailOffer | null {
  // The mailbox of the letters' own Gmail links (as written: the link needs its dots), else the one known.
  const mailbox = mailboxOf(letters.map((l) => l.url)) || knownMailbox;
  const own = [...ownAddresses(letters.map((l) => l.url)), ...known];
  const last = letters.filter((l) => !l.sent && !inTelegram(l.id)).at(-1);
  const writer = last && addressesIn(last.from)[0];
  if (!last || !writer || NOBODY.test(writer) || own.some((a) => addressKey(a) === addressKey(writer))) return null;
  const threadId = letters[0]!.threadId;
  // The user's own letters are left out: their address must not become a contact to answer.
  const text = letters.filter((l) => !l.sent).map((l) => [`From: ${l.from}`, `Date: ${l.date}`, `Subject: ${l.subject}`, '', l.text.trim()].join('\n')).join('\n\n---\n\n');
  return { threadId, messageId: last.id, url: offerUrl(mailbox, threadId), at: last.date, from: last.from, subject: last.subject, text };
}

/** Added once per thread (a decided one stays decided). True when it is new. */
export function addOffer(rootDir: string, offer: MailOffer): boolean {
  let added = false;
  changeState(rootDir, (s) => {
    if ((s.offers ?? []).some((o) => o.threadId === offer.threadId)) return;
    s.offers = [...(s.offers ?? []), offer];
    added = true;
  });
  return added;
}

/**
 * The user's mailbox as Gmail's links name it (dots and all; the user's decision, 2026-12-07: one everywhere): the one the mail
 * check keeps, else the first of these links that names one. Gmail's own links only: another site's authuser= (Google Forms) names none.
 */
export const knownMailbox = (state: Pick<State, 'mailbox'>, urls: string[]): string => state.mailbox || mailboxOf(urls.filter(isGmail));

/**
 * The user's own addresses as keys: the mailbox the mail check keeps, those of the master resumes, and every one these links name (authuser=, any site: a page
 * captured in the user's browser names the user's account; only the one mailbox kept is taken from Gmail's links alone). Never a contact.
 */
export const ownOf = (rootDir: string, urls: string[]): string[] => {
  const { mailbox, addresses = [] } = readState(rootDir);
  return [...(mailbox ? [addressKey(mailbox)] : []), ...workAddresses(), ...addresses, ...ownAddresses(urls)];
};

/** The candidate's address for applications (the configuration's `workAddress`): every letter to it is about work. */
export const workAddresses = (): string[] => addressesIn(config().workAddress ?? '');

/** The offers not decided yet, the oldest first. */
export const mailOffers = (rootDir: string): MailOffer[] =>
  (readState(rootDir).offers ?? []).filter((o) => !o.decided).sort((a, b) => a.at.localeCompare(b.at));

/** Decided in the queue: not shown there again. */
export const decideOffer = (rootDir: string, threadId: string, now = new Date()): void =>
  void changeState(rootDir, (s) => {
    for (const o of s.offers ?? []) if (o.threadId === threadId && !o.decided) o.decided = now.toISOString();
  });

/** The offer whose thread is this address (a vacancy analysed from a letter), decided or not. */
export function offerAt(rootDir: string, url: string): MailOffer | undefined {
  const key = canonicalUrl(url);
  return key.startsWith('gmail:') ? (readState(rootDir).offers ?? []).find((o) => canonicalUrl(o.url) === key) : undefined;
}

export const idOf = (x: string | MailBrief) => (typeof x === 'string' ? x : x.id);
// Never a message of Telegram: Gmail does not have it.
export const toLabel = (s: State, letters: MailBrief[]) => [...(s.toLabel ?? []).filter((x) => !letters.some((l) => l.id === idOf(x))), ...letters.filter((l) => !inTelegram(l.id))];
