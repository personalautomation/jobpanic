// The panel of an original's tab (`openOriginalTab`) does the job first: the reveal, the link, the check. It runs in
// that panel, so it is not lost when the panel that was clicked goes away (the user's decision, 2026-12-03).
import { readHirifyReveal, saveHirifyContacts } from './companion.ts';
import { keepBack } from './hirify-back.ts';
import { keptReveals, revealedKey } from './hirify-queue.ts';
import { saveSource } from './engine-client.ts';
import { type Revealed, hirifyOriginalText, revealHirify } from './hirify.ts';
import { messageOf } from '../../shared/problems.ts';
import { logProblem } from './problems.ts';
import { type Settings, loadSettings } from './settings.ts';
import { type OriginalJob, openHirifyOriginal, originalJobDone, toFront, waitingJobKey } from './source.ts';

/** What the reveal gave and whether the page was linked to the analysis; or why it failed. */
export interface OriginalOutcome {
  revealed?: Revealed;
  linked: boolean;
  /** Linked by Hirify's link, the texts not matching: the page's analysis joins the vacancy all the same. */
  byLink?: boolean;
  error?: string;
}

export async function runOriginalJob(tabId: number, key: string, job: OriginalJob, step: (s: 'reveal' | 'check') => void): Promise<OriginalOutcome> {
  const outcome = await revealAndCheck(tabId, job, step);
  // From the Hirify window, only contacts: nothing to do in this tab, the window shows them (it reads the saved reveal).
  const close = job.back !== undefined && !outcome.error && !outcome.revealed?.links.length;
  // For the waiting page: without a link the tab stays on it, and must not seem to wait for ever.
  // With the job: without a link the panel analyses Hirify's page here, also on its later runs (`doneOriginalJob`).
  if (!close) await browser.storage.session.set({ [outcomeKey(key)]: outcome.revealed?.links.length ? outcome : { ...outcome, job } }).catch(() => {});
  await originalJobDone(key);
  if (!close && job.backTab !== undefined) await keepBack(tabId, { tabId: job.backTab, slug: job.slug });
  if (close) {
    await toFront({ windowId: job.back });
    await browser.tabs.remove(tabId).catch((e) => logProblem('Hirify contacts tab not closed', e));
  }
  return outcome;
}

/** Where the outcome of a job is kept for its waiting page. */
export const outcomeKey = (key: string) => `${key}:outcome`;

/** A tab still on the waiting page whose job is done: what it gave, and the job. */
export async function doneOriginalJob(tab: { url?: string; pendingUrl?: string }): Promise<(OriginalOutcome & { job?: OriginalJob }) | undefined> {
  const key = waitingJobKey(tab);
  if (!key) return undefined;
  const k = outcomeKey(key);
  return (await browser.storage.session.get(k))[k] as (OriginalOutcome & { job?: OriginalJob }) | undefined;
}

/**
 * Hirify's reveal; a Telegram contact it gives is linked to the vacancy by itself (the user's decision); without the
 * companion it is not, and the same reveal again is free.
 */
export async function revealAndSave(s: Settings, slug: string, id: string | undefined): Promise<Revealed> {
  const found = await revealHirify(s.hirifyKey, slug);
  // Kept with the analysis by the companion (its master copy), and in the browser: the Hirify window knows it is revealed
  // when it shows it again (no Hirify call: not every one is free), and follows it (onReveal).
  void browser.storage.local.set({ [revealedKey(slug)]: { links: found.links, contacts: found.contacts } }).catch((e) => logProblem('Hirify reveal not kept', e));
  if (id) void saveHirifyContacts(s, id, { links: found.links, contacts: found.contacts }).catch((e) => logProblem('Hirify contacts not saved', e, { sessionId: id }));
  return found;
}

/** What an earlier reveal of the vacancy gave: the browser's copy, else the companion's of its analysis `id` (then copied here). */
export type SavedReveal = Pick<Revealed, 'links' | 'contacts'>;
export async function savedReveal(slug: string, id?: string): Promise<SavedReveal | undefined> {
  const { mine, auto: auto_ } = await keptReveals(slug);
  if (mine) return mine;
  // The background's reveal for the form prepared ahead (the user's decision, 2026-12-15: shown): it decides nothing (the
  // click on "Apply", a sending or "read" does), but its contacts go with the analysis as the user's reveal's would, so
  // that "✈ Send in Telegram" offers them and they are linked (`hirify.json`).
  if (auto_) {
    if (id && auto_.contacts.length) void loadSettings().then((s) => saveHirifyContacts(s, id, { ...auto_, auto: true })).catch((e) => logProblem('Hirify contacts not saved', e, { sessionId: id }));
    return auto_;
  }
  if (!id) return undefined;
  const { revealed } = await readHirifyReveal(await loadSettings(), id).catch((e) => (void logProblem('Hirify reveal not read from the companion', e, { sessionId: id }), { revealed: null })); // off: not known here
  if (revealed) await browser.storage.local.set({ [revealedKey(slug)]: revealed });
  return revealed ?? undefined;
}

/** Calls `on` with each reveal of the vacancy saved from now on (by the original's tab too); returns the unsubscribe. */
export function onReveal(slug: string, on: (r: SavedReveal) => void): () => void {
  const k = revealedKey(slug);
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    if (area === 'local' && changes[k]?.newValue) on(changes[k].newValue as SavedReveal);
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

async function revealAndCheck(tabId: number, job: OriginalJob, step: (s: 'reveal' | 'check') => void): Promise<OriginalOutcome> {
  try {
    step('reveal');
    const s = await loadSettings();
    const found = await revealAndSave(s, job.slug, job.id);
    if (!found.links.length) return { revealed: found, linked: false };
    const text = hirifyOriginalText(s.hirifyKey, job.slug).catch((e) => (void logProblem('Hirify original text not read', e, { sessionId: job.id }), null));
    step('check');
    const source = await openHirifyOriginal(tabId, found.links, job.id, job.title, job.page, text);
    const byLink = source === 'byLink';
    if (source && !byLink) saveSource(job.id, source);
    return { revealed: found, linked: !!source && !byLink, byLink };
  } catch (e) {
    void logProblem('Hirify original not opened', e, { sessionId: job.id });
    return { linked: false, error: messageOf(e) };
  }
}
