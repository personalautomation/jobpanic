import { expect, it, vi } from 'vitest';

vi.mock('./analyze-page.ts', () => ({ analyzePage: vi.fn() }));
vi.mock('./companion.ts', () => ({ CompanionOffline: class extends Error {}, hirifyQueue: vi.fn(), mailOffers: vi.fn() }));
vi.mock('./engine-client.ts', () => ({ dashboard: vi.fn() }));
vi.mock('./duplicates.ts', () => ({ userMarks: vi.fn() }));
vi.mock('./hirify.ts', () => ({ HirifyGone: class extends Error {}, readHirifyVacancy: vi.fn() }));
vi.mock('./problems.ts', () => ({ logProblem: vi.fn() }));
vi.mock('./settings.ts', () => ({ loadSettings: vi.fn() }));

const { asNew, hideUnseen } = await import('./hirify-prefetch.ts');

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
