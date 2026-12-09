// The Hirify queue in the browser: what to decide and what may be marked read in Telegram. The
// decisions are kept by the companion (shared/hirify.ts: the browser's storage is no place for a master copy).
import { type Decisions, type QueueItem, decisionsOf, itemKey, pageOf, toKeep } from '../../shared/hirify.ts';
import type { Outcome } from '../../shared/marks.ts';
import type { HirifyQueueItem } from '../../shared/telegram.ts';
import { canonicalUrl } from '../../shared/urls.ts';

export { type Decision, type Decisions, type QueueItem, decisionsOf, hirifyPage, itemKey, letterPage, mailItem, messageOfKey, pageOf, toKeep } from '../../shared/hirify.ts';


/**
 * The decisions of the queue's items, read from where each is kept (`decisionsOf`): the window's "read" and the companion's
 * state of the items (revealed, taken down), the outcomes and "Later" (lib/duplicates.ts), the browser's reveals.
 * `pages`: decided outside the window. Imported when used: the rest of this file is pure.
 */
export async function queueDecisions(items: QueueItem[], pages: Set<string>, outcomes: Record<string, Outcome>): Promise<Decisions> {
  const [{ hirifyPrepared }, { loadSettings }, { laterMarks }, { logProblem }] = await Promise.all([import('./companion.ts'), import('./settings.ts'), import('./duplicates.ts'), import('./problems.ts')]);
  const s = await loadSettings();
  const [seen, later, prepared, cached] = await Promise.all([
    loadDecisions(),
    laterMarks(),
    // An older companion has none: nothing known there as revealed or taken down.
    hirifyPrepared(s).then((r) => r.prepared).catch((e) => (void logProblem('Hirify queue: prepared not read', e), {} as Awaited<ReturnType<typeof hirifyPrepared>>['prepared'])),
    browser.storage.local.get(items.map((i) => `hirifyRevealed:${i.slug}`)),
  ]);
  const revealed = new Set(items.filter((i) => prepared[itemKey(i)]?.revealed || cached[`hirifyRevealed:${i.slug}`]).map(itemKey));
  const gone = new Set(items.filter((i) => prepared[itemKey(i)]?.status === 'gone').map(itemKey));
  return decisionsOf(items, { seen, outcomes, later, revealed, gone, pages });
}

const DECIDED = 'hirifyDecided';

/**
 * The decisions not yet marked read, from the companion (the queue needs it anyway: Telegram is read there). Those the
 * browser kept before (until 2026-12-09) are handed to it once. Imported when used: the rest of this file is pure.
 */
export async function loadDecisions(): Promise<Decisions> {
  const [{ hirifyDecisions, saveHirifyDecisions }, { loadSettings }] = await Promise.all([import('./companion.ts'), import('./settings.ts')]);
  const s = await loadSettings();
  const old = (await browser.storage.local.get(DECIDED))[DECIDED] as Decisions | undefined;
  if (!old) return (await hirifyDecisions(s)).decided;
  const { decided } = await saveHirifyDecisions(s, toKeep({ ...old, ...(await hirifyDecisions(s)).decided }));
  await browser.storage.local.remove(DECIDED);
  return decided;
}
export const saveDecisions = async (decided: Decisions) => {
  const [{ saveHirifyDecisions }, { loadSettings }] = await Promise.all([import('./companion.ts'), import('./settings.ts')]);
  await saveHirifyDecisions(await loadSettings(), toKeep(decided));
};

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
