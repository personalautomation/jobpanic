const PARAMS = new URLSearchParams(location.search);
/** The tab this panel belongs to (the panel is opened per tab, see background.ts). */
export const TAB_ID = Number(PARAMS.get('tabId')) || undefined;

export const panelTab = async () => (TAB_ID ? browser.tabs.get(TAB_ID) : (await browser.tabs.query({ active: true, currentWindow: true }))[0]);

export async function waitTabComplete(tabId: number, timeoutMs = 15_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if ((await browser.tabs.get(tabId)).status === 'complete') return;
    await new Promise((r) => setTimeout(r, 300));
  }
}
