import { type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { type Feedback, feedbackLabel } from '../../shared/feedback.ts';
import { tr } from '../../shared/i18n.ts';
import { messageOf } from '../../shared/problems.ts';
import { FeedbackAbout } from './Disputable.tsx';
import { setMyScore, watchFeedback } from './feedback.ts';
import { logProblem } from './problems.ts';

const STEPS = Array.from({ length: 11 }, (_, i) => i * 10);

/** The user's own score of the analysis (`value`: the model's), kept in step between the dial and the card through the storage. */
export function useMyScore(value: number) {
  const about = useContext(FeedbackAbout)!;
  const [mine, setMine] = useState<Feedback>();
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => watchFeedback((all) => (setMine(all.find((f) => f.id === about.id && f.mine !== undefined)), setLoaded(true))), [about.id]);
  const save = async (n: number | undefined, comment = mine?.comment ?? '') => {
    try {
      setError('');
      await setMyScore(about.id, n === undefined ? undefined : { ...about, field: 'score', label: feedbackLabel('score'), value, mine: n, quote: '', comment, at: new Date().toISOString() });
    } catch (e) {
      void logProblem('own score not saved', e, { sessionId: about.id });
      setError(messageOf(e));
    }
  };
  /** The same number again takes it back. */
  const choose = (n: number) => save(mine?.mine === n ? undefined : n);
  return { mine, loaded, error, save, choose };
}

/** The user's own score in the card, in steps of 10, with an optional reason (the user's request, 2026-12-27). */
export function MyScore({ value }: { value: number }) {
  const { mine, error, save, choose } = useMyScore(value);
  const why = useRef<HTMLInputElement>(null);
  return (
    <div className="my-score">
      <div className="muted small">{tr('Мой скоринг, %', 'My score, %')}</div>
      <div className="steps">
        {STEPS.map((n) => (
          <button key={n} className={`chip ${mine?.mine === n ? 'active' : ''}`} aria-pressed={mine?.mine === n} onClick={() => void choose(n)}>{n}</button>
        ))}
      </div>
      {mine && (
        <>
          <input
            ref={why}
            defaultValue={mine.comment}
            placeholder={tr('Почему (необязательно)', 'Why (optional)')}
            onBlur={(e) => e.target.value.trim() !== mine.comment && void save(mine.mine, e.target.value.trim())}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
          <div className="muted small">{tr('✓ Сохранено, ждёт «Разобрать фидбек» на дашборде', '✓ Saved, waiting for “Review the feedback” on the dashboard')}</div>
        </>
      )}
      {error && <div className="error-text small">{error}</div>}
    </div>
  );
}

const C = 42;
const R = 35;
/** The i-th tenth of the dial, from the top, clockwise, with a gap (degrees) at both ends. */
const arc = (i: number, gap: number) => {
  const at = (deg: number) => `${C + R * Math.sin((deg * Math.PI) / 180)} ${C - R * Math.cos((deg * Math.PI) / 180)}`;
  return `M ${at(i * 36 + gap)} A ${R} ${R} 0 0 1 ${at((i + 1) * 36 - gap)}`;
};

/**
 * The rim around the model's ring, as a clock's face (the user's request, 2026-12-27): ten parts, a click on one gives the
 * user's own score (0 only in the card). What is inside, the ring with the model's score, keeps its own click.
 */
export function ScoreDial({ value, children }: { value: number; children: ReactNode }) {
  const { mine, error, choose } = useMyScore(value);
  const [over, setOver] = useState<number>();
  const shown = over ?? mine?.mine;
  return (
    <div className="score-dial">
      <svg viewBox="0 0 84 84" width="84" height="84" onMouseLeave={() => setOver(undefined)}>
        {STEPS.slice(1).map((n, i) => (
          <g key={n} role="button" aria-label={tr(`Мой скоринг ${n}%`, `My score ${n}%`)} aria-pressed={mine?.mine === n} onMouseEnter={() => setOver(n)} onClick={() => void choose(n)}>
            <title>{mine?.mine === n ? tr(`Мой скоринг ${n}%: нажмите, чтобы убрать`, `My score ${n}%: click to take it back`) : tr(`Поставить мой скоринг ${n}%`, `Give my score ${n}%`)}</title>
            {/* The whole sector, from the ring to beyond the rim: easy to hit (the user's request, 2026-12-27). */}
            <path d={arc(i, 0)} className="hit" />
            <path d={arc(i, 2.5)} className={shown !== undefined && n <= shown ? 'on' : ''} />
          </g>
        ))}
      </svg>
      {children}
      {error ? <small className="no" title={error}>⚠</small> : shown !== undefined && <small>{tr('я', 'me')} {shown}</small>}
    </div>
  );
}
