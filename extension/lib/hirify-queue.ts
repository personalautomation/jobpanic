// What the Hirify queue keeps in the browser: the decisions not yet marked read in Telegram, and the list "Later".
import type { MailOffer } from '../../shared/mail.ts';
import type { PageCapture } from './extract.ts';
import type { HirifyQueueItem } from '../../shared/telegram.ts';
import { canonicalUrl } from '../../shared/urls.ts';

/**
 * `duplicate`: applied to already (the vacancy fits, but there is nothing to do); `seen`: left with ← → once shown (the
 * user's decision: read); `gone`: taken down from Hirify, by itself, not shown; `elsewhere`: its vacancy is decided
 * outside this window (sent, an outcome, the model's "not mine at all": `isDecided`, the user's decision 2026-12-05).
 */
export type Decision = 'duplicate' | 'no' | 'later' | 'revealed' | 'seen' | 'gone' | 'elsewhere';
/** By `itemKey`: one message may name several vacancies. */
export type Decisions = Record<string, Decision>;

/** A vacancy of the queue: its message and its slug. */
export const itemKey = (i: Pick<HirifyQueueItem, 'messageId' | 'slug'>) => `${i.messageId}:${i.slug}`;
export const messageOfKey = (key: string) => Number(key.split(':')[0]);

/**
 * The stored decisions of the items still in the queue (one of a message read meanwhile, here or in Telegram, is done
 * with), and 'elsewhere' for those decided outside the window: by `pages` (`decidedPages` in dashboard.ts).
 */
export function settled(items: QueueItem[], stored: Decisions, pages: Set<string>): Decisions {
  const out = Object.fromEntries(items.flatMap((i) => (stored[itemKey(i)] ? [[itemKey(i), stored[itemKey(i)]!]] : []))) as Decisions;
  for (const i of elsewhere(items, out, pages)) out[itemKey(i)] = 'elsewhere';
  return out;
}

/** The address of a vacancy's page on Hirify. */
export const hirifyPage = (slug: string) => `https://hirify.me/jobs/${slug}`;
/** `url`: of a letter (its Gmail thread); Hirify's vacancies have none (`hirifyPage`). */
export interface Later { slug: string; title: string; id: string; at: string; url?: string }

/**
 * A vacancy of the queue: Hirify's (its bot's message in Telegram), or a letter offering a job found by the mail check
 * (`mail`, the user's decision 2026-12-07): never a message in Telegram, so it is no part of "read up to"; decided, it
 * leaves the companion's list (`/mail/offers/decide`).
 */
export type QueueItem = HirifyQueueItem & { mail?: MailOffer };
/** `messageId` 0: no message in Telegram (`messageOfKey` of its key is 0 too). */
export const mailItem = (o: MailOffer): QueueItem => ({ messageId: 0, at: o.at, slug: `mail-${o.threadId}`, title: `${o.subject} · ${o.from}`, mail: o });
/** The vacancy's address: the letter's thread, else its page on Hirify. */
export const pageOf = (i: QueueItem) => i.mail?.url ?? hirifyPage(i.slug);

/** The letter as the analysis reads it: its thread, with the senders (the address to answer is one of them). */
export const letterPage = (o: MailOffer): PageCapture => ({ url: o.url, pageTitle: o.subject, title: o.subject, company: '', header: o.subject, description: o.text, source: 'page' });

const DECIDED = 'hirifyDecided';
const LATER = 'hirifyLater';

export const loadDecisions = async (): Promise<Decisions> => ((await browser.storage.local.get(DECIDED))[DECIDED] as Decisions | undefined) ?? {};
export const saveDecisions = (d: Decisions) => browser.storage.local.set({ [DECIDED]: d });
export const loadLater = async (): Promise<Later[]> => ((await browser.storage.local.get(LATER))[LATER] as Later[] | undefined) ?? [];
/** Kept on the disk too (lib/user-data.ts; imported when used: the rest of this file is pure, tested without the companion's client). */
export const saveLater = async (list: Later[]) => (await browser.storage.local.set({ [LATER]: list }), await (await import('./user-data.ts')).changed());

/**
 * The newest message that may be marked read, 0 for none: Telegram keeps one "read up to" per chat, so a message is
 * marked only when every one before it in the queue is decided too, or read already.
 */
export function readUpTo(items: (Pick<HirifyQueueItem, 'messageId' | 'slug'> & { read?: boolean })[], decided: Decisions): number {
  const sorted = [...items].sort((a, b) => a.messageId - b.messageId);
  let upTo = 0;
  for (const [n, i] of sorted.entries()) {
    if (!i.messageId) continue; // a letter: no message in Telegram
    // Those marked read already are passed: their decisions are done with.
    if (i.read) continue;
    if (!decided[itemKey(i)]) break;
    // A message with several vacancies: only once every one of them is decided.
    if (sorted[n + 1]?.messageId !== i.messageId) upTo = i.messageId;
  }
  return upTo;
}

/** Those still to decide: the messages read before the queue (only to go back to) need nothing. */
export const undecided = <T extends HirifyQueueItem>(items: T[], decided: Decisions) => items.filter((i) => !i.read && !decided[itemKey(i)]);

/**
 * The vacancies of the queue decided outside the window, not decided in it: by `decidedPages`, the canonical addresses
 * of the vacancies decided (`decidedPages` in dashboard.ts).
 */
export const elsewhere = (items: QueueItem[], decided: Decisions, pages: Set<string>) =>
  items.filter((i) => !decided[itemKey(i)] && pages.has(canonicalUrl(pageOf(i))));
