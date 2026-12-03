// The panel of an original's tab (`openOriginalTab`) does the job first: the reveal, the link, the check. It runs in
// that panel, so it is not lost when the panel that was clicked goes away (the user's decision, 2026-12-03).
import { telegramUsername } from '../../shared/telegram.ts';
import { saveHirifyContacts } from './companion.ts';
import { saveSource } from './engine-client.ts';
import { type Revealed, hirifyOriginalText, revealHirify } from './hirify.ts';
import { messageOf } from './action.ts';
import { logProblem } from './problems.ts';
import { loadSettings } from './settings.ts';
import { type OriginalJob, openHirifyOriginal, originalJobDone } from './source.ts';

/** What the reveal gave and whether the page was linked to the analysis; or why it failed. */
export interface OriginalOutcome {
  revealed?: Revealed;
  linked: boolean;
  error?: string;
}

export async function runOriginalJob(tabId: number, key: string, job: OriginalJob, step: (s: 'reveal' | 'check') => void): Promise<OriginalOutcome> {
  const outcome = await revealAndCheck(tabId, job, step);
  // For the waiting page: without a link the tab stays on it, and must not seem to wait for ever.
  await browser.storage.session.set({ [outcomeKey(key)]: outcome }).catch(() => {});
  await originalJobDone(key);
  return outcome;
}

/** Where the outcome of a job is kept for its waiting page. */
export const outcomeKey = (key: string) => `${key}:outcome`;

async function revealAndCheck(tabId: number, job: OriginalJob, step: (s: 'reveal' | 'check') => void): Promise<OriginalOutcome> {
  try {
    step('reveal');
    const s = await loadSettings();
    const found = await revealHirify(s.hirifyKey, job.slug);
    // A Telegram contact Hirify gives is linked to the vacancy by itself (the user's decision); without the companion it
    // is not, and the same reveal again is free.
    const telegram = found.contacts.filter((c) => telegramUsername(c));
    if (telegram.length) void saveHirifyContacts(s, job.id, telegram).catch((e) => logProblem('Hirify contacts not saved', e, { sessionId: job.id }));
    if (!found.links.length) return { revealed: found, linked: false };
    const text = hirifyOriginalText(s.hirifyKey, job.slug).catch((e) => (void logProblem('Hirify original text not read', e, { sessionId: job.id }), null));
    step('check');
    const source = await openHirifyOriginal(tabId, found.links, job.id, job.title, job.page, text);
    if (source) saveSource(job.id, source);
    return { revealed: found, linked: !!source };
  } catch (e) {
    void logProblem('Hirify original not opened', e, { sessionId: job.id });
    return { linked: false, error: messageOf(e) };
  }
}
