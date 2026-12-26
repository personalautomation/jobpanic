// The background's long work, kept in storage.session while it lasts: Chrome may stop the worker in the middle of it, and
// its next start then finds and logs what was cut off (docs: CLAUDE.md, "Problem log").
import { ON_PHONE } from './platform.ts';
import { logProblem } from './problems.ts';

const KEY = 'unfinished';
const LONG = ['analyze', 'web', 'prepIn', 'answerIn', 'urlId', 'chat answer', 'forms'];
const running = new Map<number, { op: string; since: string }>();
let next = 0;

const save = async (): Promise<void> => {
  try {
    await browser.storage.session.set({ [KEY]: [...running.values()] });
  } catch {} // the work itself must go on
};

export async function noted<T>(op: string, job: () => Promise<T>): Promise<T> {
  if (ON_PHONE || !LONG.includes(op)) return job();
  const id = next++;
  running.set(id, { op, since: new Date().toISOString() });
  void save();
  try {
    return await job();
  } finally {
    running.delete(id);
    void save();
  }
}

/** At the worker's start, before any work of its own. */
export async function logUnfinished(): Promise<void> {
  const left = ((await browser.storage.session.get(KEY))[KEY] ?? []) as { op: string; since: string }[];
  if (!left.length) return;
  await browser.storage.session.set({ [KEY]: [...running.values()] });
  for (const { op, since } of left) await logProblem(`the background was stopped during: ${op}`, new Error(`began ${since}`));
}
