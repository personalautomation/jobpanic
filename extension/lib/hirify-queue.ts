// What the Hirify queue keeps in the browser: the decisions not yet marked read in Telegram, and the list "Later".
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

/**
 * The stored decisions of the items still in the queue. One kept by the message's id alone (before a message could name
 * several vacancies) is of its first vacancy, the one that was shown.
 */
export function keptDecisions(items: Pick<HirifyQueueItem, 'messageId' | 'slug'>[], stored: Decisions): Decisions {
  const out: Decisions = {};
  items.forEach((i, n) => {
    const d = stored[itemKey(i)] ?? (items.findIndex((x) => x.messageId === i.messageId) === n ? stored[String(i.messageId)] : undefined);
    if (d) out[itemKey(i)] = d;
  });
  return out;
}

/** The address of a vacancy's page on Hirify. */
export const hirifyPage = (slug: string) => `https://hirify.me/jobs/${slug}`;
export interface Later { slug: string; title: string; id: string; at: string }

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
    // Those marked read already are passed: their decisions are done with.
    if (i.read) continue;
    if (!decided[itemKey(i)]) break;
    // A message with several vacancies: only once every one of them is decided.
    if (sorted[n + 1]?.messageId !== i.messageId) upTo = i.messageId;
  }
  return upTo;
}

/** The queue's vacancies not decided yet. */
export const undecided = (items: HirifyQueueItem[], decided: Decisions) => items.filter((i) => !decided[itemKey(i)]);

/**
 * The vacancies of the queue decided outside the window, not decided in it: by `decidedPages`, the canonical addresses
 * of the vacancies decided (`decidedPages` in dashboard.ts).
 */
export const elsewhere = (items: HirifyQueueItem[], decided: Decisions, pages: Set<string>) =>
  items.filter((i) => !decided[itemKey(i)] && pages.has(canonicalUrl(hirifyPage(i.slug))));
