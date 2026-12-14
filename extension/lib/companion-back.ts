// A companion that is off may be only starting (Ubuntu with it): a page says nothing of it for WAIT_MS, and takes its
// data by itself when it answers (the user's request, 2026-12-14). Requests wait the same way (`request` in companion.ts).
import { useEffect, useRef, useState } from 'react';
import { WAIT_MS, companionUp } from './companion.ts';
import { loadSettings } from './settings.ts';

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

/** While the page is `off` (shown without the companion): calls `onUp` once, when the companion answers. Returns whether to say that it is off. */
export function useCompanionBack(off: boolean, onUp: () => void): boolean {
  const latest = useRef(onUp);
  latest.current = onUp;
  useEffect(() => {
    if (!off) return;
    let live = true;
    void loadSettings()
      .then((s) => companionUp(s, Infinity, () => live))
      .then((up) => void (up && live && latest.current()));
    return () => void (live = false);
  }, [off]);
  return useLate(off);
}
