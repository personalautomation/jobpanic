// Letters about the applications, read from Gmail by the companion (companion/src/mail.ts) and shown by the extension.
import { tr } from './i18n.ts';
import type { ApplicationStatus } from './marks.ts';

export const GMAIL = 'https://mail.google.com';

/** A page of Gmail in the user's mailbox (`mailboxOf`; account 0 of the browser may be another one). */
export const gmailUrl = (mailbox: string, hash: string): string => `${GMAIL}/mail/${mailbox ? `?authuser=${encodeURIComponent(mailbox)}` : ''}#${hash}`;
/**
 * A message of Hirify's bot in Telegram, read by the mail check as a letter of its own thread (`tg-<message id>`): never
 * in Gmail, so never trashed, labelled or read there.
 */
export const TELEGRAM_LETTER = 'tg-';
export const inTelegram = (id: string): boolean => id.startsWith(TELEGRAM_LETTER);
export const HIRIFY_BOT_URL = 'https://t.me/hirifyme_bot';
/**
 * A message of a recruiter's chat linked to a vacancy (2026-12-16): `tg-c<chat id>-<message id>`; its thread is the chat,
 * `tg-c<chat id>`, when the chat is of one vacancy only, else the message itself.
 */
export const TELEGRAM_CHAT = `${TELEGRAM_LETTER}c`;
export const chatThreadId = (chatId: number) => `${TELEGRAM_CHAT}${chatId}`;
export const chatLetterId = (chatId: number, messageId: number) => `${chatThreadId(chatId)}-${messageId}`;
/** Hirify's bot, not a recruiter's chat. */
export const fromHirifyBot = (id: string) => inTelegram(id) && !id.startsWith(TELEGRAM_CHAT);
/** Where the chat opens: its @name, else Telegram Web by its id. */
export const telegramChatUrl = (chatId: number, username?: string) => (username ? `https://t.me/${username}` : `https://web.telegram.org/a/#${chatId}`);
/** Where a Telegram letter's thread opens, from its id alone: its chat, or Hirify's bot. */
export const telegramThreadUrl = (threadId: string) => (fromHirifyBot(threadId) ? HIRIFY_BOT_URL : telegramChatUrl(Number(threadId.slice(TELEGRAM_CHAT.length).match(/^-?\d+/)?.[0])));

/**
 * A letter offering the user one job, written to them (a recruiter's), linked to no application: found by the mail check,
 * a vacancy of the Hirify window's queue (the user's decision, 2026-12-07). `url` names its thread (canonicalUrl: `gmail:<thread>`),
 * the vacancy's address; `messageId` is the letter to reply to; `text` the thread as the analysis reads it.
 */
export interface MailOffer {
  threadId: string;
  messageId: string;
  url: string;
  at: string;
  from: string;
  subject: string;
  text: string;
  /** When the user decided it in the queue (not mine, later, a duplicate, read): no more in it. */
  decided?: string;
}

/** A thread with the addresses an application goes to, shown under its button: each letter's beginning, the oldest first. */
export interface MailThread {
  id: string;
  url: string;
  subject: string;
  letters: { id: string; at: string; out: boolean; from: string; text: string }[];
  /** Of the letter offering the job. */
  offer?: true;
  /** Gmail gave only some of its letters: one of the user's may be missing. */
  more?: true;
  /** When the user answered this very letter offering the job already. */
  answeredAt?: string;
}

/** The address of a thread as a vacancy's: `#all/<thread id>` (Gmail opens a thread by its first letter's id). */
export const offerUrl = (mailbox: string, threadId: string): string => gmailUrl(mailbox, `all/${threadId}`);

export const isGmail = (url: string): boolean => url === GMAIL || url.startsWith(`${GMAIL}/`);

/** received: an automatic "we got your application"; one that asks for a step (a link to click, a questionnaire) has `asks`. */
export type MailKind = 'received' | 'rejected' | 'interview' | 'other';

export const MAIL_KINDS: MailKind[] = ['received', 'rejected', 'interview', 'other'];

/** A vacancy as the report names it: `application` opens its page. */
export interface ReportedApplication {
  application: string;
  company: string;
  title: string;
}

