// A companion that is off may be only starting (Ubuntu with it): a page says nothing of it for WAIT_MS, and takes its
// data by itself when it answers (the user's request, 2026-12-14). Requests wait the same way (`request` in companion.ts).
import { useEffect, useRef, useState } from 'react';
import { WAIT_MS, companionUp } from './companion.ts';
import { type Settings, loadSettings } from './settings.ts';

/**
 * Asks `ask` when the companion answers, again every WAIT_MS until it returns true (just started, it may be too slow for
 * the data) or `go` is over.
 */
export async function whenBack(s: Settings, go: () => boolean, ask: () => Promise<boolean>): Promise<void> {
  while (await companionUp(s, Infinity, go)) {
    if (await ask()) return;
    await new Promise((r) => setTimeout(r, WAIT_MS));
  }
}

/** True once `on` has lasted WAIT_MS. */
export function useLate(on: boolean): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!on) return;
    const t = setTimeout(() => setLate(true), WAIT_MS);
    return () => (clearTimeout(t), setLate(false));
  }, [on]);
  return on && late;
}

/** While the page is `off` (shown without the companion): calls `onUp` when the companion answers (`whenBack`). Returns whether to say that it is off. */
export function useCompanionBack(off: boolean, onUp: () => Promise<unknown>): boolean {
  const latest = useRef(onUp);
  latest.current = onUp;
  useEffect(() => {
    if (!off) return;
    let live = true;
    void loadSettings().then((s) => whenBack(s, () => live, async () => (await latest.current(), !live)));
    return () => void (live = false);
  }, [off]);
  return useLate(off);
}
