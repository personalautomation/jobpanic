import { type QuestionId, question } from './analysis.ts';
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
  /** The text selected. */
  quote: string;
  /** One of the part's ready answers (FEEDBACK_PRESETS), in the language it was given in. */
  preset?: string;
  comment: string;
  at: string;
}

/** q8 is a choice of template: nothing to dispute. */
export type FeedbackField = 'score' | 'looking_for' | Exclude<QuestionId, 'q8'>;

/** The part's name as the user sees it. */
export const feedbackLabel = (field: FeedbackField): string =>
  field === 'score' ? tr('Скоринг', 'Score') : field === 'looking_for' ? tr('Что они ищут', 'What they look for') : question(field);

/**
 * Three ready answers for each part, chosen for its question (the user's request, 2026-12-10): mostly which way the
 * model is wrong, so that the review knows where to turn the rule.
 */
export const FEEDBACK_PRESETS: Record<FeedbackField, () => string[]> = {
  // Which way the rule should move.
  score: () => [
    tr('Этот фактор не влияет', 'This factor does not matter'),
    tr('Влияет в другую сторону', 'It works the other way'),
    tr('Вес не тот: влияет сильнее или слабее', 'Wrong weight: it matters more or less'),
  ],
  q1: () => [
    tr('Это IT-роль: зря отсеяна', 'It is an IT role: wrongly rejected'),
    tr('Это не IT-роль: зря пропущена', 'It is not an IT role: wrongly passed'),
    tr('Этот признак не говорит, IT ли роль', 'This sign says nothing about IT'),
  ],
  q2: () => [
    // The user's own words (2026-12-10).
    tr('Модель не права: высок риск, что из Лиссабона можно', 'The model is wrong: quite likely it can be done from Lisbon'),
    tr('Модель не права: из Португалии / Лиссабона нельзя', 'The model is wrong: not possible from Portugal / Lisbon'),
    tr('Эта фраза о локации ничего не решает', 'This phrase about the location decides nothing'),
  ],
  q3: () => [
    tr('Язык желателен, а не обязателен', 'The language is desirable, not required'),
    tr('Язык обязателен: модель пропустила', 'The language is required: the model missed it'),
    tr('Это не о языке работы', 'This is not about the working language'),
  ],
  qs: () => [
    tr('Зарплата прочитана неверно (валюта, период, ставка)', 'The pay is read wrong (currency, period, rate)'),
    tr('Зарплата не указана: модель её додумала', 'No pay is stated: the model made it up'),
    tr('Дотягивает до минимума', 'It reaches the minimum'),
  ],
  q4: () => [
    tr('AI не в фокусе: упомянут вскользь', 'AI is not the focus: only mentioned'),
    tr('AI в фокусе: модель недооценила', 'AI is the focus: the model underrated it'),
    tr('Этот признак не про AI', 'This sign is not about AI'),
  ],
  q5: () => [
    tr('DWH/BI не в фокусе: упомянуты вскользь', 'DWH/BI is not the focus: only mentioned'),
    tr('DWH/BI в фокусе: модель недооценила', 'DWH/BI is the focus: the model underrated it'),
    tr('Этот признак не про DWH/BI', 'This sign is not about DWH/BI'),
  ],
  q6: () => [
    tr('Компания не из фармы/healthcare', 'The company is not in pharma/healthcare'),
    tr('Компания из фармы/healthcare: модель пропустила', 'The company is in pharma/healthcare: the model missed it'),
    tr('Этот признак не про отрасль', 'This sign is not about the industry'),
  ],
  q7: () => [
    tr('Компания не из крипто/банкинга', 'The company is not in crypto/banking'),
    tr('Компания из крипто/банкинга: модель пропустила', 'The company is in crypto/banking: the model missed it'),
    tr('Этот признак не про отрасль', 'This sign is not about the industry'),
  ],
  q9: () => [
    tr('Это не красный флаг', 'This is no red flag'),
    tr('Флаг серьёзнее, чем сказано', 'The flag is more serious than said'),
    tr('Флаг пропущен (в комментарии)', 'A flag is missing (in the comment)'),
  ],
  q10: () => [
    tr('Не уникально: уже есть в сильных сторонах', 'Not unique: already among the strengths'),
    tr('Это не про меня', 'This is not about me'),
    tr('Сильнее, чем сказано', 'Stronger than said'),
  ],
  looking_for: () => [
    tr('Взято не из требований (о компании, бонусы, процесс)', 'Not from the requirements (about us, perks, process)'),
    tr('Упущено главное требование', 'The main requirement is missing'),
    tr('Не так сформулировано (в комментарии)', 'Worded wrong (in the comment)'),
  ],
};
