// Original posting search: gather candidate URLs (apply link, ATS boards, web search), open each in a
// background tab, compare its text with the current vacancy, decide. The texts decide, not the model.
import { similarity, titleSimilarity } from '../../shared/similarity.ts';
import { canonicalUrl, hostOf, isAtsHost, isCompanySite, isLink, namesOneJob, siteOf, withoutRole } from '../../shared/urls.ts';
import { jobKey, postingKey } from '../../shared/form-prep.ts';
import { tr } from '../../shared/i18n.ts';
import type { SourceResult } from '../../shared/source.ts';
import { CompanionOffline, insteadOfBrowser, searchWebThere } from './companion.ts';
import { type LocalAnswer, searchBoards, searchWebDirect } from './engine-client.ts';
import { logProblem, withDetails } from './problems.ts';
import { type PageCapture, capturePage } from './extract.ts';
import type { Settings } from './settings.ts';
import { messageOf } from '../../shared/problems.ts';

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

/** `from`: a page the tab is leaving, whose own 'complete' does not count. */
export function waitForLoad(tabId: number, timeoutMs: number, from?: string): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      browser.tabs.onUpdated.removeListener(listener);
      resolve();
    };
    const listener = (id: number, info: { status?: string }, tab?: { url?: string }) => {
      if (id === tabId && info.status === 'complete' && !(from && tab?.url?.startsWith(from))) done();
    };
    const timer = setTimeout(done, timeoutMs);
    browser.tabs.onUpdated.addListener(listener);
  });
}

/** Opens the candidate in a background tab (so script-rendered pages like Workday work), captures, compares. */
async function check(c: Candidate, base: PageCapture, baseTitle: string): Promise<Checked | null> {
  const tab = await browser.tabs.create({ url: c.url, active: false });
  try {
    return await checkTab(tab.id!, waitForLoad(tab.id!, 20_000), c, base, baseTitle);
  } finally {
    browser.tabs.remove(tab.id!).catch(() => {});
  }
}

/**
 * Captures the page a tab shows once `loaded`, and compares it; the tab is left as it is. In the user's own tab that may
 * be a page the user went on to from the employer's (its form to apply): it is still this vacancy's (the user's
 * decision, 2026-12-11), and linked as any other only when its text matches.
 */
