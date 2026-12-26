import { expect, it } from 'vitest';
import { type Timing, isTiming, siteName, summarize, trailLine } from './perf.ts';

const t = (over: Partial<Timing> = {}): Timing => ({ at: '2026-12-26T10:00:00.000Z', ms: 100, where: 'panel', kind: 'request', what: '/history', ...over });

it('puts the same work together, the longest in all first', () => {
  const s = summarize([t({ ms: 10, parts: { companion: 4 } }), t({ ms: 30, parts: { companion: 8 }, failed: true }), t({ ms: 20 }), t({ what: '/rules', ms: 500 })]);
  expect(s.map((x) => x.what)).toEqual(['/rules', '/history']);
  expect(s[1]).toMatchObject({ count: 3, failed: 1, median: 20, p90: 30, max: 30, total: 60, parts: { companion: 4 } });
});

it('takes only entries of the log, and no company of a site', () => {
  expect(isTiming(t())).toBe(true);
  expect(isTiming(t({ kind: 'x' as never }))).toBe(false);
  expect(isTiming(t({ what: 'x'.repeat(300) }))).toBe(false);
  expect(siteName('https://acme.teamtailor.com/jobs.rss')).toBe('teamtailor.com');
});

it('says what was still running', () => {
  expect(trailLine(t(), true)).toBe('10:00:00.000 request /history 100 ms, still running');
});
