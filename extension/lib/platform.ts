// The extension's pages also run as a website on the phone (docs/mobile.md, web/vite.config.ts). There the laptop's own
// things (Word, Explorer, Claude for Windows, forms filled in a tab) are not offered, and some have a phone's way instead.
export const ON_PHONE: boolean = import.meta.env.JOBPANIC_WEB === true;

/** The phone's panel on an address, as a tab with a panel (web/tabs.ts). */
export function phonePanel(url: string, tabId: number, text = ''): string {
  const p = new URLSearchParams({ tabId: String(tabId), url });
  if (text) p.set('text', text);
  return `${location.origin}/app/sidepanel.html?${p}`;
}

/** Said by the phone before a page of the app opens (web/browser.ts): `detail` its address; cancelled = the page shows it itself. */
export const OWN_PAGE = 'jobpanic:own-page';
