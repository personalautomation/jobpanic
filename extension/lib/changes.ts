// The pages open keep in step (the user's request, 2026-12-26): what changed in one is shown in the others at once, not when
// the user comes back to them or the companion answers. The browser's memory (lib/store.ts) says when the vacancies in it
// changed, the user's marks (lib/duplicates.ts) are in storage.local: both are seen by every page through `storage.onChanged`.
import { useEffect, useState } from 'react';
import { MARK_KEYS } from './marks-of.ts';

/** Set by lib/store.ts after each write that changes what `dashboard` gives. */
export const DATA_CHANGED = 'dataChanged';
const KEYS = [DATA_CHANGED, MARK_KEYS.outcomes, MARK_KEYS.rounds];
/** Changes that come together (a sync, a mark on several keys) are one. */
const TOGETHER_MS = 50;

/** Calls `on` after the vacancies or the user's marks change, wherever it was; in a hidden page once it is seen again. Returns the unsubscribe. */
export function onDataChanged(on: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waiting = false;
  const seen = () => {
    if (!waiting || document.visibilityState !== 'visible') return;
    waiting = false;
    on();
  };
  const listener = (changes: Record<string, unknown>, area: string) => {
    if (area !== 'local' || !KEYS.some((k) => k in changes)) return;
    waiting = true;
    timer ??= setTimeout(() => ((timer = undefined), seen()), TOGETHER_MS);
  };
  browser.storage.onChanged.addListener(listener);
  document.addEventListener('visibilitychange', seen);
  return () => {
    clearTimeout(timer);
    browser.storage.onChanged.removeListener(listener);
    document.removeEventListener('visibilitychange', seen);
  };
}

/** Counts those changes: a dependency that reads them again. */
export function useDataTick(): number {
  const [n, setN] = useState(0);
  useEffect(() => onDataChanged(() => setN((x) => x + 1)), []);
  return n;
}
