import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Problem } from '../../shared/problems.ts';

vi.mock('./version.ts', () => ({ BUILD_ID: '2026-12-01T11:31:58.946Z' }));
const { listProblems, logProblem, sendProblems, withDetails } = await import('./problems.ts');
const { analyze, companionError, CompanionOffline, continueSession, request } = await import('./companion.ts');

let stored: Record<string, unknown>;
const warn = vi.fn();
const info = vi.fn();

beforeEach(() => {
  stored = {};
  const later = () => new Promise((r) => setTimeout(r, 1)); // as in Chrome: another page can run in between
  vi.stubGlobal('browser', {
    storage: { local: { get: async (k: string) => (await later(), { [k]: structuredClone(stored[k]) }), set: async (v: object) => (await later(), void Object.assign(stored, structuredClone(v))) } },
  });
  let last: Promise<unknown> = Promise.resolve();
  vi.stubGlobal('navigator', { locks: { request: (_: string, job: () => Promise<unknown>) => (last = last.then(job, job)) } });
  vi.spyOn(console, 'warn').mockImplementation(warn.mockReset());
  vi.spyOn(console, 'info').mockImplementation(info.mockReset());
});

it('loses nothing when several write at once, and says the version and the place', async () => {
  await Promise.all(['a', 'b', 'c', 'a'].map((x) => logProblem('memory not synced', new Error(x))));
  expect((await listProblems()).map((p) => [p.error, p.count])).toEqual([['Error: b', 1], ['Error: c', 1], ['Error: a', 2]]);
  expect(warn.mock.calls[0]![0]).toMatch(/^\[JobPanic \d\d\.\d\d \d\d:31 · background\] memory not synced: Error: a\n/);
  expect((await listProblems())[0]!.stack).toContain('at ');
});

it('keeps an expected one out of the error list but in the log, and does not repeat a logged one', async () => {
  await logProblem('not saved', new CompanionOffline('off'));
  await logProblem('shown in the panel', withDetails(new Error('x'), { logged: true }));
  expect(warn).not.toHaveBeenCalled();
  expect(info).toHaveBeenCalledOnce();
  expect((await listProblems()).map((p) => [p.what, p.expected, p.stack])).toEqual([['not saved', true, undefined]]);
});

it("takes the route, status and session of the companion's error, never its text", async () => {
  const e = companionError('/analyze', 500, { error: 'not JSON: SECRET ANSWER sk-ant-abc', sessionId: 'S1' });
  expect(e.message).toContain('SECRET ANSWER'); // the panel shows it
  await logProblem('analysis', e);
  expect((await listProblems())[0]).toMatchObject({ error: "the companion's error: /analyze", status: 500, sessionId: 'S1' });
  expect(JSON.stringify([stored, warn.mock.calls])).not.toMatch(/SECRET|sk-ant-abc/);
});

it('names the route by its pattern and the session apart, also when the answer does not', async () => {
  const about = (path: string, data: { sessionId?: string } | null = null) => {
    const { log, status, sessionId } = companionError(path, 400, data) as any;
    return [log, status, sessionId];
  };
  expect(about('/sessions/S%201/source')).toEqual(["the companion's error: /sessions/:id/source", 400, 'S 1']);
  expect(about('/sessions/client-1/cv/accept', { sessionId: 'S2' })).toEqual(["the companion's error: /sessions/:id/cv/accept", 400, 'S2']);
  expect(about('/history')).toEqual(["the companion's error: /history", 400, undefined]);
});

describe('an answer of the companion that cannot be read', () => {
  const settings = { companionUrl: 'http://companion' } as any;
  it('is as if it were off, but a problem in the log, once', async () => {
    vi.stubGlobal('fetch', async () => new Response('SECRET'));
    const e = await continueSession(settings, 'S1').catch((e) => e);
    expect(e).toBeInstanceOf(CompanionOffline);
    await logProblem('chat in Claude not opened', e);
    expect(await listProblems()).toMatchObject([{ error: '/sessions/:id/continue: unreadable (SyntaxError)', sessionId: 'S1', expected: false }]);
    expect(JSON.stringify([stored, warn.mock.calls])).not.toContain('SECRET');
  });
  it('is not logged for the log itself; a refused connection is not logged here', async () => {
    vi.stubGlobal('fetch', async () => new Response('SECRET'));
    await expect(request(settings, '/problems', {})).rejects.toBeInstanceOf(CompanionOffline);
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    await expect(analyze(settings, {} as any)).rejects.toBeInstanceOf(CompanionOffline);
    expect(await listProblems()).toEqual([]);
  });
});

it('sends what came after the clock went back, and what changed while it was being sent', async () => {
  const sent: string[][] = [];
  const send = (during = async () => {}) => sendProblems(async (list) => (sent.push(list.map((p) => `${p.error} ${p.count}`)), expect(list[0]).not.toHaveProperty('n'), await during(), true));
  await logProblem('w', new Error('one'));
  await send(() => logProblem('w', new Error('one')));
  await send();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2020-01-01') });
  await logProblem('w', new Error('two'));
  vi.useRealTimers();
  await send();
  await send();
  expect(sent).toEqual([['Error: one 1'], ['Error: one 2'], ['Error: two 1']]);
});

it('sends only what is new, again when it did not arrive, and an old problem that came back', async () => {
  const sent: Problem[][] = [];
  const send = (ok: boolean) => sendProblems(async (list) => (sent.push(list), ok));
  await logProblem('w', new Error('one'));
  await send(false);
  await send(true);
  await send(true);
  expect(sent.map((l) => l.length)).toEqual([1, 1]);
  await logProblem('w', new Error('one'));
  await send(true);
  expect(sent[2]!.map((p) => p.count)).toEqual([2]);
});

it('never throws, whatever is broken', async () => {
  vi.stubGlobal('browser', { storage: { local: { get: () => Promise.reject(new Error('full')) } } });
  await logProblem('w', undefined);
  await logProblem('w', null);
  expect(warn).toHaveBeenCalledTimes(2);
});

describe('a page waits for a companion that is starting', () => {
  const settings = { companionUrl: 'http://companion' } as any;
  beforeEach(() => {
    vi.stubGlobal('document', {});
    vi.useFakeTimers();
    return () => (vi.useRealTimers(), vi.unstubAllGlobals());
  });
  /** Answers from `upAt` on; the paths asked besides /health. */
  const companion = (upAt: number) => {
    const asked: string[] = [];
    const start = Date.now();
    vi.stubGlobal('fetch', async (url: string) => {
      if (!url.endsWith('/health')) asked.push(url);
      if (Date.now() - start < upAt) throw new TypeError('Failed to fetch');
      return Response.json({ ok: true });
    });
    return asked;
  };

  it('sends the request once, when it runs', async () => {
    const asked = companion(10_000);
    const answer = continueSession(settings, 'S1');
    await vi.advanceTimersByTimeAsync(9_000);
    expect(asked).toEqual([]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await answer).toEqual({ ok: true });
    expect(asked).toHaveLength(1);
  });

  it('says it is off only after 30 s; at once when asked not to wait', async () => {
    const asked = companion(Infinity);
    let error: unknown;
    void continueSession(settings, 'S1').catch((e) => (error = e));
    await vi.advanceTimersByTimeAsync(28_000);
    expect(error).toBeUndefined();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(error).toBeInstanceOf(CompanionOffline);
    expect(asked).toEqual([]);
    await expect(request(settings, '/settings', {}, undefined, undefined, false)).rejects.toBeInstanceOf(CompanionOffline);
  });
});
