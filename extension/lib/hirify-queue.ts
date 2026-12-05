// What the Hirify queue keeps in the browser: the decisions not yet marked read in Telegram, and the list "Later".
import type { HirifyQueueItem } from '../../shared/telegram.ts';

/**
 * `duplicate`: applied to already (the vacancy fits, but there is nothing to do); `seen`: left with ← → once shown (the
 * user's decision: read); `gone`: taken down from Hirify, by itself, not shown.
 */
export type Decision = 'duplicate' | 'no' | 'later' | 'revealed' | 'seen' | 'gone';
export type Decisions = Record<number, Decision>;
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
export function readUpTo(items: (Pick<HirifyQueueItem, 'messageId'> & { read?: boolean })[], decided: Decisions): number {
  let upTo = 0;
  // Those marked read already are passed: their decisions are done with.
  for (const { messageId, read } of [...items].sort((a, b) => a.messageId - b.messageId)) {
    if (read) continue;
    if (!decided[messageId]) break;
    upTo = messageId;
  }
  return upTo;
}

/** The queue's vacancies not decided yet. */
export const undecided = (items: HirifyQueueItem[], decided: Decisions) => items.filter((i) => !decided[i.messageId]);
