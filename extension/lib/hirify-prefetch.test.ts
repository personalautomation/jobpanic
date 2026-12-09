import { beforeEach, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ analyzePage: vi.fn(), hirifyQueue: vi.fn(), readHirifyVacancy: vi.fn() }));
vi.mock('./analyze-page.ts', () => ({ analyzePage: m.analyzePage }));
vi.mock('./companion.ts', () => ({ CompanionOffline: class extends Error {}, hirifyQueue: m.hirifyQueue, mailOffers: async () => ({ offers: [] }) }));
vi.mock('./engine-client.ts', () => ({ dashboard: async () => ({ applications: [], analyses: [], notes: {} }) }));
vi.mock('./duplicates.ts', () => ({ userMarks: async () => ({ outcomes: {}, rounds: {} }) }));
vi.mock('./hirify.ts', () => ({ HirifyGone: class extends Error {}, readHirifyVacancy: m.readHirifyVacancy }));
vi.mock('./problems.ts', () => ({ logProblem: vi.fn() }));
vi.mock('./settings.ts', () => ({ loadSettings: async () => ({ hirifyKey: 'k' }) }));

const { asNew, hideUnseen, loadPrefetch, prefetchHirify } = await import('./hirify-prefetch.ts');

let stored: Record<string, unknown>;
beforeEach(() => {
  stored = {};
  vi.stubGlobal('browser', { storage: { local: { get: async (k: string) => ({ [k]: structuredClone(stored[k]) }), set: async (v: object) => void Object.assign(stored, structuredClone(v)) } } });
  vi.clearAllMocks();
  const items = [{ messageId: 10, slug: '1-pm', at: '2026-12-09T08:00:00Z', title: 'PM' }, { messageId: 11, slug: '2-dir', at: '2026-12-09T09:00:00Z', title: 'Dir' }];
  m.hirifyQueue.mockResolvedValue({ items, unread: 2, skipped: [] });
  m.readHirifyVacancy.mockImplementation(async (_k: string, slug: string) => ({ page: { url: `https://hirify.me/jobs/${slug}` } }));
});

it('analyses one vacancy after another, keeps it by its Telegram message, and never again on the next run', async () => {
  let running = 0;
  m.analyzePage.mockImplementation(async (page: { url: string }) => {
    expect(++running).toBe(1); // never two at once
    await new Promise((r) => setTimeout(r, 5));
    running--;
    return { data: { sessionId: `s-${page.url}`, cached: false } };
  });
  await prefetchHirify();
  expect(m.analyzePage).toHaveBeenCalledTimes(2);
  const p = await loadPrefetch();
  expect(p['10:1-pm']).toMatchObject({ messageId: 10, slug: '1-pm', done: true, ids: ['s-https://hirify.me/jobs/1-pm'] });
  await prefetchHirify();
  expect(m.analyzePage).toHaveBeenCalledTimes(2);
  expect(m.readHirifyVacancy).toHaveBeenCalledTimes(2);
});

it('a failed analysis, or one the window has started, is not tried again here', async () => {
  stored.hirifyPrefetch = { '11:2-dir': { messageId: 11, slug: '2-dir', started: new Date().toISOString() } };
  m.analyzePage.mockRejectedValue(new Error('overloaded'));
  await prefetchHirify();
  expect(m.analyzePage).toHaveBeenCalledTimes(1);
  expect((await loadPrefetch())['10:1-pm']).toMatchObject({ failed: true });
  await prefetchHirify();
  expect(m.analyzePage).toHaveBeenCalledTimes(1);
});

const repeat = { sessionId: '2026-12-09_s', clientId: 'c1', cached: true, cachedAt: '2026-12-09T08:00:00Z', cachedBy: { sameUrl: true, similarity: 100 } } as never;

it('an analysis made ahead is shown as new, never as a repeat (no "Duplicate" suggested)', () => {
  const d = asNew(repeat, { done: true, ids: ['c1'] });
  expect(d.cached).toBe(false);
  expect(d.cachedBy).toBeUndefined();
});

it('a repeat of another analysis stays a repeat', () => {
  expect(asNew(repeat, { done: true }).cached).toBe(true);
  expect(asNew(repeat, { done: true, ids: ['other'] }).cached).toBe(true);
  expect(asNew(repeat, undefined).cached).toBe(true);
});

it('the dashboard leaves out only the analyses made ahead and not shown, by either id', () => {
  const d = { analyses: [{ id: 'a' }, { id: 'b', clientId: 'cb' }, { id: 'c' }] } as unknown as Parameters<typeof hideUnseen>[0];
  expect(hideUnseen(d, new Set(['a', 'cb'])).analyses.map((x: { id: string }) => x.id)).toEqual(['c']);
  expect(hideUnseen(d, new Set())).toBe(d);
});

it('a message with several vacancies: each is prepared on its own, none lost', async () => {
  m.hirifyQueue.mockResolvedValue({ items: ['1-a', '2-b', '3-c'].map((slug) => ({ messageId: 20, slug, at: '2026-12-09T08:00:00Z', title: slug })), unread: 1, skipped: [] });
  m.analyzePage.mockImplementation(async (page: { url: string }) => ({ data: { sessionId: `s-${page.url}`, cached: false } }));
  await prefetchHirify();
  expect(Object.keys(await loadPrefetch()).sort()).toEqual(['20:1-a', '20:2-b', '20:3-c']);
  expect(m.analyzePage).toHaveBeenCalledTimes(3);
});
