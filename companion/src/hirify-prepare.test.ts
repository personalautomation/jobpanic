import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';
import { promptPrintOf } from './prompt-print.ts';
import { type Application, writeApplication } from './applications.ts';
import { syncUserMarks } from './user-marks.ts';
import type { UserMark, UserMarks } from '../../shared/marks.ts';

const m = vi.hoisted(() => ({
  items: [] as object[], analyze: vi.fn(), read: vi.fn(), rules: { 'questions.md': 'p1', 'ats-text.md': 'a' } as Record<string, string>, root: '',
  sessions: [] as { id: string; ahead?: boolean; prompt?: string; url: string }[],
}));
vi.mock('./telegram.ts', () => ({ telegramSetUp: () => true, hirifyQueue: async () => ({ items: m.items, unread: 0, skipped: [] }) }));
vi.mock('./mail-state.ts', () => ({ mailOffers: () => [] }));
vi.mock('./hirify-vacancy.ts', () => ({ HirifyGone: class extends Error {}, readHirifyVacancy: m.read }));
vi.mock('./routes/analysis.ts', () => ({ analyzeVacancy: m.analyze }));
vi.mock('./prompt.ts', () => ({ readRules: async () => m.rules }));
vi.mock('./vacancy-match.ts', () => ({ savedSessions: () => m.sessions, findSession: () => null }));
vi.mock('./saved-settings.ts', () => ({ savedSettings: () => ({ provider: 'api', model: 'm', effort: 'low', rootDir: m.root, uiLanguage: 'ru', hirifyKey: 'k' }) }));

const { aheadStatus, prepareHirify, readDecisions, readPrepared, writeDecisions } = await import('./hirify-prepare.ts');

const item = (messageId: number, slug: string) => ({ messageId, slug, at: `2026-12-09T08:${String(messageId).padStart(2, '0')}:00Z`, title: slug });
const analysed = () => m.analyze.mock.calls.map((c) => (c[0] as { url: string }).url.split('/').pop());
let n = 0;
beforeEach(() => {
  m.root = fs.mkdtempSync(path.join(os.tmpdir(), 'hirify-prepare-'));
  m.rules = { 'questions.md': 'p1', 'ats-text.md': 'a' };
  m.sessions = [];
  // 15 vacancies; 11 and 12 in one message.
  m.items = Array.from({ length: 15 }, (_, k) => item(k < 12 ? k + 1 : k, `${k + 1}-job`));
  vi.clearAllMocks();
  m.read.mockImplementation(async (_k: string, slug: string) => ({ page: { url: `https://hirify.me/jobs/${slug}`, description: 'x' } }));
  let running = 0;
  m.analyze.mockImplementation(async (page: { url: string }, _s: unknown, o: { ahead?: boolean }) => {
    expect(++running).toBe(1); // one at a time
    await new Promise((r) => setTimeout(r, 1));
    running--;
    const id = `s${++n}`;
    m.sessions.push({ id, ahead: o.ahead, prompt: promptPrintOf(m.rules as never, 'ru'), url: page.url });
    return { status: 200, body: { sessionId: id, cached: false } };
  });
});

it('prepares the vacancy shown and the next 10 only, once, one at a time', async () => {
  await prepareHirify('1:1-job');
  expect(analysed()).toEqual(['1-job', '2-job', '3-job', '4-job', '5-job', '6-job', '7-job', '8-job', '9-job', '10-job', '11-job']);
  expect(m.analyze.mock.calls.every((c) => c[2].ahead === true)).toBe(true);
  expect(m.analyze.mock.calls.every((c) => c[0].source === 'hirify')).toBe(true); // whole, however short
  await prepareHirify('1:1-job');
  expect(m.analyze).toHaveBeenCalledTimes(11);
  expect(readDecisions().cursor).toBe('1:1-job');
});

const page = (slug: string) => `https://hirify.me/jobs/${slug}`;
const marks = (d: Partial<UserMarks>) => syncUserMarks(Object.entries(d).flatMap(([what, of]) => Object.entries(of).map(([key, value]) => ({ key, what, value, at: 'x' }) as UserMark)));

it('without a cursor: from the first one open, never the messages read before; a page of a folder is decided', async () => {
  m.items = m.items.map((i, k) => (k < 3 ? { ...i, read: true } : i));
  fs.mkdirSync(path.join(m.root, 'Acme (PM) 2026-12-09 1000'));
  writeApplication(path.join(m.root, 'Acme (PM) 2026-12-09 1000'), { urls: [page('5-job')], sessionIds: [] } as unknown as Application);
  await prepareHirify();
  expect(analysed()).toEqual(['4-job', '6-job', '7-job', '8-job', '9-job', '10-job', '11-job', '12-job', '13-job', '14-job']);
});

it('fills the part ahead in batches: nothing while more than 5 are ready, then up to 10 again', async () => {
  m.items = Array.from({ length: 30 }, (_, k) => item(k + 1, `${k + 1}-job`));
  await prepareHirify('1:1-job'); // 2-11 ready
  await prepareHirify('5:5-job'); // 6 ready ahead
  expect(m.analyze).toHaveBeenCalledTimes(11);
  expect(aheadStatus()).toMatchObject({ settings: true, ready: 6, next: 10, open: 30, failed: 0 });
  await prepareHirify('6:6-job'); // 5 ready ahead
  expect(analysed().slice(11)).toEqual(['12-job', '13-job', '14-job', '15-job', '16-job']);
  expect(aheadStatus()).toMatchObject({ ready: 10, next: 10 });
  expect(aheadStatus().now).toBeUndefined();
});

