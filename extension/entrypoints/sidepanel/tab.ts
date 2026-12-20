const PARAMS = new URLSearchParams(location.search);
/** The tab this panel belongs to (the panel is opened per tab, see background.ts). */
export const TAB_ID = Number(PARAMS.get('tabId')) || undefined;

/**
 * The analysis the phone asked this panel to fill its form in for (docs/mobile.md «💻 Заполнить на компьютере»): the
 * panel is then a tab of its own beside the form (Chrome opens a side panel only on a click), and tells the companion.
 */
export const PHONE_FILL = PARAMS.get('phone') ?? undefined;

export const panelTab = async () => (TAB_ID ? browser.tabs.get(TAB_ID) : (await browser.tabs.query({ active: true, currentWindow: true }))[0]);

export async function waitTabComplete(tabId: number, timeoutMs = 15_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if ((await browser.tabs.get(tabId)).status === 'complete') return;
    await new Promise((r) => setTimeout(r, 300));
  }
}
