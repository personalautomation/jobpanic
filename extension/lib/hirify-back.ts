// Back to the Hirify window after applying (the user's request, 2026-12-10): "↗ Откликнуться" there opens the original in
// a tab of its own; once it is marked sent in that tab's panel (the button, or a sending in Telegram or by e-mail from it), the tab closes itself and the window comes back,
// which shows that it was sent and goes on to the next vacancy. Only for a tab opened that way.
import { logProblem } from './problems.ts';

/** Where the original's tab goes back to: the Hirify window's tab, and the vacancy it was opened for (Hirify's slug). */
export interface HirifyBack {
  tabId: number;
  slug: string;
}

const backKey = (tabId: number) => `hirifyBack:${tabId}`;
/** Said by the tab going back, read by the window: this vacancy was just sent (`at` makes each saying a change). */
const SENT_BACK = 'hirifySentBack';
interface SentBack {
  slug: string;
  at: number;
  /** The page the tab was marked sent on. */
  url: string;
}

/** Kept by tab until Chrome is closed (the tab may move on to the employer's form). */
export const keepBack = (tabId: number, back: HirifyBack) =>
  browser.storage.session.set({ [backKey(tabId)]: back }).catch((e) => logProblem('Hirify back not kept', e));

/**
 * After the application is sent or marked sent in this panel: when its tab was opened from the Hirify window, and that window (or another
 * Hirify one) is open, the window is told, brought back, and this tab closed. Otherwise nothing.
 */
export async function backAfterSent(): Promise<void> {
  const tabId = Number(new URLSearchParams(location.search).get('tabId')) || undefined;
  if (!tabId) return; // not a panel (the Hirify window itself)
  try {
    const k = backKey(tabId);
    const back = (await browser.storage.session.get(k))[k] as HirifyBack | undefined;
    if (!back) return;
    // An update of the extension opens the window again, as another tab (lib/update.ts).
    const hirify = (await browser.tabs.get(back.tabId).catch(() => null)) ?? (await browser.tabs.query({})).find((t) => t.url?.startsWith(browser.runtime.getURL('/hirify.html')));
    if (!hirify?.id) return; // the window was closed: the tab stays
    const url = (await browser.tabs.get(tabId).catch(() => null))?.url ?? '';
    await browser.storage.session.remove(k);
    await new Promise((r) => setTimeout(r, 500)); // the button's ✓ seen
    await browser.tabs.update(hirify.id, { active: true });
    await browser.windows.update(hirify.windowId, { focused: true }).catch((e) => logProblem('Hirify window not focused', e));
    // Told once it is in front: its flash is seen from the start.
    await browser.storage.session.set({ [SENT_BACK]: { slug: back.slug, at: Date.now(), url } satisfies SentBack });
    await browser.tabs.remove(tabId);
  } catch (e) {
    void logProblem('Hirify window not brought back', e);
  }
}

/**
 * Calls `on` with the vacancy's slug and the page marked sent each time an original's tab goes back to the window after it
 * was sent; returns the unsubscribe.
 */
export function onSentBack(on: (slug: string, url: string) => void): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string) => {
    const v = area === 'session' ? (changes[SENT_BACK]?.newValue as SentBack | undefined) : undefined;
    if (v) on(v.slug, v.url ?? '');
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
