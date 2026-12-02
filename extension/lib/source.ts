// Original posting search: gather candidate URLs (apply link, ATS boards, web search), open each in a
// background tab, compare its text with the current vacancy, decide. The texts decide, not the model.
import { similarity, titleSimilarity } from '../../shared/similarity.ts';
import { canonicalUrl, hostOf, isAtsHost, isCompanySite, siteOf } from '../../shared/urls.ts';
import { tr } from '../../shared/i18n.ts';
import type { SourceResult } from '../../shared/source.ts';
import { CompanionOffline, insteadOfBrowser, searchWebThere } from './companion.ts';
import { type LocalAnswer, searchBoards, searchWebDirect } from './engine-client.ts';
import { logProblem } from './problems.ts';
import { type PageCapture, capturePage } from './extract.ts';
import type { Settings } from './settings.ts';

interface Candidate {
  url: string;
  title?: string;
  method: string;
}

interface Checked {
  url: string;
  finalUrl: string;
  method: string;
  similarity: number;
  titleSimilarity: number;
}

/** Confident: near-identical text, or clearly similar text with the same title. */
const confident = (c: Checked) => c.similarity >= 0.8 || (c.similarity >= 0.5 && c.titleSimilarity >= 0.5);
/** Worth showing as "maybe". */
const plausible = (c: Checked) => c.similarity >= 0.3 || c.titleSimilarity >= 0.8;

function waitForLoad(tabId: number, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      browser.tabs.onUpdated.removeListener(listener);
      resolve();
    };
    const listener = (id: number, info: { status?: string }) => {
      if (id === tabId && info.status === 'complete') done();
    };
    const timer = setTimeout(done, timeoutMs);
    browser.tabs.onUpdated.addListener(listener);
  });
}

/** Opens the candidate in a background tab (so script-rendered pages like Workday work), captures, compares. */
async function check(c: Candidate, base: PageCapture, baseTitle: string): Promise<Checked | null> {
  const tab = await browser.tabs.create({ url: c.url, active: false });
  try {
    await waitForLoad(tab.id!, 20_000);
    await new Promise((r) => setTimeout(r, 2500));
    const [inj] = await browser.scripting.executeScript({ target: { tabId: tab.id! }, func: capturePage });
    const page = inj?.result as PageCapture | undefined;
    const final = (await browser.tabs.get(tab.id!)).url ?? c.url;
    if (!page?.description) return null;
    return {
      url: c.url,
      finalUrl: final,
      method: c.method,
      similarity: similarity(base.description, page.description),
      titleSimilarity: Math.max(titleSimilarity(baseTitle, page.title || ''), titleSimilarity(baseTitle, page.pageTitle || ''), c.title ? titleSimilarity(baseTitle, c.title) : 0),
    };
  } catch {
    return null;
  } finally {
    browser.tabs.remove(tab.id!).catch(() => {});
  }
}

const pct = (n: number) => Math.round(n * 100);

/** Throws when the companion is needed and off: then the search was not done, which is not a result to keep. */
export async function findSource(
  s: Settings,
  d: Pick<LocalAnswer, 'sessionId' | 'clientId' | 'result'>,
  base: PageCapture,
  progress: (text: string) => void,
): Promise<SourceResult> {
  const now = () => new Date().toISOString();
  // Step 0: already on an applicant tracking system = the company's own job board.
  if (isAtsHost(base.url)) return { status: 'already_source', method: 'ats-host', url: base.url, checkedAt: now() };

  const id = d.clientId ?? d.sessionId;
  const v = d.result.vacancy;
  const title = v.position || v.title;
  const here = canonicalUrl(base.url);
  const isHere = (url: string) => !!here && canonicalUrl(url) === here;
  const seen = new Set<string>([here]);
  const checked: Checked[] = [];
  let companyWebsite: string | undefined;

  const verify = async (list: Candidate[]): Promise<Checked | null> => {
    for (const c of list) {
      const key = canonicalUrl(c.url);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      progress(`${tr('Проверяю', 'Checking')} ${hostOf(c.url)}…`);
      const r = await check(c, base, title);
      if (r) checked.push(r);
      if (r && confident(r)) return r;
    }
    return null;
  };

  const decide = (hit: Checked, method: string): SourceResult => {
    // Confirmed posting on the very site we are on: this page is the original.
    const sameSite = (!!siteOf(base.url) && siteOf(hit.finalUrl) === siteOf(base.url)) || isHere(hit.finalUrl);
    return {
      status: sameSite ? 'already_source' : 'found',
      method,
      url: sameSite ? base.url : hit.finalUrl,
      similarity: pct(hit.similarity),
      titleSimilarity: pct(hit.titleSimilarity),
      companyWebsite,
      checkedAt: now(),
    };
  };

  const thisPage = (method: string): SourceResult => ({ status: 'already_source', method, url: base.url, companyWebsite, checkedAt: now() });

  try {
    // Step 1: "Apply on company website" link from the page.
    if (base.applyUrl) {
      const hit = await verify([{ url: base.applyUrl, method: 'apply-link' }]);
      if (hit) return decide(hit, hit.method);
    }
    // Step 2: public ATS boards by company name.
    progress(tr('Ищу на досках вакансий компании…', 'Searching the company’s job boards…'));
    const boards = await searchBoards(v.company, title).catch((e) => {
      void logProblem('job boards not searched', e);
      return [] as Candidate[];
    });
    const atsHit = await verify(boards);
    if (atsHit) return decide(atsHit, atsHit.method);
    // `verify` skips this very page. On a board of the company it is the original for certain.
    const board = boards.find((c) => isHere(c.url));
    if (board) return thisPage(board.method);
    // Step 3: web search by Claude.
    if (s.sourceWebSearch) {
      progress(tr('Ищу сайт компании и вакансию в интернете (до минуты)…', 'Searching the web for the company site and the posting (up to a minute)…'));
      const vacancy = { company: v.company, title, location: v.location, url: base.url, description: base.description };
      // As with the analysis: what the API refuses to the browser is left to the companion.
      const direct = s.provider === 'api' && s.apiKey ? await searchWebDirect(id, vacancy) : { useCompanion: undefined };
      const web = 'useCompanion' in direct ? await insteadOfBrowser(direct.useCompanion, searchWebThere(s, id, vacancy)) : direct;
      companyWebsite = web.companyWebsite || undefined;
      const webHit = await verify(web.candidates);
      if (webHit) return decide(webHit, webHit.method);
      // The model can name an aggregator by mistake: this page must also be on the company's site.
      if (companyWebsite && isCompanySite(base.url, companyWebsite) && web.candidates.some((c) => isHere(c.url))) return thisPage('web');
    }
  } catch (e) {
    if (e instanceof CompanionOffline) throw e;
    void logProblem('source search failed', e, { site: hostOf(base.url), sessionId: id });
    return { status: 'error', error: e instanceof Error ? e.message : String(e), checkedAt: now() };
  }
  const maybe = checked.filter(plausible).sort((a, b) => b.similarity - a.similarity);
  return maybe.length
    ? {
        status: 'candidates',
        candidates: maybe.map((c) => ({ url: c.finalUrl, similarity: pct(c.similarity), titleSimilarity: pct(c.titleSimilarity), method: c.method })),
        companyWebsite,
        checkedAt: now(),
      }
    : { status: 'not_found', companyWebsite, checkedAt: now() };
}

