import { useEffect, useState } from 'react';

/** A bar (`share` 0 to 1; without it only that something goes on), what is done now, and the time since `startedAt` (ISO), or since it is shown. */
export function Progress({ text, share, startedAt }: { text: string; share?: number; startedAt?: string }) {
  const [shownAt] = useState(Date.now);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const seconds = Math.max(0, Math.floor((now - (startedAt ? Date.parse(startedAt) : shownAt)) / 1000));
  return (
    <div className="progress" role="status">
      <progress value={share} />
      <div>{text}</div>
      <div className="muted small">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</div>
    </div>
  );
}
