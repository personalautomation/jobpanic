import { useEffect, useRef } from 'react';
import { logTiming } from './perf.ts';

/**
 * Logs how long the user saw something loading (shared/perf.ts, `wait`): from when `step` is given until it is not; the
 * steps between are its parts. `failed`: it ended in an error. `opened`: counted from the page's opening. Another `key` (the vacancy on the screen) is
 * another wait: the one before was left, not over, and is not logged.
 */
export function useWaited(what: string, step: string | false | undefined, { opened = false, key = '', failed = false } = {}): void {
  const wait = useRef<{ key: string; start: number; step: string; since: number; parts: Record<string, number> } | null>(null);
  const first = useRef(opened);
  useEffect(() => {
    const now = performance.now();
    const w = wait.current?.key === key ? wait.current : null;
    if (w) w.parts[w.step] = (w.parts[w.step] ?? 0) + now - w.since;
    if (!step) {
      if (w) logTiming('wait', what, now - w.start, { parts: w.parts, failed });
      wait.current = null;
    } else {
      const start = first.current ? 0 : now;
      wait.current = w ? { ...w, step, since: now } : { key, start, step, since: start, parts: {} };
    }
    first.current = false;
  }, [what, step, key]);
}
