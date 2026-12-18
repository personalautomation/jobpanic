// The phone's tabs (docs/mobile.md). The panel (sidepanel.html?tabId=…&url=…&text=…) analyses the page in its tab,
// VACANCY_TAB: 1 for a link shared, its address kept in the panel's own. The search for the original posting and Hirify's links open more
// tabs in the background (ids never reused, as Chrome's), as the extension does. Each is a page the companion fetched (/proxy: the browser cannot,
// no CORS), laid out in a hidden frame where nothing of it runs, read by the extension's own capturePage. The text shared
// with the link, when it is a vacancy's text (a selection in Chrome), is put in that tab's frame and selected: the capture
// takes it, as a selection on the laptop.
import { tr } from '../../shared/i18n.ts';
import { companionFetch } from './proxy.ts';

/** The panel's tab: 1 for a link shared, a background tab's own id when it was brought to the front (browser.ts). */
export const VACANCY_TAB = Number(new URLSearchParams(location.search).get('tabId')) || 1;

interface Page { doc: Document; url: string; failed?: string; el: HTMLIFrameElement }
interface Tab { id: number; url: string; page?: Promise<Page> }

const params = () => new URLSearchParams(location.search);
/** A page of the app (dashboard.html, waiting.html…), not a site's. */
export const ownPage = (url: string) => new URL(url, location.href).origin === location.origin;

/** The panel on an address, as the phone's tab with a panel. */
export function panelFor(url: string, { tabId = VACANCY_TAB, text = '' } = {}): string {
  const p = new URLSearchParams({ tabId: String(tabId), url });
  if (text) p.set('text', text);
  return `${location.origin}/app/sidepanel.html?${p}`;
}
/** Tab 1's address: the link shared, or where the panel led it since. */
const vacancyUrl = () => params().get('url') ?? '';
const sharedText = () => params().get('text') ?? '';

/** The text shared, without its links, when it is long enough to be the vacancy itself (not "Check out this job"). */
function selectionOf(text: string): string {
  const plain = text.replace(/https?:\/\/\S+/g, '').trim();
  return plain.length >= 300 ? plain : '';
}

