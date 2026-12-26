import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hono } from 'hono';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Timing } from '../../shared/perf.ts';
import { killedBefore } from './crash.ts';
import { flushPerf, perfMiddleware, startPerf, timed } from './perf.ts';

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'jobpanic-perf-'));
  fs.mkdirSync(path.join(root, 'logs'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it('logs a request by its route with its steps, and work after the answer apart', async () => {
  startPerf(() => root);
  const app = new Hono();
  app.use('*', perfMiddleware);
  let after: Promise<void> | undefined;
  app.post('/sessions/:id/cv', async (c) => {
    await timed('PowerShell x', async () => {});
    after = new Promise((r) => setTimeout(r, 20)).then(() => timed('late', async () => {}));
    return c.json({});
  });
  app.get('/health', (c) => c.json({}));
  const r = await app.request('/sessions/2026_Acme/cv', { method: 'POST' });
  expect(r.headers.get('x-jobpanic-ms')).toMatch(/^\d+$/);
  await app.request('/health');
  await after;
  flushPerf();
  const text = fs.readFileSync(path.join(root, 'logs', 'perf.jsonl'), 'utf8');
  const list = text.trim().split('\n').map((l) => JSON.parse(l) as Timing);
  expect(list.map((t) => [t.kind, t.what, Object.keys(t.parts ?? {})])).toEqual([['route', '/sessions/:id/cv', ['PowerShell x']], ['step', 'late', []]]);
  expect(text).not.toContain('Acme');
});

it('says what a killed companion was doing, not one stopped with Ubuntu', () => {
  const file = path.join(root, 'running.json');
  expect(killedBefore(file, 'b1')).toBeUndefined();
  fs.writeFileSync(file, JSON.stringify({ boot: 'b1', startedAt: 's', aliveAt: 'a', rssMb: 900, routes: ['/history'], trail: ['x'] }));
  expect(killedBefore(file, 'b2')).toBeUndefined();
  expect(killedBefore(file, 'b1')).toMatchObject({ at: 'a', trail: ['x'], error: expect.stringContaining('900 MB, at work: /history') });
});
