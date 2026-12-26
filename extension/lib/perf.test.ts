import { beforeEach, expect, it, vi } from 'vitest';
import type { Timing } from '../../shared/perf.ts';

let stored: Record<string, any>;
let session: Record<string, any>;
const area = (o: () => Record<string, any>) => ({ get: async (k: string) => ({ [k]: o()[k] }), set: async (v: object) => void Object.assign(o(), structuredClone(v)) });

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  stored = {};
  session = {};
  vi.stubGlobal('browser', { storage: { local: area(() => stored), session: area(() => session) } });
  vi.stubGlobal('navigator', { locks: { request: (_: string, job: () => unknown) => job() } });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  return () => vi.useRealTimers();
});

it('keeps the times until they are sent, and those that came meanwhile', async () => {
  const { logTiming, sendTimings, timed } = await import('./perf.ts');
  await expect(timed('request', '/history', async () => { throw new Error('x'); })).rejects.toThrow('x');
  await vi.advanceTimersByTimeAsync(2000);
  await sendTimings(async () => false);
  expect(stored.perf).toMatchObject([{ kind: 'request', what: '/history', where: 'background', failed: true }]);
  const sent: Timing[] = [];
  await sendTimings(async (list) => {
    sent.push(...list);
    logTiming('op', 'sync', 5);
    await vi.advanceTimersByTimeAsync(2000);
    return true;
  });
  expect(sent).toHaveLength(1);
  expect(stored.perf.map((t: Timing) => t.what)).toEqual(['sync']);
});

it('a problem has what was done before it and what was running', async () => {
  const { logTiming, timed } = await import('./perf.ts');
  const { logProblem } = await import('./problems.ts');
  logTiming('op', 'sync', 5);
  await timed('op', 'analyze', () => logProblem('w', new Error('x')));
  expect(stored.problems[0].trail).toEqual([expect.stringMatching(/op sync 5 ms$/), expect.stringMatching(/op analyze \d+ ms, still running$/)]);
});

it('says at the next start what the background was stopped in', async () => {
  const before = await import('./unfinished.ts');
  void before.noted('analyze', () => new Promise(() => {}));
  await before.noted('web', async () => {});
  vi.resetModules();
  await (await import('./unfinished.ts')).logUnfinished();
  expect(stored.problems.map((p: { what: string }) => p.what)).toEqual(['the background was stopped during: analyze']);
  expect(session.unfinished).toEqual([]);
});
