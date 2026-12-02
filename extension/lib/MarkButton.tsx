import { useState } from 'react';
import { logProblem } from './problems.ts';

/** A mark the user toggles (sent, interview): busy while the companion writes it, its error beside it and in the log (`failed`: fixed words). */
export function MarkButton({ id, failed, on, label, title, toggle, className = '' }: { id: string; failed: string; on: boolean; label: string; title: string; toggle: () => Promise<void>; className?: string }) {
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button
        className={[on ? 'applied-on' : '', className].filter(Boolean).join(' ')}
        disabled={busy}
        title={title}
        onClick={async () => {
          setErr('');
          setBusy(true);
          try {
            await toggle();
          } catch (e) {
            void logProblem(failed, e, { sessionId: id });
            setErr(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {label}
      </button>
      {err && <span className="muted small">{err}</span>}
    </>
  );
}
