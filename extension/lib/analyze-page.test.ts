import { beforeEach, expect, it, vi } from 'vitest';

const engine = vi.hoisted(() => ({
  recall: vi.fn(), analyzeDirect: vi.fn(), saveDirect: vi.fn(), checkRepeat: vi.fn(), syncMemory: vi.fn(),
}));
vi.mock('./engine-client.ts', () => engine);
vi.mock('./settings.ts', () => ({ loadSettings: async () => ({ provider: 'api', apiKey: 'k' }) }));
vi.mock('./problems.ts', () => ({ logProblem: vi.fn(), withDetails: (e: Error) => e }));
vi.mock('./companion.ts', () => ({ analyze: vi.fn(), insteadOfBrowser: vi.fn() }));

const { analyzePage } = await import('./analyze-page.ts');

const page = { url: 'https://hirify.me/jobs/1-pm', title: 'PM', text: 'x'.repeat(300) } as never;
const local = { clientId: 'c1', sessionId: 'c1', result: {}, cached: false };
const companionCopy = { clientId: 'c1', sessionId: '2026-12-08_s', result: {}, cached: false };
const asRepeat = { ...companionCopy, cached: true, cachedAt: '2026-12-08T09:10:00Z', cachedBy: { sameUrl: true, similarity: 100 } };

beforeEach(() => {
  vi.clearAllMocks();
  engine.recall.mockResolvedValue(null);
  engine.analyzeDirect.mockResolvedValue({ data: local });
  engine.checkRepeat.mockResolvedValue({ answer: asRepeat });
});

it('shows an analysis just made as new, never as a repeat of itself', async () => {
  engine.saveDirect.mockResolvedValue({ answer: companionCopy });
  const r = await analyzePage(page);
  expect(r).toEqual({ data: companionCopy, link: 'ok' });
  expect(engine.checkRepeat).not.toHaveBeenCalled();
});

it('sent by another flush meanwhile: the browser copy, never /repeat (it would call the analysis a repeat of itself)', async () => {
  engine.saveDirect.mockResolvedValue({ sent: true });
  const r = await analyzePage(page);
  expect(r.link).toBe('offline');
  expect(r.data.cached).toBe(false);
  expect(engine.checkRepeat).not.toHaveBeenCalled();
});