/**
 * Opens the page to apply on that Hirify names. Linked to the analysis only when its text is confirmed, as any other
 * original posting (the link can lead to a list of jobs): returns the result to keep. Otherwise a plain tab and null.
 * `text`: the employer's own text, when there is one. `step`: told which link is being checked (each can take 20 s).
 * `open` false: no tab (the Hirify window shows the page itself).
 */
export async function openHirifyOriginal(links: string[], id: string, title: string, page: PageCapture, text: string | null, step?: (n: number, of: number) => void, open = true): Promise<SourceResult | null> {
  const base = text ? { ...page, description: text } : page;
  const tried = links.slice(0, 3);
  for (const [i, url] of tried.entries()) {
    step?.(i + 1, tried.length);
    const c = await check({ url, method: 'hirify' }, base, title);
    if (!c || !confident(c) || siteOf(c.finalUrl) === siteOf(page.url)) continue;
    if (open) await openSourceTab(c.finalUrl, id, pct(c.similarity), page.url);
    return { status: 'found', method: c.method, url: c.finalUrl, similarity: pct(c.similarity), titleSimilarity: pct(c.titleSimilarity), checkedAt: new Date().toISOString() };
  }
  if (links[0] && open) await toFront(await browser.tabs.create({ url: links[0] }));
  return null;
}

/**
 * The window of a tab just opened, brought to the front: from the Hirify queue's window (a popup, on the whole screen)
 * the tab goes to a normal window under it, and the click seemed to do nothing.
 */
export const toFront = async (tab: { windowId?: number }) => {
  if (tab.windowId !== undefined) await browser.windows.update(tab.windowId, { focused: true }).catch(() => {});
};

/** A tab opened for an original posting. */
export interface OpenedFrom {
  /** The analysis it was found from (its session id or clientId). */
  id: string;
  /** Where that analysis was made. */
  via: string;
  similarity?: number;
  /** The original posting's address, and when the tab was opened. */
  url: string;
  at: string;
}

// By tab, until Chrome is closed. Not in the panel's path: a click on the icon sets that again, and cannot read it
// first (the panel must be opened in the click itself).
const openedKey = (tabId: number) => `openedFrom:${tabId}`;

/**
 * What this page was opened from; undefined for another page the tab has moved to: that is another vacancy. Only the
 * exact posting, at the user's decision: when the site changes its address later (or the clocks differ, see `since`),
 * the link may be lost and the analysis or the search repeated, but different vacancies are never joined.
 */
export async function openedFrom(tabId: number | undefined, url: string): Promise<OpenedFrom | undefined> {
  if (!tabId) return undefined;
  const key = openedKey(tabId);
  const from = (await browser.storage.session.get(key))[key] as OpenedFrom | undefined;
  return from && canonicalUrl(from.url) === canonicalUrl(url) ? from : undefined;
}

/** Opens the original posting in a new tab with its own panel, which analyses it. */
export async function openSourceTab(url: string, id: string, similarity: number | undefined, fromUrl: string): Promise<void> {
  const tab = await browser.tabs.create({ url, active: false });
  const from: OpenedFrom = { id, via: hostOf(fromUrl), similarity, url, at: new Date().toISOString() };
  await browser.storage.session.set({ [openedKey(tab.id!)]: from });
  await browser.sidePanel.setOptions({ tabId: tab.id!, path: `sidepanel.html?tabId=${tab.id}`, enabled: true });
  await browser.tabs.update(tab.id!, { active: true });
  await toFront(tab);
}
