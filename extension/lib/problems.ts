// The log of problems in the extension. Every page writes to storage.local by itself: the background may be
// the very thing that is old or broken. The background sends the log to the companion, which keeps it in a file.
import { type Problem, addProblem, errorStack, errorText, problemLine } from '../../shared/problems.ts';
import { BUILD_ID } from './version.ts';

const KEY = 'problems';

/** `n` counts the changes of the list: the last one that changed has the highest. Not the time: a clock can go back. */
type Kept = Problem & { n: number };

/** What an error can carry for the log; `logged`: the background wrote it down already. */
interface Details {
  status?: number;
  sessionId?: string;
  backgroundBuild?: string;
  expected?: boolean;
  logged?: boolean;
}

/** Adds the details to the error, see Details. */
export const withDetails = <E extends Error>(e: E, details: Details): E => Object.assign(e, details);

function place(): Problem['where'] {
  if (typeof document === 'undefined') return 'background';
  const page = location.pathname.slice(1).replace('.html', '');
  return page === 'sidepanel' ? 'panel' : page === 'chat' || page === 'vacancy' || page === 'dashboard' ? page : 'options';
}

/**
 * Writes the problem to the console (with the version; an expected one stays out of Chrome's error list) and to
 * the log. Never throws. `what` is fixed words of the code, never anything of the page or the model.
 */
export async function logProblem(what: string, e: unknown, more: Pick<Problem, 'sessionId' | 'site'> = {}): Promise<void> {
  const d = (e && typeof e === 'object' ? e : {}) as Details;
  if (d.logged) return;
  const at = new Date().toISOString();
  const problem: Problem = {
    at, lastAt: at, count: 1, expected: !!d.expected, where: place(), build: BUILD_ID, what, error: errorText(e), ...more,
    ...(d.backgroundBuild && { backgroundBuild: d.backgroundBuild }),
    ...(typeof d.status === 'number' && { status: d.status }),
    ...(d.sessionId && { sessionId: d.sessionId }),
    ...(!d.expected && { stack: errorStack(e) }),
  };
  console[problem.expected ? 'info' : 'warn'](problemLine(problem) + (problem.stack ? `\n${problem.stack}` : ''));
  try {
    await locked(async () => {
      const list = await read();
      await browser.storage.local.set({ [KEY]: addProblem(list, { ...problem, n: (list.at(-1)?.n ?? 0) + 1 }) });
    });
  } catch {} // nowhere left to write it but the console
}

/** One page at a time: each reads the whole list and writes it back. */
const locked = <T>(job: () => Promise<T>): Promise<T> => navigator.locks.request('jobpanic-problems', job) as Promise<T>;
const read = async (): Promise<Kept[]> => ((await browser.storage.local.get(KEY))[KEY] as Kept[] | undefined) ?? [];

/** Waits for what is being written. */
export const listProblems = (): Promise<Kept[]> => locked(read);

/** Errors nobody caught: with the version, instead of Chrome's own line without it. */
export function watchErrors(): void {
  globalThis.addEventListener('error', (ev) => {
    ev.preventDefault();
    void logProblem('uncaught error', (ev as ErrorEvent).error ?? new Error('unknown error'));
  });
  globalThis.addEventListener('unhandledrejection', (ev) => {
    ev.preventDefault();
    void logProblem('unhandled rejection', (ev as PromiseRejectionEvent).reason);
  });
}

/** Calls back when there is something new to send. */
export const onProblems = (changed: () => void): void =>
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEY]) changed();
  });

/** Sends what changed since the last time, also while that was on its way (`send` says whether it arrived). */
export async function sendProblems(send: (list: Problem[]) => Promise<boolean>): Promise<void> {
  const sentKey = 'problemsSent';
  const sent = ((await browser.storage.local.get(sentKey))[sentKey] as number | undefined) ?? 0;
  const fresh = (await listProblems()).filter((p) => p.n > sent);
  if (fresh.length && (await send(fresh.map(({ n, ...p }) => p)))) await browser.storage.local.set({ [sentKey]: fresh.at(-1)!.n });
}
