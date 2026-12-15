// The Hirify queue in the browser: what to decide and what may be marked read in Telegram. A decision is the vacancy's
// attribute (shared/hirify.ts decisionsOf); only "read in the window" is kept by the companion.
import { type Decisions, PASSED_MAX, type QueueItem, decisionsOf, itemKey, pageOf } from '../../shared/hirify.ts';
import type { Outcome } from '../../shared/marks.ts';
import type { HirifyQueueItem } from '../../shared/telegram.ts';
import { canonicalUrl } from '../../shared/urls.ts';

export { type Decision, type Decisions, type QueueItem, hirifyPage, itemKey, mailItem, messageOfKey, pageOf } from '../../shared/hirify.ts';

/** The browser's copy of what Hirify's reveal gave for the vacancy (lib/original-job.ts keeps it). */
export const revealedKey = (slug: string) => `hirifyRevealed:${slug}`;
/**
 * A reveal made by the background for the form prepared ahead (lib/form-prep.ts): kept apart, since the user's own reveal
 * decides the vacancy in the queue and this one does not (the user did nothing yet). The window shows it all the same.
 */
export const autoRevealedKey = (slug: string) => `hirifyAutoRevealed:${slug}`;
/** The reveals kept in the browser for the vacancy: the user's and the background's. */
export async function keptReveals(slug: string): Promise<{ mine?: KeptReveal; auto?: KeptReveal }> {
  const got = await browser.storage.local.get([revealedKey(slug), autoRevealedKey(slug)]);
  return { mine: got[revealedKey(slug)] as KeptReveal | undefined, auto: got[autoRevealedKey(slug)] as KeptReveal | undefined };
}
export type KeptReveal = { links: string[]; contacts: string[] };
/** The browser's copy of the vacancies left in the window (`passed` of the companion's decisions, the master copy). */
const PASSED_KEY = 'hirifyPassed';
export async function keepPassed(slugs: string[]): Promise<string[]> {
  const was = ((await browser.storage.local.get(PASSED_KEY))[PASSED_KEY] as string[] | undefined) ?? [];
  const all = [...new Set([...was, ...slugs])].slice(-PASSED_MAX);
  if (slugs.some((x) => !was.includes(x))) await browser.storage.local.set({ [PASSED_KEY]: all });
  return all;
}

/**
 * The decisions of the queue's items, read from where each is kept (`decisionsOf`): the window's "read" and the companion's
 * state of the items (revealed, taken down), the outcomes and "Later" (lib/duplicates.ts), the browser's reveals.
 * `pages`: decided outside the window. Imported when used: the rest of this file is pure.
 */
export async function queueDecisions(items: QueueItem[], pages: Set<string>, outcomes: Record<string, Outcome>): Promise<Decisions> {
  const [{ hirifyPrepared }, { loadSettings }, { laterMarks }, { logProblem }] = await Promise.all([import('./companion.ts'), import('./settings.ts'), import('./duplicates.ts'), import('./problems.ts')]);
  const s = await loadSettings();
  const [later, { prepared, seen }, cached] = await Promise.all([
    laterMarks(),
    // Off: nothing known there as read, revealed or taken down.
    hirifyPrepared(s).catch((e) => (void logProblem('Hirify queue: prepared not read', e), { prepared: {} as Awaited<ReturnType<typeof hirifyPrepared>>['prepared'], seen: [] as string[] })),
    browser.storage.local.get(items.map((i) => revealedKey(i.slug))),
  ]);
  const revealed = new Set(items.filter((i) => prepared[itemKey(i)]?.revealed || cached[revealedKey(i.slug)]).map(itemKey));
  const gone = new Set(items.filter((i) => prepared[itemKey(i)]?.status === 'gone').map(itemKey));
  return decisionsOf(items, { seen: new Set(seen), outcomes, later, revealed, gone, pages });
}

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
