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

/** A queue of its own: its jobs run one after another, whatever became of the one before. */
export function oneByOne() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> => {
    const p = last.then(job, job);
    last = p.catch(() => {});
    return p;
  };
}
