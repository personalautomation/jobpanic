// What the companion and the extension share about Telegram (companion/src/telegram.ts).
import type { VacancyContact } from './analysis.ts';

/** Where the login to Telegram is. */
export type TelegramStatus =
  | { state: 'no-bridge'; bridge: string } // tg-bridge is not built (companion/tg-bridge/build.sh)
  | { state: 'no-setup' } // no api_id / api_hash yet
  | { state: 'phone' }
  | { state: 'code' }
  | { state: 'password'; hint: string }
  | { state: 'ready'; name: string; username?: string }
  | { state: 'other'; what: string };

/** One step of the login. */
export type TelegramLogin =
  | { step: 'setup'; apiId: number; apiHash: string }
  | { step: 'phone'; phone: string }
  | { step: 'code'; code: string }
  | { step: 'password'; password: string };

/** A link on a part of a message's text (offsets in UTF-16 units, as TDLib's). */
export interface TextLink { offset: number; length: number; url: string }

/** An application sent in Telegram: in the application (`telegram.sent`). */
export interface TelegramSent {
  /** @username as the vacancy names it. */
  to: string;
  chatId: number;
  /** None when unconfirmed. */
  messageId?: number;
  at: string;
  /** Telegram did not confirm it in time: it may have gone out. Never sent again by itself, marks nothing; the user checks the chat. */
  unconfirmed?: boolean;
}

/** What a chat is: only a private one (a person) is ticked at first; a channel is no place for an application. */
export type TelegramChatKind = 'private' | 'group' | 'channel';

/** A Telegram contact of the vacancy, as the "Send" button lists it. */
export interface TelegramContact {
  username: string;
  /** For the application, by the analysis: ticked at first. */
  apply: boolean;
  quote: string;
  /** missing: Telegram has no such name; unknown: not checked (no login, Telegram slow or unreachable). */
  chat: TelegramChatKind | 'missing' | 'unknown';
}

/** t.me/name, telegram.me/name, @name or a bare name -> the username; an invite link (t.me/+..., joinchat) is none. */
export function telegramUsername(value: string): string | null {
  const v = value.trim();
  const m = v.match(/^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\/([A-Za-z][A-Za-z0-9_]{3,31})\/?$/i) ?? v.match(/^@?([A-Za-z][A-Za-z0-9_]{3,31})$/);
  return m && !SERVICE_PATHS.has(m[1]!.toLowerCase()) ? m[1]! : null;
}

/** The names an analysis says to apply to. */
export const telegramToApply = (contacts: VacancyContact[] = []): string[] =>
  contacts.flatMap((c) => (c.kind === 'telegram' && c.purpose === 'apply' ? (telegramUsername(c.value) ?? []) : []));

/** t.me paths that are no account. */
const SERVICE_PATHS = new Set(['joinchat', 'share', 'addstickers', 'addemoji', 'addlist', 'proxy', 'socks', 'boost', 'setlanguage', 'login', 'invoice']);

/** A Telegram chat linked to the vacancy by hand (its correspondence): in the application, `telegram.chats`. */
export interface TelegramChatLink {
  chatId: number;
  title: string;
  chat: TelegramChatKind;
}

/** An e-mail address of the vacancy to apply to, as the "Send" button lists it, ticked at first (the application goes there as a Gmail draft). */
export interface EmailContact {
  address: string;
  quote: string;
  /** The subject the vacancy asks the letter to this address to have. */
  subject?: string;
}

/** A Gmail draft of the application, or the letter itself sent at once (`sent`; `draftId` is then the message's id): in the application (`emailDrafts`). */
export interface EmailDraft {
  to: string[];
  draftId: string;
  url: string;
  at: string;
  /** The vacancy's link in it ('': none): one added later is not in it. */
  link?: string;
  sent?: true;
}

/** A message of a chat linked to the vacancy, as its page shows it (read on opening, not saved). */
export interface TelegramMessage {
  id: number;
  at: string;
  /** Written by the user. */
  out: boolean;
  from: string;
  text: string;
}

/** A chat of the vacancy with its latest messages: linked by hand, or the private chat with a linked contact. */
export interface TelegramThread {
  chatId: number;
  title: string;
  chat: TelegramChatKind;
  username?: string;
  messages: TelegramMessage[];
  /** Why it could not be read. */
  error?: string;
}

/** A vacancy of Hirify's bot's message not read yet: the queue of vacancies to go through. */
export interface HirifyQueueItem {
  messageId: number;
  at: string;
  /** Its name in Hirify's API and in the address of its page. */
  slug: string;
  /** The first line of the message (the title and the company); of a message with several vacancies, the words of its link. */
  title: string;
  /** Read already in Telegram: one of those before the queue, to go back to with "← Previous". */
  read?: boolean;
}

/** The ids of Hirify's applications a text links to (hirify.me/applications/<id>, maybe with a language before it). */
export const hirifyApplicationIds = (text: string): string[] => [...text.matchAll(/hirify\.me\/(?:[a-z]{2}\/)?applications\/(\d+)/g)].map((m) => m[1]!);

/** A message of the bot without a vacancy (a greeting, a reminder): its whole text, shown to the user. */
export interface HirifySkipped {
  messageId: number;
  at: string;
  text: string;
  /** Its links and buttons' addresses. */
  links: string[];
}

export interface HirifyQueue {
  items: HirifyQueueItem[];
  /** The bot's messages not read, those without a vacancy too. */
  unread: number;
  /** Those without a vacancy; older companions send none. */
  skipped?: HirifySkipped[];
}

/**
 * An application sent through Hirify (its `/applications`), as the companion needs it: which vacancy and how far.
 * Marks it sets are dated by Hirify, so a later click of the user wins (as any waiting mark).
 */
export interface HirifyApplication {
  /** Hirify's id: its letters link to hirify.me/applications/<id>. */
  applicationId: number;
  /** The vacancy's page on Hirify (hirify.me/jobs/<slug>). */
  url: string;
  company: string;
  stage: string;
  appliedAt: string;
  rejectedAt?: string;
  interviewAt?: string;
  /** Set by the companion: its analyses of this page. None: the vacancy is not here. */
  sessionIds?: string[];
  /** Set by the companion: an analysis here (with a folder or not) is of a vacancy of this company. */
  companyHere?: boolean;
}

export const isHirifyApplication = (x: unknown): x is HirifyApplication => {
  const a = x as HirifyApplication;
  const time = (t: unknown) => t === undefined || (typeof t === 'string' && !Number.isNaN(Date.parse(t)));
  return !!a && Number.isSafeInteger(a.applicationId) && typeof a.url === 'string' && /^https:\/\/hirify\.me\//.test(a.url) && typeof a.stage === 'string' && typeof a.company === 'string'
    && typeof a.appliedAt === 'string' && time(a.appliedAt) && time(a.rejectedAt) && time(a.interviewAt);
};