async function checkTab(tabId: number, loaded: Promise<void>, c: Candidate, base: PageCapture, baseTitle: string): Promise<Checked | null> {
  try {
    await loaded;
    await new Promise((r) => setTimeout(r, 2500));
    const [inj] = await browser.scripting.executeScript({ target: { tabId }, func: capturePage });
    const page = inj?.result as PageCapture | undefined;
    const final = (await browser.tabs.get(tabId)).url ?? c.url;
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
    return { status: 'error', error: messageOf(e), checkedAt: now() };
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

/** What the panel of an original's tab does first: the reveal, the link, the check (`lib/original-job.ts`). Kept in storage.session under the key in the tab's address. */
export interface OriginalJob {
  slug: string;
  /** The analysis of Hirify's page (its session id or clientId). */
  id: string;
  title: string;
  /** Hirify's page, without its markup. */
  page: PageCapture;
  /** The Hirify window's own tab: a vacancy marked sent in this tab brings it back and closes this one (lib/hirify-back.ts). */
  backTab?: number;
}

/**
 * The tab for the page to apply on that Hirify names, opened at once with its panel (the user's decisions, 2026-12-02
 * and 03): its panel does the rest (`runOriginalJob`), so nothing is lost when the panel that was clicked goes away
 * (a panel belongs to its tab, and this tab takes the front). Chrome opens a panel only right after the click.
 */
export async function openOriginalTab(job: OriginalJob): Promise<void> {
  // The job goes first and is named in the page's address: whatever happens to the panel clicked once the tab is in
  // front, the tab's own panel finds it, also when the user has to click the icon there.
  const key = `originalJob:${crypto.randomUUID()}`;
  void browser.storage.session.set({ [key]: { ...job, page: { ...job.page, html: undefined } } });
  const tab = await browser.tabs.create({ url: `${waitingPage()}?job=${encodeURIComponent(key)}`, active: true });
  // No await before open() but the tab's: it must run inside the click's user gesture.
  withPanel(tab.id!, 'original tab panel not opened');
  await toFront(tab);
}

/** The tab's own panel, opened: Chrome lets it open only within about 5 s of the user's click (tried 2026-12-18). */
function withPanel(tabId: number, failed: string): void {
  const logged = (e: unknown) => logProblem(failed, withDetails(e as Error, { expected: true }));
  void browser.sidePanel.setOptions({ tabId, path: `sidepanel.html?tabId=${tabId}`, enabled: true }).catch(logged);
  void browser.sidePanel.open({ tabId }).catch(logged);
}

/** The page an original's tab shows until its panel leads it to the link. */
const waitingPage = () => browser.runtime.getURL('/waiting.html');

/** The job of a tab still on the waiting page (by its address: `pendingUrl` while it loads), not dealt with yet. */
export async function originalJob(tab: { url?: string; pendingUrl?: string }): Promise<{ key: string; job: OriginalJob } | undefined> {
  const key = waitingJobKey(tab);
  const job = key ? ((await browser.storage.session.get(key))[key] as OriginalJob | undefined) : undefined;
  return key && job ? { key, job } : undefined;
}
/** The key of the job named in a waiting page's address (`pendingUrl` while it loads); null on any other page. */
export function waitingJobKey(tab: { url?: string; pendingUrl?: string }): string | null {
  const url = tab.pendingUrl || tab.url || '';
  return url.startsWith(waitingPage()) ? new URL(url).searchParams.get('job') : null;
}
export const originalJobDone = (key: string) => browser.storage.session.remove(key);

/**
 * Leads the tab to the first link, and links the page to the analysis only when its text is confirmed, as any other
 * original posting (the link can lead to a list of jobs). Returns the result to keep, or null when nothing was
 * confirmed; 'byLink' when it is not, but the tab knows the vacancy by Hirify's link (below). `text`: the employer's own
 * text, when there is one (asked meanwhile).
 */
export async function openHirifyOriginal(tabId: number, links: string[], id: string, title: string, page: PageCapture, text: Promise<string | null>): Promise<SourceResult | 'byLink' | null> {
  if (!links[0]) return null;
  // Where the first link led (after its redirects), read once when it commits: not later, when the user may have moved on.
  const arrived = new Promise<string>((resolve) => {
    const done = (url: string) => (browser.webNavigation.onCommitted.removeListener(on), clearTimeout(timer), resolve(url));
    const on = (d: { tabId: number; frameId: number; url: string }) => d.tabId === tabId && d.frameId === 0 && isLink(d.url) && done(d.url);
    const timer = setTimeout(() => done(''), 20_000);
    browser.webNavigation.onCommitted.addListener(on);
  });
  // Waited for from before the move: a fast page may finish before a listener added after it; the waiting page's own
  // 'complete' does not count.
  const loaded = waitForLoad(tabId, 20_000, waitingPage());
  await browser.tabs.update(tabId, { url: links[0] });
  const employer = await text;
  const base = employer ? { ...page, description: employer } : page;
  const sameText = !!employer && employer.trim() === page.description.trim();
  for (const [n, url] of links.slice(0, 3).entries()) {
    // The first link is checked in the tab that shows it, not in a second tab of the same page that comes and goes
    // (the user's request, 2026-12-10); the others, rare, in a background tab each.
    const c = n === 0 ? await checkTab(tabId, loaded, { url, method: 'hirify' }, base, title) : await check({ url, method: 'hirify' }, base, title);
    if (!c || !confident(c) || siteOf(c.finalUrl) === siteOf(page.url)) continue;
    const shown = (await browser.tabs.get(tabId).catch(() => null))?.url ?? '';
    if (canonicalUrl(shown) !== canonicalUrl(c.finalUrl)) await browser.tabs.update(tabId, { url: c.finalUrl });
    await setOpenedFrom(tabId, { id, via: hostOf(page.url), similarity: pct(c.similarity), url: c.finalUrl, at: new Date().toISOString(), sameText, page: page.url });
    return { status: 'found', method: c.method, url: c.finalUrl, similarity: pct(c.similarity), titleSimilarity: pct(c.titleSimilarity), checkedAt: new Date().toISOString() };
  }
  // The texts differ (a recruiter's post, a short page), but Hirify gave this link for this vacancy: the page the tab
  // shows is still its, and its analysis joins the vacancy as its original, main link and company included (the user's
  // decisions, 2026-12-04), only when the address names one vacancy: a list of jobs would join other vacancies to it.
  // Nothing is saved as the search's result. Never a repeat by `sameText`: it is analysed itself. By the address the first
  // link came to (`arrived`): a link that redirects is known by that one.
  const shown = await arrived;
  if (!shown || siteOf(shown) === siteOf(page.url) || !namesOneJob(shown)) return null;
  await setOpenedFrom(tabId, { id, via: hostOf(page.url), url: shown, at: new Date().toISOString(), page: page.url, byLink: true });
  return 'byLink';
}

/**
 * The window of a tab just opened, brought to the front: opened from a window that is not the focused one (a panel's
 * popup, another window), the click would seem to do nothing.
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
  /**
   * That analysis was made from the employer's own text (Hirify's original): the page is then a repeat of it, not
   * analysed again, whatever the similarity of their texts: Hirify says they are one (the user's decisions, 2026-12-03); but
   * an analysis of a text under 200 characters gives way to the page's fuller one (matchAnalysed).
   */
  sameText?: boolean;
  /** The address of the analysis it was found from: with `sameText`, the repeat is looked up by it (and by that analysis's text). */
  page?: string;
  /** Hirify gave its link, but the texts did not match: the vacancy's page, not a confirmed original. */
  byLink?: boolean;
}

// By tab, until Chrome is closed. Not in the panel's path: a click on the icon sets that again, and cannot read it
// first (the panel must be opened in the click itself).
const openedKey = (tabId: number) => `openedFrom:${tabId}`;

/**
 * What this page was opened from; undefined for another page the tab has moved to: that is another vacancy. Only the
 * exact posting or its form to apply (`postingKey`), at the user's decision: when the site changes its address later (or the clocks differ, see `since`),
 * the link may be lost and the analysis or the search repeated, but different vacancies are never joined.
 */
export async function openedFrom(tabId: number | undefined, url: string): Promise<OpenedFrom | undefined> {
  if (!tabId) return undefined;
  const key = openedKey(tabId);
  const from = (await browser.storage.session.get(key))[key] as OpenedFrom | undefined;
  // A LinkedIn post is read without the role its analysis's address names.
  // Its form to apply ("…/apply") is the same posting: the user often goes on to it before the panel analyses.
  return from && (canonicalUrl(withoutRole(from.url)) === canonicalUrl(withoutRole(url)) || (!!jobKey(from.url) && jobKey(from.url) === postingKey(url))) ? from : undefined;
}

const setOpenedFrom = (tabId: number, from: OpenedFrom) => browser.storage.session.set({ [openedKey(tabId)]: from });

/**
 * «↗ Откликнуться» of the vacancy's page (the user's decision, 2026-12-18): the page to apply on in a new tab in front, with
 * its panel, linked to analysis `id` (`page`: its address) as one of the same text, so the panel shows it, not a new
 * analysis (but see `sameText`), and fills in the form prepared there. Called in the click: Chrome opens the panel within about 5 s of it.
 */
export async function openApplyTab(url: string, id: string, page: string): Promise<number> {
  const tab = await browser.tabs.create({ url, active: true });
  // Known before the panel starts: it reads it first.
  await setOpenedFrom(tab.id!, { id, via: hostOf(page), url, at: new Date().toISOString(), sameText: true, page });
  withPanel(tab.id!, 'apply tab panel not opened');
  return tab.id!;
}

/**
 * «💻 Заполнить на компьютере» of the phone (docs/mobile.md): as `openApplyTab`, but with no click Chrome opens no side
 * panel, so the panel runs in a tab of its own behind the form (`phone`: it tells the companion how far it got). Called
 * by the page Chrome was given on the command line (`sidepanel.html?fill=…`), which becomes that panel.
 */
export async function openFillTab(url: string, id: string, page: string): Promise<void> {
  const tab = await browser.tabs.create({ url, active: true });
  await setOpenedFrom(tab.id!, { id, via: hostOf(page), url, at: new Date().toISOString(), sameText: true, page });
  // A click on the icon there opens its own panel too: it fills nothing twice (only empty fields are filled).
  await browser.sidePanel.setOptions({ tabId: tab.id!, path: `sidepanel.html?tabId=${tab.id}`, enabled: true });
  // The panel reads the tab's address at once: it has none while the page is only asked for.
  for (const until = Date.now() + 15_000; Date.now() < until && (await browser.tabs.get(tab.id!)).status !== 'complete'; ) await new Promise((r) => setTimeout(r, 300));
  location.replace(`sidepanel.html?${new URLSearchParams({ tabId: String(tab.id), phone: id })}`);
}

/** Opens the original posting in a new tab with its own panel, which analyses it. */
export async function openSourceTab(url: string, id: string, similarity: number | undefined, fromUrl: string): Promise<void> {
  const tab = await browser.tabs.create({ url, active: false });
  await setOpenedFrom(tab.id!, { id, via: hostOf(fromUrl), similarity, url, at: new Date().toISOString() });
  await browser.sidePanel.setOptions({ tabId: tab.id!, path: `sidepanel.html?tabId=${tab.id}`, enabled: true });
  await browser.tabs.update(tab.id!, { active: true });
  await toFront(tab);
}
