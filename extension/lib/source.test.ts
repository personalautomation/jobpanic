import { beforeEach, expect, it, vi } from 'vitest';
import type { PageCapture } from './extract.ts';
import { DEFAULT_SETTINGS } from './settings.ts';

vi.hoisted(() => void ((globalThis as any).__BUILD_ID__ = 'test'));
const searchBoards = vi.fn();
const searchWebDirect = vi.fn();
vi.mock('./engine-client.ts', () => ({ searchBoards, searchWebDirect }));
const searchWebThere = vi.fn();
vi.mock('./companion.ts', async (original) => ({ ...(await original<typeof import('./companion.ts')>()), searchWebThere }));
const { CompanionOffline } = await import('./companion.ts');
const { findSource, openHirifyOriginal, openOriginalTab, openSourceTab, openedFrom } = await import('./source.ts');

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

it('opens the tab with its panel before the reveal, leads it to the page Hirify names, and links it only when its text is confirmed', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  const words = (w: string) => Array.from({ length: 60 }, (_, i) => `${w}${i}`).join(' ');
  const session: Record<string, unknown> = {};
  const opened: any[] = [];
  const moved: string[] = [];
  const closed: number[] = [];
  const panels: number[] = [];
  let final = 'https://acme.com/jobs/1';
  vi.stubGlobal('browser', {
    tabs: {
      create: async (o: any) => (opened.push(o), { id: opened.length, windowId: 1 }),
      get: async () => ({ url: final }),
      update: async (_: number, o: { url: string }) => void moved.push(o.url),
      remove: async (id: number) => void closed.push(id),
      onUpdated: { addListener: () => {}, removeListener: () => {} },
    },
    windows: { update: async () => {} },
    runtime: { getURL: (p: string) => `ext:${p}` },
    scripting: { executeScript: async () => [{ result: { description: words('employer'), title: 'PM' } }] },
    sidePanel: { setOptions: async () => {}, open: async ({ tabId }: { tabId: number }) => void panels.push(tabId) },
    storage: { session: { set: async (v: object) => void Object.assign(session, v), remove: async (k: string) => void delete session[k] } },
  });
  const page = { url: 'https://hirify.me/jobs/7-pm', description: words('rewritten') } as PageCapture;
  const open = async (text: string | null, links = ['https://go.example/1']) => {
    const r = openOriginalTab().then((tab) => openHirifyOriginal(tab, links, 'S1', 'PM', page, Promise.resolve(text)));
    await vi.runAllTimersAsync();
    return r;
  };
  try {
    expect(await open(words('employer'))).toMatchObject({ status: 'found', method: 'hirify', url: final, similarity: 100 });
    // The empty tab first, with its panel; led to the link; then the check's own tab in the background.
    expect(opened).toEqual([{ url: 'ext:/waiting.html', active: true }, { url: 'https://go.example/1', active: false }]);
    expect(moved[0]).toBe('https://go.example/1');
    expect(panels).toEqual([1]);
    expect(session).toEqual({ 'openedFrom:1': expect.objectContaining({ id: 'S1', via: 'hirify.me', url: final }) });
    // The same title is not enough, and a page of Hirify itself is not the original: open, not linked.
    for (const [text, url] of [[null, final], [words('employer'), 'https://hirify.me/jobs/8-pm']] as const) {
      final = url;
      expect(await open(text)).toBeNull();
    }
    // No link: the empty tab is closed.
    closed.length = 0;
    expect(await open(null, [])).toBeNull();
    expect(closed).toEqual([opened.length]);
    expect(opened.at(-1)).toEqual({ url: 'ext:/waiting.html', active: true });
    expect(Object.keys(session)).toEqual(['openedFrom:1']); // nothing waits
  } finally {
    vi.useRealTimers();
  }
});