/** A letter as a list shows it. */
export type MailBrief = Pick<MailRef, 'id' | 'url' | 'date' | 'from' | 'subject' | 'kind'>;

/**
 * Goes to the Gmail trash once saved (the user's decisions): an automatic receipt that is its whole thread and asks for
 * nothing (2026-12-08: a link to click, a questionnaire wait for the user), and a refusal (2026-12-02), that letter only.
 * Never a Telegram message; the caller leaves out the user's own letters. Used by the companion and the ✉ view's 🗑.
 */
export const trashable = (l: Pick<MailRef, 'id' | 'kind' | 'asks'>, wholeThread: boolean): boolean =>
  !inTelegram(l.id) && ((l.kind === 'received' && wholeThread && l.asks === false) || l.kind === 'rejected');

/** Waits to be moved to the Gmail trash: never a Telegram message, nor a receipt that asks for a step (marked before that was known, or switched by hand). */
export const trashWanted = (m: Pick<MailRef, 'id' | 'trash' | 'kind' | 'asks'>) => m.trash === 'wanted' && !inTelegram(m.id) && !(m.kind === 'received' && m.asks);

/** A letter in the application; its text is `file` in the vacancy folder. */
export interface MailRef {
  id: string;
  threadId: string;
  /** In Gmail. */
  url: string;
  /** ISO time. */
  date: string;
  from: string;
  subject: string;
  kind: MailKind;
  /** Its file before 2026-12-16 (the texts are in the companion's database since). */
  file?: string;
  /** 'wanted': to be moved to the trash in Gmail (tried again by each check); then the time it was. */
  trash?: string;
  /** The model's reading (letters judged before 2026-12-07 lack it): it waits for a step of the user (an answer, a time to choose, a task, an interview to do). */
  asks?: boolean;
  /** That step in a few words, as the model said it (the user, 2026-12-24), in the language of the check; empty: not known. */
  step?: string;
  /** An interview it names (`LetterMeeting`). */
  meeting?: LetterMeeting;
}

/**
 * When an interview is or was (the user's decision, 2026-12-07: in the timeline): `at` its time, or with `by` the last day to do
 * one at any time (a recorded video); `held`: the letter says one took place (then `at` may be empty).
 */
export interface LetterMeeting {
  at: string;
  by?: boolean;
  held?: boolean;
  /** The letter cancels it (with no `at`: the one named last before it). */
  cancelled?: boolean;
  /**
   * Not clear: to be checked by hand (the user's decision, 2026-12-07: no more rules for the shapes of letters, a flag instead). The
   * model's word, or a held one with a time after its letter (one held and the next named in one letter). ✎, ✕ or "checked" take it away.
   */
  unsure?: boolean;
}

/** The model's answer about a letter (companion/src/mail-judge.ts JUDGE_SCHEMA), as kept in the application; `date`: the letter's. */
export function letterFacts(x: { asks: boolean; step?: string; meeting: string; deadline: boolean; held: boolean; cancelled?: boolean; unsure?: boolean }, date: string): Pick<MailRef, 'asks' | 'step' | 'meeting'> {
  const day = /^\d{4}-\d\d-\d\d$/.test(x.meeting);
  // A time that is none ("to be confirmed") is left out.
  const at = day || (/^\d{4}-\d\d-\d\dT/.test(x.meeting) && !Number.isNaN(Date.parse(x.meeting))) ? x.meeting : '';
  const later = !!at && (day ? at > date.slice(0, 10) : Date.parse(at) > Date.parse(date));
  // Also a last day: "done, and the next by…" is just what is to be checked (a confirmation that repeats its own day is cleared by hand).
  const unsure = !!x.unsure || (x.held && later);
  return {
    asks: x.asks,
    ...(x.asks && { step: x.step?.trim() ?? '' }),
    ...((at || x.held || x.cancelled) && {
      meeting: { at, ...(at && x.deadline && { by: true }), ...(x.held && { held: true }), ...(x.cancelled && { cancelled: true }), ...(unsure && { unsure: true }) },
    }),
  };
}

/** An e-mail address of a vacancy: in its text, or only in its letters (then it is the company's, or the recruiter's). */
export interface VacancyEmail {
  address: string;
  /** user: linked by hand on the vacancy's page, as certain as one in its text. */
  source: 'vacancy' | 'letter' | 'user';
}

