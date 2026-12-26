// The companion's part of the log of times (shared/perf.ts): each request with the slow steps in it, the steps of the work
// done by itself, and its freezes: it is one thread, and reading the Windows disk holds up every other request.
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import type { MiddlewareHandler } from 'hono';
import { routePath } from 'hono/route';
import { MS_HEADER, TRAIL, type Timing, rounded, trailLine } from '../../shared/perf.ts';

interface Running { parts: Record<string, number>; done: boolean }
const current = new AsyncLocalStorage<Running>();

/** Asked every second or by the logs themselves: written only when slow. */
const QUIET = ['/health', '/perf', '/problems', '/mail/progress', '/hirify/item', '/app/*'];
const SLOW_MS = 200;
const MAX_BYTES = 10_000_000;

/** Set by the server's start: tests and scripts write nothing. */
let rootOf: (() => string) | undefined;
let buffer: Timing[] = [];
let timer: NodeJS.Timeout | undefined;

/** Into <root>/logs/perf.jsonl, one entry a line; a full file becomes perf.old.jsonl. */
export async function savePerf(rootDir: string, list: Timing[]): Promise<void> {
  if (!list.length) return;
  const file = path.join(rootDir, 'logs', 'perf.jsonl');
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const size = await fs.promises.stat(file).then((s) => s.size, () => 0);
  if (size > MAX_BYTES) await fs.promises.rename(file, path.join(rootDir, 'logs', 'perf.old.jsonl'));
  await fs.promises.appendFile(file, list.map((t) => `${JSON.stringify(t)}\n`).join(''));
}

/** For the log of a crash: the last work, the latest last. */
const recent: Timing[] = [];
export const recentWork = (): string[] => recent.map((t) => trailLine(t));

/** At the exit, when nothing asynchronous runs any more. */
export function flushPerf(): void {
  if (!rootOf || !buffer.length) return;
  try {
    fs.appendFileSync(path.join(rootOf(), 'logs', 'perf.jsonl'), buffer.map((t) => `${JSON.stringify(t)}\n`).join(''));
    buffer = [];
  } catch {}
}

function add(t: Omit<Timing, 'at' | 'where'>): void {
  if (!rootOf) return;
  const entry: Timing = { at: new Date(Date.now() - t.ms).toISOString(), where: 'companion', ...t, ms: Math.round(t.ms) };
  buffer.push(entry);
  if (recent.push(entry) > TRAIL) recent.shift();
  timer ??= setTimeout(() => {
    timer = undefined;
    const list = buffer;
    buffer = [];
    // A log is not worth an error: lost when the disk does not take it.
    void (async () => savePerf(rootOf!(), list))().catch((e) => console.warn(`times not saved: ${(e as NodeJS.ErrnoException).code ?? (e as Error).name}`));
  }, 5000).unref();
}

/** A step's time: a part of the request it was made for, or an entry of its own (work of the companion's own, or left after the answer). */
export function addStep(what: string, ms: number, failed = false): void {
  const request = current.getStore();
  if (request && !request.done) request.parts[what] = (request.parts[what] ?? 0) + ms;
  else add({ kind: 'step', what, ms, ...(failed && { failed }) });
}

/** `what`: fixed words, never a text of the user's. */
export async function timed<T>(what: string, job: () => Promise<T>): Promise<T> {
  const start = performance.now();
  let failed = true;
  try {
    const r = await job();
    failed = false;
    return r;
  } finally {
    addStep(what, performance.now() - start, failed);
  }
}

/** The routes at work since the last look of `watchFreezes`. */
let seen = new Set<string>();
const active = new Map<object, string>();

export const activeRoutes = (): string[] => [...active.values()];

export const perfMiddleware: MiddlewareHandler = async (c, next) => {
  const start = performance.now();
  const request: Running = { parts: {}, done: false };
  // By the address until the route is known; an analysis's id out of it.
  const address = c.req.path.replace(/^\/sessions\/[^/]+/, '/sessions/:id').replace(/^\/app\/.*/, '/app/*');
  active.set(request, address);
  seen.add(address);
  try {
    await current.run(request, next);
  } finally {
    request.done = true;
    active.delete(request);
    const ms = performance.now() - start;
    c.header(MS_HEADER, String(Math.round(ms)));
    const route = routePath(c, -1);
    if (c.req.method !== 'OPTIONS' && (ms >= SLOW_MS || !QUIET.includes(route)))
      add({ kind: 'route', what: route, ms, ...(Object.keys(request.parts).length && { parts: rounded(request.parts) }), ...(c.res.status >= 400 && { failed: true as const }) });
  }
};

/** Looks every 200 ms: a look that comes late says that nothing else could run meanwhile. */
function watchFreezes(): void {
  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    const late = now - last - SLOW_MS;
    last = now;
    if (late >= SLOW_MS) add({ kind: 'freeze', what: 'companion', ms: late, during: [...seen] });
    seen = new Set(active.values());
  }, SLOW_MS).unref();
}

export function startPerf(root: () => string): void {
  rootOf = root;
  watchFreezes();
}
