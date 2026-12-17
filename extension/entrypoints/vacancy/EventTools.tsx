// Correcting the timeline by hand (the user's decision, 2026-12-07): ✎ the date of an event, ✕ to take it away, "＋" to add one.
import { useState } from 'react';
import { tr } from '../../../shared/i18n.ts';
import { inputTime } from '../../lib/ApplicationInfo.tsx';
import { useAction } from '../../lib/action.ts';
import { isDay } from '../../lib/meetings.ts';

/** An ISO time (or a day alone) as the input shows it, in the user's time. */
const toInput = (at: string): string => (isDay(at) ? at : inputTime(new Date(at)));
const fromInput = (v: string): string => (isDay(v) ? v : new Date(v).toISOString());

/** ✎ and ✕ of one event; either may be missing. `day`: a day alone (a last day) is edited as a day; `past`: a mark, what happened: no date ahead. */
export function EventTools({ at, day, past, onSave, onRemove, failed, removeTitle }: { at: string; day?: boolean; past?: boolean; onSave?: (when: string) => Promise<void>; onRemove?: () => Promise<void>; failed: string; removeTitle?: string }) {
  const [mode, setMode] = useState<'read' | 'edit' | 'remove'>('read');
  const [value, setValue] = useState('');
  const { busy, error, run } = useAction();
  const done = (job: () => Promise<void>) => run(failed, async () => (await job(), setMode('read')));
  return (
    <span className="event-tools small">
      {mode === 'read' && (
        <>
          {onSave && <button className="linklike" title={tr('Исправить дату', 'Correct the date')} onClick={() => (setValue(toInput(at)), setMode('edit'))}> ✎</button>}
          {onRemove && <button className="linklike" title={removeTitle ?? tr('Убрать из хронологии', 'Take it out of the timeline')} onClick={() => setMode('remove')}> ✕</button>}
        </>
      )}
      {mode === 'edit' && onSave && (
        <form className="row inline" onSubmit={(e) => (e.preventDefault(), void done(() => onSave(fromInput(value))))}>
          <input type={day ? 'date' : 'datetime-local'} value={value} required max={past ? toInput(new Date().toISOString()) : undefined} onChange={(e) => setValue(e.target.value)} />
          <button type="submit" disabled={busy || !value}>✓</button>
          <button type="button" onClick={() => setMode('read')}>✕</button>
        </form>
      )}
      {mode === 'remove' && onRemove && (
        <>
          {' '}{tr('Убрать?', 'Take it out?')}{' '}
          <button className="linklike" disabled={busy} onClick={() => void done(onRemove)}>{tr('Да', 'Yes')}</button>{' '}
          <button className="linklike" disabled={busy} onClick={() => setMode('read')}>{tr('Нет', 'No')}</button>
        </>
      )}
      {busy && <span className="spinner-inline" role="status" />}
      {error && <span className="error-text"> {error}</span>}
    </span>
  );
}

export type NewEvent = 'applied' | 'interview';

/**
 * "＋ Add an event": sent (until it is) or an interview (`interview`: it can be kept), at the time given (ahead too, for an
 * interview). `now`: without the companion the mark waits with the time of the click: no time to type.
 */
export function AddEvent({ sent, interview, now = false, onAdd, onClose }: { sent: boolean; interview: boolean; now?: boolean; onAdd: (kind: NewEvent, when: string) => Promise<void>; onClose?: () => void }) {
  const kinds: NewEvent[] = [...(sent ? [] : ['applied' as const]), ...(interview ? ['interview' as const] : [])];
  // With `onClose` it opens at once (a tool of the page's toolbar) and closing hands it back.
  const [open, setOpenOwn] = useState(!!onClose);
  const setOpen = (o: boolean) => (o || !onClose ? setOpenOwn(o) : onClose());
  const [chosen, setKind] = useState<NewEvent>(kinds[0]!);
  // The choice may be gone meanwhile (sent by «📨 Откликнулся» while it was open): the first left then.
  const kind = kinds.includes(chosen) ? chosen : kinds[0]!;
  const [value, setValue] = useState(() => (onClose ? toInput(new Date().toISOString()) : ''));
  const { busy, error, run } = useAction();
  if (!kinds.length) return null;
  if (!open)
    return <button className="linklike" onClick={() => (setKind(kinds[0]!), setValue(toInput(new Date().toISOString())), setOpen(true))}>＋ {tr('Добавить событие', 'Add an event')}</button>;
  return (
    <form className="row" onSubmit={(e) => (e.preventDefault(), void run('event not added', async () => (await onAdd(kind, fromInput(value)), setOpen(false))))}>
      <select value={kind} onChange={(e) => setKind(e.target.value as NewEvent)}>
        {kinds.map((k) => <option key={k} value={k}>{k === 'applied' ? `📨 ${tr('Отклик отправлен', 'Application sent')}` : `🎤 ${tr('Собес', 'Interview')}`}</option>)}
      </select>
      {now ? <span className="muted small">{tr('сейчас: без companion время не задать', 'now: without the companion no time can be set')}</span> : <input type="datetime-local" value={value} required max={kind === 'applied' ? toInput(new Date().toISOString()) : undefined} onChange={(e) => setValue(e.target.value)} />}
      <button type="submit" disabled={busy || !value}>{tr('Добавить', 'Add')}</button>
      <button type="button" onClick={() => setOpen(false)}>✕</button>
      {busy && <span className="spinner-inline" role="status" />}
      {error && <span className="error-text">{error}</span>}
    </form>
  );
}

/** Whether a letter waits for the user's step, as the model read it (or, before it did, as a person's letter): a click turns it. */
export function AsksToggle({ asks, onChange }: { asks: boolean; onChange: (asks: boolean) => Promise<void> }) {
  const { busy, error, run } = useAction();
  return (
    <span className="small">
      <button
        className="linklike"
        disabled={busy}
        title={tr('Нажмите, если это не так', 'Click when it is not so')}
        onClick={() => void run('letter not changed', () => onChange(!asks))}
      >
        {asks ? `👉 ${tr('ждёт вашего шага', 'waits for your step')}` : `⏳ ${tr('шага не ждёт', 'waits for no step')}`}
      </button>
      {error && <span className="error-text"> {error}</span>}
    </span>
  );
}
