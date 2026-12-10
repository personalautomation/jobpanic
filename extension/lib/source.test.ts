import { beforeEach, expect, it, vi } from 'vitest';
import type { PageCapture } from './extract.ts';
import { DEFAULT_SETTINGS } from './settings.ts';

const searchBoards = vi.fn();
const searchWebDirect = vi.fn();
vi.mock('./engine-client.ts', () => ({ searchBoards, searchWebDirect }));
const searchWebThere = vi.fn();
vi.mock('./companion.ts', async (original) => ({ ...(await original<typeof import('./companion.ts')>()), searchWebThere }));
const { CompanionOffline } = await import('./companion.ts');
const { findSource, openHirifyOriginal, openOriginalTab, openSourceTab, openedFrom, originalJob } = await import('./source.ts');

beforeEach(() => {
  searchBoards.mockReset().mockResolvedValue([]);
  searchWebDirect.mockReset();
  searchWebThere.mockReset();
  // No candidate may be opened here: every one is the page itself.
  vi.stubGlobal('browser', { tabs: { create: () => { throw new Error('a tab was opened'); } } });
});

const run = (url: string) =>
  findSource(
    { ...DEFAULT_SETTINGS, provider: 'api', apiKey: 'k' },
    { sessionId: 's', clientId: 'c', result: { vacancy: { title: 'PM', company: 'Keyrus Portugal', location: 'Lisbon' } } as any },
    { url, description: 'text' } as PageCapture,
    () => {},
  );
const web = (url: string, companyWebsite: string) => searchWebDirect.mockResolvedValue({ candidates: [{ url, title: 'PM', method: 'web' }], companyWebsite, costUsd: 0, raw: {} });

it('knows this page as the original when the web search names it on the company site (the Keyrus case)', async () => {
  web('https://jobs.keyrus.pt/jobs/3395050-spontaneous-application', 'https://keyrus.com/pt/');
  const url = 'https://jobs.keyrus.pt/jobs/3395050-spontaneous-application?utm_source=LinkedIn';
  expect(await run(url)).toMatchObject({ status: 'already_source', method: 'web', url, companyWebsite: 'https://keyrus.com/pt/' });
});

it('does not when the model names an aggregator page', async () => {
  web('https://remotejobs.example/pm-1', 'https://keyrus.com');
  expect((await run('https://remotejobs.example/pm-1')).status).toBe('not_found');
});

it('knows it from the company board, without a web search', async () => {
  searchBoards.mockResolvedValue([{ url: 'https://keyrus.com/careers?gh_jid=7', title: 'PM', method: 'ats:greenhouse' }]);
  expect(await run('https://keyrus.com/careers?gh_jid=7&utm_source=x')).toMatchObject({ status: 'already_source', method: 'ats:greenhouse' });
  expect(searchWebDirect).not.toHaveBeenCalled();
});

it('leaves the web search to the companion when the API refuses the browser', async () => {
  searchWebDirect.mockResolvedValue({ useCompanion: '403 CORS' });
  const url = 'https://jobs.keyrus.pt/jobs/1';
  searchWebThere.mockResolvedValue({ candidates: [{ url, title: 'PM', method: 'web' }], companyWebsite: 'https://keyrus.com' });
  expect(await run(url)).toMatchObject({ status: 'already_source', method: 'web' });
  expect(searchWebThere).toHaveBeenCalledWith(expect.anything(), 'c', expect.objectContaining({ url, company: 'Keyrus Portugal' }));
  // Off: no result to keep, and the user sees why the companion was needed.
  searchWebThere.mockRejectedValue(new CompanionOffline('offline'));
  await expect(run(url)).rejects.toThrow(/403 CORS.*offline/);
});

it('remembers what a tab was opened from whatever the panel\'s path, and only for that vacancy', async () => {
  const session: Record<string, unknown> = {};
  const setOptions = vi.fn();
  vi.stubGlobal('browser', {
    tabs: { create: async () => ({ id: 7 }), update: async () => {} },
    sidePanel: { setOptions },
    storage: { session: { get: async (k: string) => ({ [k]: session[k] }), set: async (v: object) => void Object.assign(session, v) } },
  });
  await openSourceTab('https://jobs.lever.co/acme/1', 'S1', 64, 'https://www.linkedin.com/jobs/view/5');
  // As after a click on the icon: an open panel must not be loaded again.
  expect(setOptions).toHaveBeenCalledWith({ tabId: 7, path: 'sidepanel.html?tabId=7', enabled: true });
  expect(await openedFrom(7, 'https://jobs.lever.co/acme/1?utm_source=x')).toMatchObject({ id: 'S1', via: 'linkedin.com', similarity: 64 });
  expect(await openedFrom(7, 'https://jobs.lever.co/acme/2')).toBeUndefined();
  expect(await openedFrom(8, 'https://jobs.lever.co/acme/1')).toBeUndefined();
});

