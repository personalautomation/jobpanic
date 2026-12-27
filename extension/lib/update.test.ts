import { beforeEach, expect, it, vi } from 'vitest';

const area = (data: Record<string, unknown>) => ({
  get: async (k: string | null) => (k === null ? { ...data } : { [k]: data[k] }),
  set: async (v: object) => void Object.assign(data, v),
  remove: async (k: string) => void delete data[k],
});
const URL_ = 'chrome-extension://x/';
let local: Record<string, unknown>;
let session: Record<string, unknown>;
let tabs: { id: number; url: string; windowId: number; index: number; active: boolean; pinned: boolean }[];
let created: { url: string }[];
let contexts: unknown[];
let next: object | null | 'off';
let asked: string[];
const reload = vi.fn();

beforeEach(() => {
  vi.resetModules();
  reload.mockClear();
  [local, session, tabs, created, contexts, next, asked] = [{}, {}, [], [], [], null, []];
  vi.stubGlobal('browser', {
    storage: { get local() { return area(local); }, get session() { return area(session); } },
    runtime: { getURL: (p: string) => URL_ + p.replace(/^\//, ''), reload, getContexts: async () => contexts },
    tabs: {
      query: async () => tabs,
      get: async (id: number) => tabs.find((t) => t.id === id) ?? Promise.reject(new Error('no tab')),
      create: async (t: { url: string; windowId?: number }) => (t.windowId === 9 ? Promise.reject(new Error('no window')) : void created.push(t)),
      reload: async () => {},
    },
  });
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.startsWith(URL_)) return Response.json({ buildId: '1', background: 'old', pages: {} });
    asked.push(new URL(url).pathname);
    if (next === 'off') throw new TypeError('Failed to fetch');
    return Response.json(url.endsWith('/next') ? { next } : { applied: true });
  });
});

it('the pages open and the session storage come back after the reload, the work cut off aside', async () => {
  const { reloadExtension, restorePlace } = await import('./update.ts');
  const page = (id: number, url: string, windowId = 1) => ({ id, url, windowId, index: id, active: id === 1, pinned: false });
  tabs = [page(1, `${URL_}dashboard.html`), page(2, 'https://example.com/'), page(3, `${URL_}vacancy.html?id=a`, 9)];
  session = { hold5: { ids: ['a'] }, unfinished: [{ op: 'analyze', since: '' }] };
  await reloadExtension();
  expect(reload).toHaveBeenCalledOnce();
  [tabs, session] = [[], {}]; // Chrome's part
  await restorePlace();
  expect(session).toEqual({ hold5: { ids: ['a'] } });
  expect(created).toEqual([
    { url: `${URL_}dashboard.html`, windowId: 1, index: 1, active: true, pinned: false },
    { url: `${URL_}vacancy.html?id=a`, active: false }, // its window is gone
  ]);
  await restorePlace();
  expect(created).toHaveLength(2);
});

it('updates by itself only with a build waiting, no page open and nothing at work', async () => {
  const { updateQuietly } = await import('./update.ts');
  expect(await updateQuietly()).toBe(false); // nothing waits
  next = { buildId: '2', background: 'new', pages: {} };
  contexts = [{}];
  expect(await updateQuietly()).toBe(false);
  contexts = [];
  session = { unfinished: [{ op: 'analyze', since: '' }] };
  expect(await updateQuietly()).toBe(false);
  session = {};
  expect(asked).toEqual(['/extension/next']);
  expect(reload).not.toHaveBeenCalled();
  expect(await updateQuietly()).toBe(true);
  expect(asked.at(-1)).toBe('/extension/apply');
  expect(reload).toHaveBeenCalledOnce();
});

it('a build that changed only a script put into sites goes in at once, without a reload', async () => {
  const { latestBuild } = await import('./update.ts');
  next = { buildId: '2', background: 'old', pages: {} };
  expect(await latestBuild()).toMatchObject({ staged: false, build: { buildId: '2' } });
  expect(asked).toEqual(['/extension/next', '/extension/apply']);
  expect(reload).not.toHaveBeenCalled();
});

it('without the companion the build in the folder is the newest, and nothing is applied', async () => {
  const { applyStaged, latestBuild, updateQuietly } = await import('./update.ts');
  next = 'off';
  expect(await latestBuild()).toMatchObject({ staged: false, build: { buildId: '1' } });
  expect(await updateQuietly()).toBe(false);
  await expect(applyStaged()).rejects.toThrow();
  expect(reload).not.toHaveBeenCalled();
});
