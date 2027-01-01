// The background's long work, kept in storage.session while it lasts: Chrome may stop the worker in the middle of it, and
// its next start then finds and logs what was cut off (docs: CLAUDE.md, "Problem log").
import { ON_PHONE } from './platform.ts';
import { logProblem } from './problems.ts';

export const UNFINISHED = 'unfinished';
const LONG = ['analyze', 'ahead', 'web', 'prepIn', 'answerIn', 'urlId', 'chat answer', 'forms'];
const running = new Set<{ op: string; since: string }>();

const save = async (): Promise<void> => {
  try {
    await browser.storage.session.set({ [UNFINISHED]: [...running] });
  } catch {} // the work itself must go on
};

export async function noted<T>(op: string, job: () => Promise<T>): Promise<T> {
  if (ON_PHONE || !LONG.includes(op)) return job();
  const mine = { op, since: new Date().toISOString() };
  running.add(mine);
  void save();
  try {
    return await job();
  } finally {
    running.delete(mine);
    void save();
  }
}

const read = async () => ((await browser.storage.session.get(UNFINISHED))[UNFINISHED] ?? []) as { op: string; since: string }[];
/** Whether the background is at long work, asked from any page: an update waits for it (lib/update.ts). */
export const isBusy = async (): Promise<boolean> => (await read()).length > 0;

/** At the worker's start, before any work of its own. */
export async function logUnfinished(): Promise<void> {
  const left = await read();
  if (!left.length) return;
  await save();
  for (const { op, since } of left) await logProblem(`the background was stopped during: ${op}`, new Error(`began ${since}`));
}
