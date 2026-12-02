import { useState } from 'react';
import { logProblem } from './problems.ts';

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Something a click starts: one at a time, its error is shown by the caller and goes to the log (`failed`: fixed words). */
export function useAction(sessionId?: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (failed: string, job: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await job();
    } catch (e) {
      void logProblem(failed, e, { sessionId });
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}