/** What the application does not have of a saved letter. */
export interface SavedLetter {
  to: string;
  text: string;
  /** The names of the files attached (`attachedFiles`). */
  files?: string[];
}

/**
 * The files of a letter worth showing, from the line of names it was saved with (the user's request, 2027-01-01): not invitations (the
 * timeline has their interviews), signatures, nor pictures, which are nearly always a signature's logos; each name once.
 */
export const attachedFiles = (names: string): string[] =>
  // A name may have a comma itself: the next one starts after an extension.
  [...new Set(names.split(/(?<=\.\w{1,5}), /))].filter((n) => n && !/\.(ics|p7[sm]|png|jpe?g|gif|svg|webp|bmp)$/i.test(n) && !/^image[\w-]*$/i.test(n));

/** A letter whose vacancy or meaning is not certain: the user answers yes or no. */
export interface MailQuestion {
  id: string;
  /** An analysis of the vacancy, to open its page. */
  application: string;
  company: string;
  title: string;
  /** Its vacancy is certain, only the meaning is asked about. */
  linked: boolean;
  letters: (MailBrief & Pick<MailRef, 'asks'>)[];
}

/** A letter saved to its vacancy folder. */
export interface LinkedLetter {
  /** An analysis of the vacancy, to open its page. */
  application: string;
  company: string;
  title: string;
  letter: MailRef;
  /** It set the mark of its kind. */
  marked: boolean;
}

/** How far a check is. */
export interface MailProgress {
  step: 'list' | 'choose' | 'read' | 'judge' | 'trash';
  /** Conversations read, of how many; 0 before they are chosen. */
  done: number;
  total: number;
  /** Of the whole check, 0 to 1: a guess. */
  share: number;
  /** ISO time. */
  startedAt: string;
}

/** What one check did. */
export interface MailReport {
  /** ISO time. */
  at: string;
  /** New letters; of them in lists of new jobs, and those left unread by their sender and subject. */
  found: number;
  digests: number;
  notWork: number;
  /** Conversations read. */
  read: number;
  linked: LinkedLetter[];
  /** Read, but about no application. */
  unlinked: MailBrief[];
  /** Moved to the trash in Gmail, also those of earlier checks. */
  trashed: number;
  /** Which (older reports lack it). */
  trashedLetters?: MailBrief[];
  /** Letters given the label «B Work» in Gmail (older reports lack it). */
  labeled?: number;
  labeledLetters?: MailBrief[];
  /** Marked "📨 sent" by the letters (shared/marks.ts sentByProof), with the date taken; older reports lack it. */
  sentMarked?: (ReportedApplication & { at: string })[];
  /** E-mail addresses newly saved to the vacancies (`emails` in the application): letters from them are linked there. */
  newEmails?: (ReportedApplication & { addresses: string[] })[];
  /** Letters offering a job, added to the Hirify window's queue (`MailOffer`); older reports lack it. */
  offers?: MailBrief[];
  /** What did not work; the next check tries it again. */
  problems: string[];
  /** USD, null when unknown. */
  costUsd: number | null;
}

/** An answer to a question can save a letter, or set the mark of one saved before. */
export const addLinked = (list: LinkedLetter[], more: LinkedLetter[]): LinkedLetter[] => [
  ...list.filter((x) => !more.some((m) => m.letter.id === x.letter.id)),
  ...more,
];

export interface MailCheck<App = unknown> {
  report: MailReport;
  /** The last check that did something, when this one had nothing to do (or the panel was closed during that one). */
  previous?: MailReport;
  questions: MailQuestion[];
  /** Changed by this, for the browser's copy. */
  applications: App[];
}

export interface MailAnswer<App = unknown> extends Pick<MailCheck<App>, 'questions' | 'applications'>, Pick<MailReport, 'linked' | 'trashed' | 'trashedLetters' | 'sentMarked' | 'newEmails' | 'problems'> {}

/** The questions waiting for an answer, without a check. */
export interface MailQuestions {
  questions: MailQuestion[];
  /** Of the last check in which everything worked. */
  checkedAt?: string;
}