it('going on in the window moves the part prepared; decided ones are passed', async () => {
  await prepareHirify('1:1-job');
  // Not mine and "Later" are the vacancies' own marks (user-marks.ts); only "read" is the window's.
  writeDecisions({ ...readDecisions(), seen: ['2:2-job'] });
  marks({ outcomes: { [page('1-job')]: { kind: 'notMine', at: 'x' } }, later: { [page('3-job')]: { at: 'x', title: '', url: page('3-job') } } });
  await prepareHirify('6:6-job');
  expect(analysed().slice(11)).toEqual(['12-job', '13-job', '14-job', '15-job']);
});

it('a new prompt: what was made ahead and not decided is analysed again (never as a repeat), what was decided is not', async () => {
  await prepareHirify('1:1-job');
  marks({ outcomes: { [page('1-job')]: { kind: 'notMine', at: 'x' } } });
  m.rules = { 'questions.md': 'p2', 'ats-text.md': 'a' };
  await prepareHirify();
  const again = m.analyze.mock.calls.slice(11);
  expect(again.map((c) => (c[0] as { url: string }).url.split('/').pop())).toEqual(['2-job', '3-job', '4-job', '5-job', '6-job', '7-job', '8-job', '9-job', '10-job', '11-job']);
  expect(again.every((c) => c[2].force === true)).toBe(true);
  expect(m.read).toHaveBeenCalledTimes(11); // what Hirify gave is kept
});

it('a failure is not tried again by itself at once; the window showing it tries again, ↻ with force', async () => {
  m.items = [item(1, '1-job')];
  m.analyze.mockResolvedValue({ status: 500, body: { error: 'overloaded', sessionId: 'e1' } });
  await prepareHirify('1:1-job');
  expect(readPrepared()['1:1-job']).toMatchObject({ messageId: 1, slug: '1-job', status: 'failed', error: 'overloaded' });
  expect(aheadStatus()).toMatchObject({ failed: 1, ready: 0 });
  await prepareHirify(); // the timer
  expect(m.analyze).toHaveBeenCalledTimes(1);
  await prepareHirify('1:1-job'); // on the screen again
  expect(m.analyze).toHaveBeenCalledTimes(2);
  expect(m.analyze.mock.calls.at(-1)![2]).toMatchObject({ force: false });
  m.analyze.mockImplementation(async () => ({ status: 200, body: { sessionId: 'ok1', cached: false } }));
  await prepareHirify('1:1-job', true);
  expect(readPrepared()['1:1-job']).toMatchObject({ status: 'done' });
  expect(m.analyze.mock.calls.at(-1)![2]).toMatchObject({ force: true });
});

it('a repeat of an earlier analysis is kept as it is, also after a new prompt', async () => {
  m.items = [item(1, '1-job')];
  m.analyze.mockResolvedValue({ status: 200, body: { sessionId: 'old', cached: true } });
  m.sessions = [{ id: 'old', url: 'x', prompt: 'other' }];
  await prepareHirify('1:1-job');
  m.rules = { 'questions.md': 'p2', 'ats-text.md': 'a' };
  await prepareHirify();
  expect(m.analyze).toHaveBeenCalledTimes(1);
});

it('a failed one of the next is tried again by itself: not at once, and not for ever', async () => {
  const at = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(at);
  const tried = () => m.read.mock.calls.filter((c) => c[1] === '3-job').length;
  const ok = m.read.getMockImplementation()!;
  m.read.mockImplementation(async (k: string, slug: string) => {
    if (slug === '3-job') throw new Error('slow');
    return ok(k, slug);
  });
  await prepareHirify('1:1-job');
  await prepareHirify();
  expect(tried()).toBe(1);
  for (let i = 1; i <= 6; i++) {
    clock.mockReturnValue(at + i * 15 * 60_000);
    await prepareHirify();
  }
  expect(tried()).toBe(4);
  await prepareHirify('3:3-job'); // shown: always
  expect(tried()).toBe(5);
  clock.mockRestore();
});

it('an analysis made again that failed is made again by the timer, never answered by the old one, and not for ever', async () => {
  const at = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(at);
  m.items = [item(1, '1-job')];
  await prepareHirify('1:1-job');
  const old = m.sessions[0]!.id;
  m.analyze.mockClear();
  // As analyzeVacancy: without `force` the old analysis is the answer.
  m.analyze.mockImplementation(async (_p: unknown, _s: unknown, o: { force?: boolean }) =>
    o.force ? { status: 500, body: { error: 'overloaded' } } : { status: 200, body: { sessionId: old, cached: true } });
  m.rules = { 'questions.md': 'p2', 'ats-text.md': 'a' };
  for (let i = 0; i <= 8; i++) {
    clock.mockReturnValue(at + i * 15 * 60_000);
    await prepareHirify();
  }
  expect(m.analyze.mock.calls.map((c) => c[2].force)).toEqual([true, true, true, true]);
  await prepareHirify('1:1-job'); // shown: the old one is not the answer either
  expect(m.analyze).toHaveBeenCalledTimes(5);
  expect(m.analyze.mock.calls.at(-1)![2].force).toBe(true);
  clock.mockRestore();
});

it('a text too short is not tried again by itself', async () => {
  const at = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(at);
  m.items = [item(1, '1-job')];
  m.analyze.mockResolvedValue({ status: 400, body: { error: 'short', sessionId: 'e1' } });
  await prepareHirify('1:1-job');
  clock.mockReturnValue(at + 15 * 60_000);
  await prepareHirify();
  expect(m.analyze).toHaveBeenCalledTimes(1);
  clock.mockRestore();
});
