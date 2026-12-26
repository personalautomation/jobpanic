// The extension's part of the log of times (shared/perf.ts). Every page and the background keep theirs for 2 s, then add
// them to storage.local; the background sends them to the companion with the queue (sendTimings in engine.ts).
import { QUIET, SLOW_MS, TRAIL, type Timing, rounded, trailLine } from '../../shared/perf.ts';
import type { Problem } from '../../shared/problems.ts';
import { ON_PHONE } from './platform.ts';

const KEY = 'perf';
/** While the companion is off: the newest. */
const KEEP = 1000;
let buffer: Timing[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

/** For the problem log: the last work of this page, and what is on its way. */
const recent: Timing[] = [];
const running = new Set<Pick<Timing, 'at' | 'kind' | 'what'>>();
export const trail = (): string[] => [
  ...recent.map((t) => trailLine(t)),
  ...[...running].slice(-TRAIL).map((r) => trailLine({ ...r, ms: Date.now() - Date.parse(r.at) }, true)),
];

export function place(): Problem['where'] {
  if (typeof document === 'undefined') return 'background';
  const page = globalThis.location?.pathname.split('/').at(-1)!.replace('.html', '');
  return page === 'sidepanel' ? 'panel' : (['chat', 'vacancy', 'dashboard', 'hirify', 'waiting'] as const).find((p) => p === page) ?? 'options';
}

const locked = <T>(job: () => Promise<T>): Promise<T> => navigator.locks.request('jobpanic-perf', job) as Promise<T>;
const read = async (): Promise<Timing[]> => ((await browser.storage.local.get(KEY))[KEY] as Timing[] | undefined) ?? [];

/** Never throws: a time not kept is not worth an error. */
async function keep(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  const list = buffer;
  buffer = [];
  if (!list.length) return;
  try {
    await locked(async () => browser.storage.local.set({ [KEY]: [...(await read()), ...list].slice(-KEEP) }));
  } catch {}
}

/** `what`: fixed words, a route or a site, never a text of the page. */
export function logTiming(kind: Timing['kind'], what: string, ms: number, more: { parts?: Record<string, number>; failed?: boolean } = {}): void {
  const t: Timing = {
    at: new Date(Date.now() - ms).toISOString(), ms: Math.round(ms), where: (ON_PHONE ? 'phone ' : '') + place(), kind, what,
    ...(more.parts && Object.keys(more.parts).length && { parts: rounded(more.parts) }),
    ...(more.failed && { failed: true }),
  };
  buffer.push(t);
  if (recent.push(t) > TRAIL) recent.shift();
  timer ??= setTimeout(() => void keep(), 2000);
}

/** Logs how long the job took (`parts`: filled in by it); one shorter than `from` ms is left out, unless it failed. */
export async function timed<T>(kind: Timing['kind'], what: string, job: (parts: Record<string, number>) => Promise<T>, from = QUIET.includes(what) ? SLOW_MS : 0): Promise<T> {
  const start = performance.now();
  const parts: Record<string, number> = {};
  const mine = { at: new Date().toISOString(), kind, what };
  running.add(mine);
  let failed = true;
  try {
    const r = await job(parts);
    failed = false;
    return r;
  } finally {
    running.delete(mine);
    const ms = performance.now() - start;
    if (failed || ms >= from) logTiming(kind, what, ms, { parts, failed });
  }
}

/** Sends what is kept (`send` says whether it arrived), then lets it go; what came meanwhile stays. */
export async function sendTimings(send: (list: Timing[]) => Promise<boolean>): Promise<void> {
  const list = await locked(read);
  if (!list.length || !(await send(list))) return;
  const last = JSON.stringify(list.at(-1));
  await locked(async () => {
    const now = await read();
    // By the last one sent: the oldest may have been dropped meanwhile.
    await browser.storage.local.set({ [KEY]: now.slice(now.findLastIndex((t) => JSON.stringify(t) === last) + 1) });
  });
}

/** A page just drawn for the first time: the time since its opening, and its freezes. */
export function watchPage(): void {
  logTiming('open', 'page', performance.now());
  addEventListener('pagehide', () => void keep());
  if (typeof PerformanceObserver === 'undefined' || !PerformanceObserver.supportedEntryTypes.includes('longtask')) return;
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) if (e.duration >= SLOW_MS) logTiming('freeze', 'page', e.duration);
  }).observe({ type: 'longtask', buffered: true });
}
