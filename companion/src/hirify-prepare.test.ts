import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ items: [] as object[], analyze: vi.fn(), read: vi.fn(), rules: { 'profile.md': 'p1' } as Record<string, string>, root: '' }));
vi.mock('./telegram.ts', () => ({ telegramSetUp: () => true, hirifyQueue: async () => ({ items: m.items, unread: 0, skipped: [] }) }));
vi.mock('./mail-state.ts', () => ({ mailOffers: () => [] }));
vi.mock('./hirify-vacancy.ts', () => ({ HirifyGone: class extends Error {}, readHirifyVacancy: m.read }));
vi.mock('./routes/analysis.ts', () => ({ analyzeVacancy: m.analyze }));
vi.mock('./prompt.ts', () => ({ readRules: async () => m.rules }));
vi.mock('./saved-settings.ts', () => ({ savedSettings: () => ({ provider: 'api', model: 'm', effort: 'low', rootDir: m.root, uiLanguage: 'ru', hirifyKey: 'k' }) }));
vi.mock('./version.ts', () => ({ VERSION: { commit: 'abc1234' } }));

const { prepareHirify, readPrepared, requeue, writeDecisions } = await import('./hirify-prepare.ts');

const item = (messageId: number, slug: string) => ({ messageId, slug, at: '2026-12-09T08:00:00Z', title: slug });
let n = 0;
beforeEach(() => {
  m.root = fs.mkdtempSync(path.join(os.tmpdir(), 'hirify-prepare-'));
  m.rules = { 'profile.md': 'p1' };
  m.items = [item(10, '1-pm'), item(11, '2-dir'), item(11, '3-pmo')];
  vi.clearAllMocks();
  m.read.mockImplementation(async (_k: string, slug: string) => ({ page: { url: `https://hirify.me/jobs/${slug}`, description: 'x' } }));
  let running = 0;
  m.analyze.mockImplementation(async (page: { url: string }) => {
    expect(++running).toBe(1); // one at a time
    await new Promise((r) => setTimeout(r, 2));
    running--;
    return { status: 200, body: { sessionId: `s${++n}-${page.url.split('/').pop()}`, cached: false } };
  });
});

it('prepares every vacancy of the queue once, one at a time, a message with several too, with the date and the code', async () => {
  await prepareHirify();
  const p = readPrepared(m.root);
  expect(Object.keys(p).sort()).toEqual(['10:1-pm', '11:2-dir', '11:3-pmo']);
  expect(p['11:3-pmo']).toMatchObject({ messageId: 11, slug: '3-pmo', status: 'done', own: true, commit: 'abc1234' });
  expect(p['11:3-pmo']!.analysedAt).toBeTruthy();
  expect(p['11:3-pmo']!.prompt).toMatch(/^[0-9a-f]{16}$/);
  await prepareHirify();
  expect(m.analyze).toHaveBeenCalledTimes(3);
  expect(m.read).toHaveBeenCalledTimes(3);
});

it('analyses again, with force, only what it made with another prompt than now', async () => {
  await prepareHirify();
  m.rules = { 'profile.md': 'p2' };
  await prepareHirify();
  expect(m.analyze).toHaveBeenCalledTimes(6);
  expect(m.analyze.mock.calls.slice(3).every((c) => c[2]?.force === true)).toBe(true);
  expect(m.read).toHaveBeenCalledTimes(3); // what Hirify gave is kept
});

it('a repeat of an earlier analysis is not its own, and is not analysed again', async () => {
  m.analyze.mockResolvedValue({ status: 200, body: { sessionId: 'old', cached: true, cachedAt: '2026-11-01T10:00:00Z' } });
  await prepareHirify();
  m.rules = { 'profile.md': 'p2' };
  await prepareHirify();
  expect(m.analyze).toHaveBeenCalledTimes(3);
  expect(readPrepared(m.root)['10:1-pm']).toMatchObject({ own: false, analysedAt: '2026-11-01T10:00:00Z' });
});

it('a failure is not tried again, unless asked (↻); decided items are left alone', async () => {
  writeDecisions(m.root, { decided: { '11:2-dir': 'no' }, seen: [] });
  m.analyze.mockResolvedValueOnce({ status: 500, body: { error: 'overloaded', sessionId: 'e1' } });
  await prepareHirify();
  expect(readPrepared(m.root)['10:1-pm']).toMatchObject({ status: 'failed', error: 'overloaded' });
  expect(readPrepared(m.root)['11:2-dir']).toBeUndefined();
  await prepareHirify();
  expect(m.analyze).toHaveBeenCalledTimes(2);
  requeue(m.root, '10:1-pm');
  await prepareHirify('10:1-pm', true);
  expect(readPrepared(m.root)['10:1-pm']).toMatchObject({ status: 'done' });
  expect(m.analyze.mock.calls.at(-1)![2]).toEqual({ force: true });
});

it('the vacancy asked by the window goes first; one left the queue is forgotten', async () => {
  m.items = [item(10, '1-pm'), item(11, '2-dir')];
  await prepareHirify('11:2-dir');
  expect(m.analyze.mock.calls[0]![0].url).toMatch(/2-dir$/);
  m.items = [item(11, '2-dir')];
  await prepareHirify();
  expect(Object.keys(readPrepared(m.root))).toEqual(['11:2-dir']);
});
