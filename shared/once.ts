const running = new Map<string, Promise<unknown>>();

/** A job asked for again (by the same `of`) while it is on its way is joined: one paid call, not two. */
export function once<T>(of: unknown[], job: () => Promise<T>): Promise<T> {
  const key = JSON.stringify(of);
  let p = running.get(key) as Promise<T> | undefined;
  if (!p) {
    p = job().finally(() => running.delete(key));
    running.set(key, p);
  }
  return p;
}

/** A queue of its own: its jobs run one after another, whatever became of the one before. `waited`: told how long each stood in it. */
export function oneByOne(waited: (ms: number) => unknown = () => {}) {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> => {
    const start = performance.now();
    const run = () => (waited(performance.now() - start), job());
    const p = last.then(run, run);
    last = p.catch(() => {});
    return p;
  };
}
