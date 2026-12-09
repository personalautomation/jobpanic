// The Hirify queue in the browser: what to decide, what may be marked read in Telegram, and the list "Later". The
// decisions are kept by the companion (shared/hirify.ts: the browser's storage is no place for a master copy).
import { type Decisions, type QueueItem, itemKey } from '../../shared/hirify.ts';
import type { HirifyQueueItem } from '../../shared/telegram.ts';
import { canonicalUrl } from '../../shared/urls.ts';

export { type Decision, type Decisions, type QueueItem, itemKey, letterPage, mailItem, messageOfKey } from '../../shared/hirify.ts';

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

/** The vacancy's address: the letter's thread, else its page on Hirify. */
export const pageOf = (i: QueueItem) => i.mail?.url ?? hirifyPage(i.slug);

const DECIDED = 'hirifyDecided';
const LATER = 'hirifyLater';

/**
 * The decisions not yet marked read, from the companion (the queue needs it anyway: Telegram is read there). Those the
 * browser kept before (until 2026-12-09) are handed to it once. Imported when used: the rest of this file is pure.
 */
export async function loadDecisions(): Promise<Decisions> {
  const [{ hirifyDecisions, saveHirifyDecisions }, { loadSettings }] = await Promise.all([import('./companion.ts'), import('./settings.ts')]);
  const s = await loadSettings();
  const old = (await browser.storage.local.get(DECIDED))[DECIDED] as Decisions | undefined;
  if (!old) return (await hirifyDecisions(s)).decided;
  const { decided } = await saveHirifyDecisions(s, { decided: { ...old, ...(await hirifyDecisions(s)).decided } });
  await browser.storage.local.remove(DECIDED);
  return decided;
}
export const saveDecisions = async (decided: Decisions) => {
  const [{ saveHirifyDecisions }, { loadSettings }] = await Promise.all([import('./companion.ts'), import('./settings.ts')]);
  await saveHirifyDecisions(await loadSettings(), { decided });
};
/** The window showed it: an analysis made ahead comes to the dashboard. */
export const markShown = async (key: string) => {
  const [{ saveHirifyDecisions }, { loadSettings }] = await Promise.all([import('./companion.ts'), import('./settings.ts')]);
  await saveHirifyDecisions(await loadSettings(), { seen: [key] });
};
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