async function load(url: string, text = ''): Promise<Page> {
  let html = '';
  let finalUrl = url;
  let failed: string | undefined;
  // A page of the app (the waiting page of a Hirify original) is no vacancy: nothing to fetch.
  if (!ownPage(url))
    if (!/^https:\/\//.test(url)) failed = tr('адрес не https', 'not an https address');
    else
      try {
        const r = await companionFetch(url);
        if (r.status >= 400) failed = `HTTP ${r.status}`;
        else ((html = r.body), (finalUrl = r.url || url));
      } catch (e) {
        failed = (e as Error).message;
      }
  const parsed = new DOMParser().parseFromString(html || '<html><head></head><body></body></html>', 'text/html');
  // Nothing of the page runs: no scripts, no handlers (the frame is sandboxed too), no redirect.
  parsed.querySelectorAll('script, link, iframe, object, embed, meta[http-equiv]').forEach((el) => el.remove());
  // Nor does it load anything (its styles, images, pixels): the companion fetched the page, the phone asks the site nothing.
  const csp = parsed.createElement('meta');
  csp.httpEquiv = 'Content-Security-Policy';
  csp.content = "default-src 'none'; style-src 'unsafe-inline'";
  parsed.head.prepend(csp);
  const base = parsed.createElement('base');
  base.href = finalUrl;
  parsed.head.prepend(base);
  const shared = selectionOf(text);
  if (shared) {
    const pre = parsed.createElement('pre');
    pre.id = 'jobpanic-shared';
    pre.style.whiteSpace = 'pre-wrap';
    pre.textContent = shared;
    parsed.body.append(pre);
  }
  const el = document.createElement('iframe');
  el.sandbox.add('allow-same-origin'); // read from here; nothing of it runs
  el.setAttribute('aria-hidden', 'true');
  // Laid out (innerText needs it), never seen.
  el.style.cssText = 'position:fixed;left:-20000px;top:0;width:1200px;height:900px;opacity:0;pointer-events:none';
  el.srcdoc = '<!doctype html>' + parsed.documentElement.outerHTML;
  const loaded = new Promise((r) => (el.onload = r));
  document.body.append(el);
  await loaded;
  const doc = el.contentDocument!;
  const pre = doc.getElementById('jobpanic-shared');
  if (pre) doc.getSelection()?.selectAllChildren(pre);
  return { doc, url: finalUrl, failed: shared ? undefined : failed, el };
}

const vacancy: Tab = { id: VACANCY_TAB, url: '' };
const others = new Map<number, Tab>();
// Never one an earlier page of this phone tab gave (`openedFrom:<id>` stays in its sessionStorage), as Chrome's.
let next = Date.now();

function tabOf(id: number): Tab | undefined {
  if (id !== VACANCY_TAB) return others.get(id);
  vacancy.url = vacancyUrl();
  vacancy.page ??= load(vacancy.url, sharedText());
  return vacancy;
}

/** As `browser.tabs.get` gives it; undefined: no such tab. */
export function tabInfo(id: number) {
  const tab = tabOf(id);
  return tab && { id, url: tab.url, status: 'complete', title: '', windowId: 1, active: id === VACANCY_TAB, index: 0 };
}

/** Loaded: the address it came to (after the companion followed redirects). */
type OnLoaded = (id: number, url: string) => void;

function start(tab: Tab, url: string, onLoaded: OnLoaded, text?: string): void {
  void tab.page?.then((p) => p.el.remove());
  tab.url = url;
  tab.page = load(url, text);
  void tab.page.then((p) => {
    if (tab.page === undefined) return; // closed meanwhile
    tab.url = p.url;
    if (tab.id === VACANCY_TAB) keepUrl(p.url);
    onLoaded(tab.id, p.url);
  });
}

/** Tab 1's address in the panel's own: a reload shows the same page. */
function keepUrl(url: string): void {
  const p = params();
  p.set('url', url);
  p.delete('text');
  history.replaceState(null, '', `${location.pathname}?${p}`);
}

/** A tab opened in the background (the original posting's candidates, Hirify's other links). */
export function openInBackground(url: string, onLoaded: OnLoaded): number {
  const tab: Tab = { id: next++, url };
  others.set(tab.id, tab);
  start(tab, url, onLoaded);
  return tab.id;
}

/** Another address in a tab: fetched anew. */
export function navigate(id: number, url: string, onLoaded: OnLoaded): void {
  const tab = tabOf(id);
  if (!tab) return;
  if (id === VACANCY_TAB) keepUrl(url);
  start(tab, url, onLoaded);
}

/** Tab 1 is the panel's own page: it is never closed. */
export function close(id: number): void {
  const tab = others.get(id);
  if (!tab) return;
  others.delete(id);
  void tab.page?.then((p) => p.el.remove());
  tab.page = undefined;
}

/**
 * The extension's executeScript in a tab: only the capture runs (by its name, the build is not minified), with the
 * frame's document and the page's address in place of its globals. Anything else meant for a job page (the score's card,
 * "Leave site?") has no page to go to: nothing, as on a page that takes no script.
 */
export async function runIn(id: number, func: (...a: any[]) => unknown, args: unknown[] = []): Promise<unknown> {
  const page = func.name === 'capturePage' ? await tabOf(id)?.page : undefined;
  if (!page) return undefined;
  if (page.failed)
    throw new Error(tr(
      `Не удалось скачать страницу вакансии (${page.failed}). Выделите текст вакансии в браузере и поделитесь им с JobPanic.`,
      `Could not fetch the vacancy's page (${page.failed}). Select the vacancy's text in the browser and share it with JobPanic.`,
    ));
  // eslint-disable-next-line no-new-func
  const run = new Function('document', 'location', 'window', 'args', `return (${func.toString()}).apply(null, args)`);
  return run(page.doc, new URL(page.url), page.doc.defaultView, args);
}