/** A conversation the user can link to a vacancy by hand. */
export interface FoundThread {
  threadId: string;
  /** In Gmail. */
  url: string;
  /** ISO time it began, '' when unknown. */
  date: string;
  from: string;
  subject: string;
  /** How many letters it has. */
  letters: number;
  /** The vacancy it is linked to now. */
  linked?: Pick<LinkedLetter, 'application' | 'company' | 'title'>;
}

export interface MailSearch {
  threads: FoundThread[];
  /** Why Gmail gave nothing; what is saved is found all the same. */
  problem?: string;
}

export const mailKindLabel = (k: MailKind): string =>
  ({
    received: `📥 ${tr('отклик получен', 'application received')}`,
    rejected: `❌ ${tr('отказ', 'rejected')}`,
    interview: `🎤 ${tr('собес', 'interview')}`,
    other: `✉ ${tr('письмо', 'letter')}`,
  })[k];

/** The same vacancy once, with all its new addresses. */
export function addReported(old: Pick<MailReport, 'sentMarked' | 'newEmails'>, more: Pick<MailReport, 'sentMarked' | 'newEmails'>): Required<Pick<MailReport, 'sentMarked' | 'newEmails'>> {
  const sentMarked = [...(old.sentMarked ?? []).filter((x) => !more.sentMarked?.some((y) => y.application === x.application)), ...(more.sentMarked ?? [])];
  const newEmails = [...(old.newEmails ?? [])];
  for (const x of more.newEmails ?? []) {
    const i = newEmails.findIndex((y) => y.application === x.application);
    if (i < 0) newEmails.push(x);
    else newEmails[i] = { ...newEmails[i]!, addresses: [...new Set([...newEmails[i]!.addresses, ...x.addresses])] };
  }
  return { sentMarked, newEmails };
}

/**
 * What the extension did in an outside service (the only changes it makes there): in the audit journal, one line each.
 * Gmail: trash, label, create-label, draft and send (the application letter with the resume: a draft, or sent on the
 * user's click). Telegram: send (the application, a message with the resume file), read (the Hirify queue).
 */
type AuditAction = 'trash' | 'label' | 'create-label' | 'draft' | 'send' | 'read';

/** The outside service a change was made in (lines written before there was a channel are Gmail's). */
export type AuditChannel = 'gmail' | 'telegram' | 'hirify';

export interface AuditEntry {
  /** ISO time. */
  at: string;
  channel?: AuditChannel;
  action: AuditAction;
  /** Gmail did it; else `error` says why not (the next check tries again). */
  ok: boolean;
  error?: string;
  /** A call the model made with an input nobody asked for (or the same letter or draft again) (as JSON): it may have changed Gmail all the same. */
  unasked?: string;
  letter?: MailBrief;
  /** Of the letter, when it is linked. */
  vacancy?: ReportedApplication;
  /** The label's name. */
  label?: string;
  /** Telegram: to whom (@username), the chat's name, the message, the file sent. A draft: its addresses, its link, the file. */
  to?: string;
  url?: string;
  chat?: string;
  messageId?: number;
  file?: string;
  /** Made from what was saved before the journal existed (a trash time in the application, the last check's report). */
  restored?: boolean;
}

/** A letter saved to a vacancy, as the audit page lists it. */
export interface AuditLetter extends ReportedApplication {
  letter: MailRef;
  status: ApplicationStatus;
  /** It has no folder, so no resume either. */
  noFolder?: true;
}

/** The audit page: what was done in Gmail, and what is linked where, to check it. */
export interface MailAudit {
  /** The first line of the journal: changes before it are known only from what was saved (`restored`). */
  since?: string;
  /** The newest first. */
  events: AuditEntry[];
  /** Still to be done by the next check; `loose`: Hirify's refusals of applications that are no vacancy here, to the trash too. */
  waiting: { trash: AuditLetter[]; label: MailBrief[]; loose?: MailBrief[] };
  letters: AuditLetter[];
  emails: (ReportedApplication & { emails: VacancyEmail[] })[];
  /** Taken away from their vacancies by the user. */
  unlinked: MailRef[];
  /** The user's no's: "this thread is not about this vacancy". */
  refused: (ReportedApplication & { threadId: string; url: string })[];
}
