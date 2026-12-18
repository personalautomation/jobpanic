// The phone's "tab" with the vacancy (docs/mobile.md): the panel (sidepanel.html?tabId=1&url=…&text=…) analyses the page
// a link was shared from. The companion fetches it (/proxy, the browser cannot: no CORS); here it is shown in a hidden
// frame without scripts, and the extension's own capturePage reads it as it reads a tab. The text shared with the link,
// when it is a vacancy's text (a selection in Chrome), is put in the frame and selected: the capture takes it, as a
// selection on the laptop.
import { tr } from '../../shared/i18n.ts';
import { companionFetch } from './proxy.ts';

export const VACANCY_TAB = 1;

const params = () => new URLSearchParams(location.search);
/** The link shared; changed by `navigate` (the panel follows a post's job link, «На главную ссылку»). */
export const vacancyUrl = () => params().get('url') ?? '';
const sharedText = () => params().get('text') ?? '';

/** The text shared, without its links, when it is long enough to be the vacancy itself (not "Check out this job"). */
export function selectionOf(text: string): string {
  const plain = text.replace(/https?:\/\/\S+/g, '').trim();
  return plain.length >= 300 ? plain : '';
}

let frame: Promise<{ doc: Document; url: string; failed?: string }> | undefined;

async function load(url: string, text: string) {
  let html = '';
  let finalUrl = url;
  let failed: string | undefined;
  if (/^https:\/\//.test(url))
    try {
      const r = await companionFetch(url);
      if (r.status >= 400) failed = `HTTP ${r.status}`;
      else ((html = r.body), (finalUrl = r.url || url));
    } catch (e) {
      failed = (e as Error).message;
    }
  const parsed = new DOMParser().parseFromString(html || '<html><head></head><body></body></html>', 'text/html');
  // Nothing of the page runs: no scripts, no handlers (the frame is sandboxed too), no redirect.
  parsed.querySelectorAll('script, iframe, object, embed, meta[http-equiv]').forEach((el) => el.remove());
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
  return { doc, url: finalUrl, failed: shared ? undefined : failed };
}

/** The page, fetched once per address. */
export const vacancyFrame = () => (frame ??= load(vacancyUrl(), sharedText()));

/** Another address in the "tab": the panel's URL keeps it (a reload shows the same). */
export function navigate(url: string): void {
  const p = params();
  p.set('url', url);
  p.delete('text');
  history.replaceState(null, '', `${location.pathname}?${p}`);
  document.querySelectorAll('iframe[aria-hidden]').forEach((el) => el.remove());
  frame = undefined;
}

/**
 * The extension's executeScript on the vacancy: only the capture runs (by its name, the build is not minified), with the
 * frame's document and the page's address in place of its globals. Anything else meant for the job page (the score's
 * card, "Leave site?") has no page to go to: nothing, as on a page that takes no script.
 */
export async function runInVacancy(func: (...a: any[]) => unknown, args: unknown[] = []): Promise<unknown> {
  if (func.name !== 'capturePage') return undefined;
  const { doc, url, failed } = await vacancyFrame();
  if (failed)
    throw new Error(tr(
      `Не удалось скачать страницу вакансии (${failed}). Выделите текст вакансии в браузере и поделитесь им с JobPanic.`,
      `Could not fetch the vacancy's page (${failed}). Select the vacancy's text in the browser and share it with JobPanic.`,
    ));
  // eslint-disable-next-line no-new-func
  const run = new Function('document', 'location', 'window', 'args', `return (${func.toString()}).apply(null, args)`);
  return run(doc, new URL(url), doc.defaultView, args);
}
