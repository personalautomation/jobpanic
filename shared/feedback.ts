import { question } from './analysis.ts';
import { type Text, config, questionOf, say } from './config.ts';
import { tr } from './i18n.ts';

/**
 * The user's disagreement with the model (the user's decisions, 2026-12-10): text he selected in the analysis (the score's
 * card, a question's justification, "What they look for") and right-clicked, which part it was, one of its ready answers
 * and his comment. Kept in the browser until "Разобрать фидбек" on the dashboard sends them all to the companion, which
 * opens a Claude session to correct the rules.
 */
export interface Feedback {
  /** The analysis: its clientId, else its session id (the companion resolves a clientId). */
  id: string;
  title: string;
  company?: string;
  /** Which part: `score`, a question id (`q2`), `looking_for`. */
  field: FeedbackField;
  /** That part's name as the user saw it. */
  label: string;
  /** The score, when the part is the score. */
  value?: number;
  /** The user's own score, in steps of 10 (lib/MyScore.tsx): then no text is selected (`quote` empty), the comment is optional. */
  mine?: number;
  /** The text selected. */
  quote: string;
  /** One of the part's ready answers (feedbackPresets), in the language it was given in. */
  preset?: string;
  comment: string;
  at: string;
}

/** `score`, `looking_for` or a question's id (not the choice of the resume: nothing to dispute). */
export type FeedbackField = string;

/** The part's name as the user sees it. */
export const feedbackLabel = (field: FeedbackField): string =>
  field === 'score' ? tr('Скоринг', 'Score') : field === 'looking_for' ? tr('Что они ищут', 'What they look for') : question(field);

/** For a question of the configuration that has none of its own: which way the model is wrong. */
const GENERIC: Text[] = [
  { ru: 'Должно быть «Да»: модель недооценила', en: 'It should be “Yes”: the model underrated it' },
  { ru: 'Должно быть «Нет»: модель переоценила', en: 'It should be “No”: the model overrated it' },
  { ru: 'Этот признак здесь ничего не решает', en: 'This sign decides nothing here' },
];

/**
 * Three ready answers for each part, chosen for its question (the user's request, 2026-12-10; a question's own `disputes` in
 * the configuration): mostly which way the model is wrong, so that the review knows where to turn the rule. None: the part
 * cannot be disputed.
 */
export function feedbackPresets(field: FeedbackField): string[] {
  // Which way the rule should move.
  if (field === 'score')
    return [
      tr('Этот фактор не влияет', 'This factor does not matter'),
      tr('Влияет в другую сторону', 'It works the other way'),
      tr('Вес не тот: влияет сильнее или слабее', 'Wrong weight: it matters more or less'),
    ];
  if (field === 'looking_for')
    return [
      tr('Взято не из требований (о компании, бонусы, процесс)', 'Not from the requirements (about us, perks, process)'),
      tr('Упущено главное требование', 'The main requirement is missing'),
      tr('Не так сформулировано (в комментарии)', 'Worded wrong (in the comment)'),
    ];
  if (field === config().templateQuestion.id) return [];
  const q = questionOf(field);
  return q ? (q.disputes?.length ? q.disputes : GENERIC).map(say) : [];
}
