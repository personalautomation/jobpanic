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
