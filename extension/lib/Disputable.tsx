import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { type Feedback, type FeedbackField, feedbackLabel, feedbackPresets } from '../../shared/feedback.ts';
import { q, tr } from '../../shared/i18n.ts';
import { messageOf } from '../../shared/problems.ts';
import { addFeedback } from './feedback.ts';
import { logProblem } from './problems.ts';
import { ON_PHONE } from './platform.ts';

/** The analysis the feedback is about; the panel's `Analysis` provides it. Without it the text is shown as is. */
export const FeedbackAbout = createContext<Pick<Feedback, 'id' | 'title' | 'company'> | null>(null);

/**
 * Text the user may disagree with (the user's decisions, 2026-12-10): selected in it and right-clicked, it gets a form
 * under it with the part's three ready answers and a comment; saved, it waits in the browser for "Разобрать фидбек" on
 * the dashboard. A selection that runs out of it does not count; the form's own field keeps the browser's menu.
 */
export function Disputable({ field, ...props }: Omit<Props, 'field'> & { field: FeedbackField }) {
  const about = useContext(FeedbackAbout);
  // q8 (a choice of template) has no ready answers: nothing to dispute.
  if (!about || !feedbackPresets(field).length) return <div className={props.className}>{props.children}</div>;
  // Another analysis in the same place (the Hirify window's next vacancy): a form begun on the last one is gone.
  return <Form key={about.id} about={about} field={field} {...props} />;
}

interface Props {
  field: FeedbackField;
  /** The score, for its card. */
  value?: number;
  className?: string;
  /** Shown under it while no form or message is. */
  hint?: string;
  /** A text disputed elsewhere (the score's card on the job page): the form opens on it; a new object each time. */
  quoted?: { text: string };
  children: React.ReactNode;
}

function Form({ about, field, value, className, hint, quoted, children }: Props & { about: Pick<Feedback, 'id' | 'title' | 'company'> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [quote, setQuote] = useState('');
  const [preset, setPreset] = useState('');
  const [comment, setComment] = useState('');
  const [saved, setSaved] = useState('');
  const form = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!quoted) return;
    setQuote(quoted.text);
    setSaved('');
    // The panel may be scrolled far below the card.
    const t = setTimeout(() => form.current?.scrollIntoView({ block: 'center' }));
    return () => clearTimeout(t);
  }, [quoted]);
  const selected = () => {
    const sel = window.getSelection();
    const inside = (n: Node | null | undefined) => !!n && !!ref.current?.contains(n);
    return inside(sel?.anchorNode) && inside(sel?.focusNode) ? sel!.toString().trim() : '';
  };
  // The phone has no right click (a long press selects): a text selected in it gets a button under it.
  const [onPhone, setOnPhone] = useState('');
  useEffect(() => {
    if (!ON_PHONE) return;
    // The last text selected here stays: a tap on the button may take the selection away before the click; one made
    // elsewhere takes the button away.
    const on = () => {
      const text = selected();
      if (text) setOnPhone(text);
      else if (document.getSelection()?.toString().trim()) setOnPhone('');
    };
    document.addEventListener('selectionchange', on);
    return () => document.removeEventListener('selectionchange', on);
  }, []);
  const onContext = (e: React.MouseEvent) => {
    const text = selected();
    if (!text) return;
    e.preventDefault();
    // The answer and the comment stay: a selection set right does not mean typing them again.
    setQuote(text);
    setSaved('');
  };
  const ready = !!preset || !!comment.trim();
  const close = () => (setQuote(''), setPreset(''), setComment(''));
  const save = async () => {
    try {
      const n = await addFeedback({ ...about, field, label: feedbackLabel(field), value, quote, preset: preset || undefined, comment: comment.trim(), at: new Date().toISOString() });
      close();
      setSaved(tr(`✓ Сохранено. Ждут разбора на дашборде: ${n}`, `✓ Saved. Waiting for review on the dashboard: ${n}`));
    } catch (e) {
      void logProblem('feedback not saved', e, { sessionId: about.id });
      setSaved(messageOf(e));
    }
  };
  return (
    <>
      <div ref={ref} className={className} onContextMenu={onContext}>{children}</div>
      {quote ? (
        <div className="feedback-form" ref={form}>
          <div className="muted small">{tr('Не согласен с', 'I disagree with')}: {q(quote)}</div>
          <div className="presets">
            {feedbackPresets(field).map((p) => (
              <button key={p} className={`chip ${preset === p ? 'active' : ''}`} aria-pressed={preset === p} onClick={() => setPreset(preset === p ? '' : p)}>{p}</button>
            ))}
          </div>
          <textarea
            autoFocus
            rows={2}
            value={comment}
            placeholder={tr('Как должно быть и почему (можно без комментария, если выбран ответ)', 'What it should be, and why (may be left empty with an answer chosen)')}
            onChange={(e) => setComment(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && ready && void save()}
          />
          {/* Only a failed save sets it while the form is open. */}
          {saved && <div className="error-text small">{saved}</div>}
          <div className="row end">
            <button onClick={close}>{tr('Отмена', 'Cancel')}</button>
            <button className="primary" disabled={!ready} onClick={() => void save()}>{tr('Сохранить', 'Save')}</button>
          </div>
        </div>
      ) : (
        <>
          {onPhone && <button className="small" onClick={() => (setQuote(onPhone), setOnPhone(''), setSaved(''))}>✍ {tr('Не согласен', 'I disagree')}</button>}
          {(saved || hint) && <div className="muted small hint">{saved || (ON_PHONE ? tr('Не согласны? Выделите текст долгим нажатием.', 'Disagree? Select the text with a long press.') : hint)}</div>}
        </>
      )}
    </>
  );
}
