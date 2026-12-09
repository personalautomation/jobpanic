import { useAction } from './action.ts';

/** A mark the user toggles (sent, interview): busy while the companion writes it, its error beside it and in the log (`failed`: fixed words). */
export function MarkButton({ id, failed, on, label, title, toggle, className = '' }: { id: string; failed: string; on: boolean; label: string; title: string; toggle: () => Promise<void>; className?: string }) {
  const { busy, error, run } = useAction(id);
  return (
    <>
      <button className={[on ? 'applied-on' : '', className].filter(Boolean).join(' ')} disabled={busy} title={title} onClick={() => void run(failed, toggle)}>
        {label}
      </button>
      {error && <span className="muted small">{error}</span>}
    </>
  );
}