it('opens the tab with its panel and its job, then leads it to the page Hirify names, linked only when its text is confirmed', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  const words = (w: string) => Array.from({ length: 60 }, (_, i) => `${w}${i}`).join(' ');
  const session: Record<string, unknown> = {};
  const opened: any[] = [];
  const moved: string[] = [];
  const panels: number[] = [];
  const captured: number[] = [];
  vi.stubGlobal('crypto', { randomUUID: () => 'u1' });
  let final = 'https://acme.com/jobs/1';
  // A page the tab commits while the first link is being read: a click of the user, or a redirect.
  let then: { url: string; transitionQualifiers: string[] } | undefined;
  const committed = new Set<(d: object) => void>();
  // The page the tab is moved to loads a while after the waiting page's own load, which does not count.
  let linkLoaded = false;
  const loads = new Set<(...a: unknown[]) => void>();
  vi.stubGlobal('browser', {
    tabs: {
      create: async (o: any) => (opened.push(o), { id: opened.length, windowId: 1 }),
      get: async () => ({ url: final }),
      update: async (_: number, o: { url: string }) => (moved.push(o.url), committed.forEach((on) => on({ tabId: 1, frameId: 0, url: final })), (linkLoaded = false), loads.forEach((on) => on(1, { status: 'complete' }, { url: 'ext:/waiting.html?job=x' })), setTimeout(() => ((linkLoaded = true), loads.forEach((on) => on(1, { status: 'complete' }, { url: final }))), 5000)),
      remove: async () => {},
      onUpdated: { addListener: (on: (...a: unknown[]) => void) => loads.add(on), removeListener: (on: (...a: unknown[]) => void) => loads.delete(on) },
    },
    // The first link commits at the page it redirects to.
    webNavigation: { onCommitted: { addListener: (on: (d: object) => void) => committed.add(on), removeListener: (on: (d: object) => void) => committed.delete(on) } },
    windows: { update: async () => {} },
    runtime: { getURL: (p: string) => `ext:${p}` },
    scripting: { executeScript: async ({ target }: { target: { tabId: number } }) => (captured.push(linkLoaded ? target.tabId : -1), then && committed.forEach((on) => on({ tabId: 1, frameId: 0, ...then })), [{ result: { description: words('employer'), title: 'PM' } }]) },
    sidePanel: { setOptions: async () => {}, open: async ({ tabId }: { tabId: number }) => void panels.push(tabId) },
    storage: { session: { get: async (k: string) => ({ [k]: session[k] }), set: async (v: object) => void Object.assign(session, v), remove: async (k: string) => void delete session[k] } },
  });
  const page = { url: 'https://hirify.me/jobs/7-pm', description: words('rewritten'), html: '<html>' } as PageCapture;
  await openOriginalTab({ slug: '7-pm', id: 'S1', title: 'PM', page });
  // The job is named in the address, and found there also while the page loads.
  expect(opened).toEqual([{ url: 'ext:/waiting.html?job=originalJob%3Au1', active: true }]);
  expect(panels).toEqual([1]);
  expect(await originalJob({ url: '', pendingUrl: opened[0].url })).toMatchObject({ key: 'originalJob:u1', job: { slug: '7-pm', id: 'S1', page: { url: page.url, html: undefined } } });
  expect(await originalJob({ url: 'https://other.com/job' })).toBeUndefined();
  const open = async (text: string | null, links = ['https://go.example/1']) => {
    const r = openHirifyOriginal(1, links, 'S1', 'PM', page, Promise.resolve(text));
    await vi.runAllTimersAsync();
    return r;
  };
  try {
    expect(await open(words('employer'))).toMatchObject({ status: 'found', method: 'hirify', url: final, similarity: 100 });
    expect(moved[0]).toBe('https://go.example/1');
    // Checked in the tab that shows it, once its page loaded: no second tab of the same page.
    expect(opened).toHaveLength(1);
    expect(captured).toEqual([1]);
    expect(session['openedFrom:1']).toMatchObject({ id: 'S1', via: 'hirify.me', url: final });
    // Moved on meanwhile by the user: what the tab shows now is not taken for the posting; still known as Hirify's link to
    // one vacancy, by where the link led (byLink).
    final = 'https://acme.com/jobs/123456';
    then = { url: 'https://acme.com/jobs/123456/apply', transitionQualifiers: [] };
    delete session['openedFrom:1'];
    expect(await open(words('employer'))).toBeNull();
    expect(session['openedFrom:1']).toMatchObject({ byLink: true, url: final });
    // Also when the server redirects that click.
    then = { ...then, transitionQualifiers: ['server_redirect'] };
    delete session['openedFrom:1'];
    expect(await open(words('employer'))).toBeNull();
    expect(session['openedFrom:1']).toMatchObject({ byLink: true, url: final });
    // A redirect of the page itself is not the user moving on.
    then = { ...then, transitionQualifiers: ['client_redirect'] };
    expect(await open(words('employer'))).toMatchObject({ status: 'found' });
    then = undefined;
    final = 'https://acme.com/jobs/1';
    // The same title is not enough, and a page of Hirify itself is not the original: open, not linked.
    for (const [text, url] of [[null, final], [words('employer'), 'https://hirify.me/jobs/8-pm']] as const) {
      final = url;
      expect(await open(text)).toBeNull();
    }
    // Not confirmed, but Hirify's own link to one vacancy: the tab knows the vacancy (byLink), by where the link led.
    delete session['openedFrom:1'];
    final = 'https://acme.com/jobs/123456';
    expect(await open(null)).toBeNull();
    expect(session['openedFrom:1']).toMatchObject({ id: 'S1', url: final, byLink: true });
    // A list of jobs is not linked.
    delete session['openedFrom:1'];
    final = 'https://acme.com/careers';
    expect(await open(null)).toBeNull();
    expect(session['openedFrom:1']).toBeUndefined();
    moved.length = 0;
    expect(await open(null, [])).toBeNull();
    expect(moved).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});
