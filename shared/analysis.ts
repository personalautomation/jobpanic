// The analysis's questions, schema, post-processing and report: the same in the companion (Node) and the extension (browser).

import { q, tr } from './i18n.ts';

/**
 * The ids in the data, the rules and the code. `qs` (pay, the user's decision, 2026-12-08) came later and is shown as line 4:
 * the number a line shows is its place in QUESTION_IDS (`lineNumber`), so q4 is line 5 … q10 line 11.
 */
export type QuestionId = 'q1' | 'q2' | 'q3' | 'qs' | 'q4' | 'q5' | 'q6' | 'q7' | 'q8' | 'q9' | 'q10';

export interface Answer {
  answer: 'yes' | 'no';
  confidence: number;
  justification: string;
  quotes: string[];
}

/** A Telegram contact or an e-mail address in the vacancy text; `apply`: to send the application to. */
export interface VacancyContact {
  kind: 'telegram' | 'email';
  value: string;
  purpose: 'apply' | 'other';
  quote: string;
}

export interface AnalysisResult {
  /** position: clean job title for the resume header; language: ISO 639-1 of the vacancy text (older sessions may lack them). */
  vacancy: { title: string; company: string; location: string; position?: string; language?: string };
  /** Older sessions have none. */
  contacts?: VacancyContact[];
  /**
   * q7 is the combination of the model's two answers in q7parts (see answersFromList). `qs`, the pay, only when the vacancy
   * states it (the model's qs_stated; older sessions have none): otherwise the line is not shown and decides nothing.
   */
  answers: Record<Exclude<QuestionId, 'qs'>, Answer> & { qs?: Answer };
  /** The model answers crypto and banking separately; the panel shows them as one line, q7. */
  q7parts: { crypto: Answer; banking: Answer };
  /**
   * The model's q3_pt, not a line of its own: "yes" = working Portuguese is required. Not a filter (the user's decision,
   * 2026-12-08: he applies to such Lisbon roles); line 3 (q3) gets an orange "PT" and q9 is shown. Older sessions have none.
   */
  portuguese?: Answer;
  /** The model's qs_far: "yes" = the stated pay is far below the minimum, its "no" is red, not orange. Older sessions have none. */
  payFar?: Answer;
  keywords: string[];
  looking_for: string;
  /**
   * Step E: does the resume need the Position section (text B)? "No" when the master resume of q8 already has most of the
   * keywords, or the rest are said there in other words or add nothing (the user, 2026-12-09). Not shown; older sessions have none (= needed).
   */
  position_section?: { needed: boolean; why: string };
  /**
   * The overall fit of the vacancy to the candidate's resumes, 0 to 100 (the user's decision, 2026-12-08): collected to train
   * a filter that will later hide low scores from the manual review. Shown in the panel, not in the copied report. Older sessions have none.
   */
  score?: Score;
  /**
   * Step D: of a letter offering the job (the queue of the Hirify window), the short answers to the questions it asks the
   * candidate, one per line, in the letter's language: they go into the reply (mail-draft.ts). Empty otherwise; older sessions have none.
   */
  reply?: string;
}

export interface Score {
  value: number;
  /** What raised and what lowered it, one point each, with how good or bad it is for the candidate (the user's decision, 2026-12-10). */
  points?: ScorePoint[];
  /**
   * How the value was reached, one step a line: the start for the role and level, each change with its sign and why, the
   * total (the user's decision, 2026-12-10): under the points in the score's card, where the user marks what he disagrees with.
   * Older sessions have none.
   */
  calculation?: string[];
  /** Older sessions: plain sentences, shown uncoloured. */
  justification?: string;
}

/** From a blocker to a strong plus: the colour of the point in the score's tooltip. */
export const SCORE_TONES = ['blocker', 'bad', 'minus', 'neutral', 'plus', 'good'] as const;
export interface ScorePoint {
  text: string;
  tone: (typeof SCORE_TONES)[number];
}

export type Industry = 'crypto' | 'pharma' | 'banking' | 'none';

const QUESTION_IDS: QuestionId[] = ['q1', 'q2', 'q3', 'qs', 'q4', 'q5', 'q6', 'q7', 'q8', 'q9', 'q10'];

/** The number a line shows, in the panel and the report: its place in QUESTION_IDS (qs = 4, q8 = 9). */
export const lineNumber = (id: QuestionId): number => QUESTION_IDS.indexOf(id) + 1;

/** What the model answers: q7 split into two independent questions. */
const MODEL_IDS = ['q1', 'q2', 'q3', 'q3_pt', 'qs_stated', 'qs', 'qs_far', 'q4', 'q5', 'q6', 'q7_crypto', 'q7_banking', 'q8', 'q9', 'q10'] as const;
/** Asked later than the others: an older raw answer without them is still read. */
const OPTIONAL_IDS: readonly ModelQuestionId[] = ['q3_pt', 'qs_stated', 'qs', 'qs_far'];
type ModelQuestionId = (typeof MODEL_IDS)[number];

// Wording shown in the panel. Kept close to the user's own phrasing. Both languages: use question()/shortQuestion().
const QUESTIONS_RU: Record<QuestionId, string> = {
  q1: 'IT ли вакансия (IT или операционная, связанная с IT, включая обучение AI)?',
  q2: 'Можно ли работать удалённо из Португалии, очно из Лиссабона или Remote global?',
  q3: 'Обходится ли вакансия без обязательных языков, кроме английского, русского и португальского?',
  qs: 'Указанная зарплата не ниже моего минимума?',
  q4: 'Вакансия с акцентом на AI?',
  q5: 'Вакансия с акцентом на datawarehouse/BI?',
  q6: 'Компания/проект из области фармы/Healthcare?',
  q7: 'Компания/проект из области крипто/банкинга?',
  q8: 'PM or Dir?',
  q9: 'Красные флаги или почему это не моё',
  q10: 'Уникальное: почему это моё',
};

const QUESTIONS_EN: Record<QuestionId, string> = {
  q1: 'Is it an IT job (IT, or operations tied to IT, including AI training)?',
  q2: 'Can it be done remotely from Portugal, on site in Lisbon, or remote global?',
  q3: 'Does it need no mandatory languages besides English, Russian and Portuguese?',
  qs: 'Does the stated pay reach my minimum?',
  q4: 'Is the job focused on AI?',
  q5: 'Is the job focused on data warehouse/BI?',
  q6: 'Is the company/project in pharma/healthcare?',
  q7: 'Is the company/project in crypto/banking?',
  q8: 'PM or Dir?',
  q9: 'Red flags, or why it is not mine',
  q10: 'Unique: why it is mine',
};

export const question = (id: QuestionId): string => tr(QUESTIONS_RU[id], QUESTIONS_EN[id]);

/** One-line labels for the side panel; the full wording is the tooltip and is used in the copied report. */
const SHORT_RU: Record<QuestionId, string> = {
  q1: 'IT-вакансия?',
  q2: 'Remote из PT / Лиссабон?',
  q3: 'Только EN/RU/PT обязательны?',
  qs: 'Зарплата ≥ минимума?',
  q4: 'Акцент на AI?',
  q5: 'Акцент на DWH/BI?',
  q6: 'Фарма/Healthcare?',
  q7: 'Крипто/банкинг?',
  q8: 'PM or Dir?',
  q9: 'Красные флаги',
  q10: 'Почему это моё',
};

const SHORT_EN: Record<QuestionId, string> = {
  q1: 'IT job?',
  q2: 'Remote from PT / Lisbon?',
  q3: 'Only EN/RU/PT required?',
  qs: 'Pay ≥ my minimum?',
  q4: 'AI focus?',
  q5: 'DWH/BI focus?',
  q6: 'Pharma/healthcare?',
  q7: 'Crypto/banking?',
  q8: 'PM or Dir?',
  q9: 'Red flags',
  q10: 'Why it is mine',
};

export const shortQuestion = (id: QuestionId): string => tr(SHORT_RU[id], SHORT_EN[id]);

/** The filters whose "no" fails the vacancy. */
const FAILING = ['q1', 'q2', 'q3'] as const;
/** Shown as filters (justification on "no", red and green quotes). `qs` "no" fails none, it is orange (as q2) and shows q9. */
export const FILTERS: QuestionId[] = [...FAILING, 'qs'];

/** The pay stated is below the minimum: a red flag, not a failed filter (the user's decision, 2026-12-08). */
const lowPay = (r: AnalysisResult): boolean => r.answers.qs?.answer === 'no';
/** Far below the minimum (qs_far): its "no" is red (the user's decision, 2026-12-08). */
export const farLowPay = (r: AnalysisResult): boolean => lowPay(r) && r.payFar?.answer === 'yes';

/**
 * In the copied report the justification is shown for filters when the answer is "no", for 4-8 when
 * "yes", always for 9 and 10. In the panel every line has it behind a collapsed <details>.
 */
function showsJustification(id: QuestionId, a: Answer): boolean {
  if (id === 'q9' || id === 'q10') return true;
  return FILTERS.includes(id) ? a.answer === 'no' : a.answer === 'yes';
}

/** Working Portuguese is required (q3_pt): a red flag, not a failed filter. */
export const needsPortuguese = (r: AnalysisResult): boolean => r.portuguese?.answer === 'yes';

/** A note after a line's answer, the same in the panel and the copied report: line 3 "нужен PT". */
export const lineMark = (r: AnalysisResult, id: QuestionId): string | undefined =>
  id === 'q3' && needsPortuguese(r) ? tr('нужен PT', 'PT required') : undefined;

/**
 * q9 only when the role is not mine, a filter failed, working Portuguese is required or the pay is low; q10 only when there
 * is something special and the role is mine; qs only when the vacancy states the pay.
 */
export function visibleQuestions(r: AnalysisResult): QuestionId[] {
  const notMine = failedFilters(r).length > 0;
  return QUESTION_IDS.filter((id) => {
    if (!r.answers[id]) return false; // qs when the pay is not stated
    if (id === 'q9') return notMine || needsPortuguese(r) || lowPay(r);
    if (id === 'q10') return !notMine && r.answers.q10.answer === 'yes';
    return true;
  });
}

/** The PMO template's name for the user (the user's decision, 2026-12-08: its folder is masterCV\Director). */
const PMO_LABEL = 'Dir';

/** The word shown in bold: Да/Нет (Yes/No), PM/Dir for q8, none for 9 and 10. */
export function answerWord(id: QuestionId, a: Answer): string {
  if (id === 'q8') return a.answer === 'yes' ? 'PM' : PMO_LABEL;
  if (id === 'q9' || id === 'q10') return '';
  return a.answer === 'yes' ? tr('Да', 'Yes') : tr('Нет', 'No');
}

/** Details open by default when the model is unsure, so the user checks it by eye. */
export const LOW_CONFIDENCE = 70;

export type Template = 'standard' | 'pmo' | 'not_mine';

export function pickTemplate(r: AnalysisResult): Template {
  if (r.answers.q1.answer === 'no') return 'not_mine';
  return cvTemplate(r);
}

export type CvTemplate = Exclude<Template, 'not_mine'>;

/** The master resumes' folders in masterCV, one per template (the user's layout, 2026-12-08): both files may have one name. */
export const MASTER_FOLDERS: Record<CvTemplate, string> = { standard: 'PM', pmo: 'Director' };
/**
 * The template of a master named by its path in masterCV ("Director/CV_X.docx"); a bare name of an older application or a
 * copy: "PMO" in it (the old flat layout).
 */
export const templateOfFile = (name: string): CvTemplate => {
  const parts = name.split(/[\\/]/);
  const pmo = parts.length > 1 ? parts.at(-2)!.toLowerCase() === MASTER_FOLDERS.pmo.toLowerCase() : /pmo/i.test(name);
  return pmo ? 'pmo' : 'standard';
};

/** An application's template: its master (or, of an older one, its copy) decides; `fallback` when it has neither. */
export const appTemplate = <T>(app: { masterFile?: string; cvFile?: string } | null | undefined, fallback: T): CvTemplate | T =>
  app?.masterFile || app?.cvFile ? templateOfFile((app.masterFile || app.cvFile)!) : fallback;

/** Which master resume to start from (q8), even when the role is not mine. */
export function cvTemplate(r: AnalysisResult): CvTemplate {
  return r.answers.q8.answer === 'yes' ? 'standard' : 'pmo';
}

export const templateLabel = (t: Template): string => (t === 'not_mine' ? tr('не моя', 'not mine') : t === 'pmo' ? PMO_LABEL : 'PM');

/** "Не пройдены фильтры: 2, 3": the report and the panel's banner. */
export const failedText = (failed: QuestionId[]): string => `${tr('Не пройдены фильтры', 'Failed filters')}: ${failed.map(lineNumber).join(', ')}`;

export function failedFilters(r: AnalysisResult): QuestionId[] {
  return FAILING.filter((id) => r.answers[id].answer === 'no');
}

// The model returns the answers as a list of one object shape: ten copies of the object (q1..q10 as
// properties) compiled into a grammar too large for the API's structured outputs ("The compiled grammar
// is too large"). answersFromList turns the list back into AnalysisResult['answers'].
const answerSchema = {
  type: 'object',
  // The model writes the properties in this order: the reasoning first, so that the answer follows it (with the answer
  // first it said "the pay reaches the minimum" under a "no").
  properties: {
    id: { type: 'string', enum: MODEL_IDS },
    quotes: { type: 'array', items: { type: 'string' }, description: 'Exact quotes from the vacancy text' },
    justification: { type: 'string', description: 'Short justification in the output language stated in the instructions' },
    answer: { type: 'string', enum: ['yes', 'no'], description: 'The answer the justification leads to' },
    confidence: { type: 'integer', description: 'Probability in percent (0 to 100) that the answer is correct' },
  },
  required: ['id', 'answer', 'confidence', 'justification', 'quotes'],
  additionalProperties: false,
} as const;

/** The model's answer: as AnalysisResult, but answers as a list (see answerSchema). */
export type ModelResult = Omit<AnalysisResult, 'answers' | 'q7parts'> & { answers: (Answer & { id: ModelQuestionId })[] };

/**
 * The list back into answers. A question answered twice keeps its first answer, with a warning; a placeholder (confidence 0,
 * no justification) gives way to a real answer after it.
 * A missing question is an error: a guessed answer would decide the filters or the template (q1 "no" =
 * not mine) and be served from cache on every repeat.
 */
export function answersFromList(m: ModelResult): { result: AnalysisResult; warnings: string[] } {
  const got = {} as Record<ModelQuestionId, Answer>;
  const warnings: string[] = [];
  const placeholder = (x: Answer) => !x.justification.trim() && !x.confidence;
  for (const { id, ...a } of m.answers) {
    if (got[id] && placeholder(got[id]) && !placeholder(a)) got[id] = a;
    else if (got[id]) warnings.push(tr(`Модель ответила на вопрос ${id} дважды, взят первый ответ.`, `The model answered question ${id} twice; the first answer is kept.`));
    else got[id] = a;
  }
  const missing = MODEL_IDS.filter((q) => !got[q] && !OPTIONAL_IDS.includes(q));
  if (missing.length) throw new Error(tr(`Модель не ответила на вопросы: ${missing.join(', ')}. Проанализируйте заново.`, `The model did not answer questions ${missing.join(', ')}. Analyse again.`));
  const { q7_crypto: crypto, q7_banking: banking, q3_pt: portuguese, qs_stated: stated, qs, qs_far: far, ...rest } = got;
  // The pay's line only when the vacancy states the pay: otherwise it is not shown and decides nothing.
  const pay = stated?.answer === 'yes' && qs ? { qs } : {};
  return { result: { ...m, answers: { ...rest, ...pay, q7: combineQ7(crypto, banking) }, q7parts: { crypto, banking }, ...(portuguese && { portuguese }), ...(pay.qs && far && { payFar: far }) }, warnings };
}

/**
 * Line 8 (q7) "крипто/банкинг" from the two answers: yes when either is yes, with the higher confidence of
 * the yes answers; no when both are no, with the lower confidence (both must be right).
 */
function combineQ7(crypto: Answer, banking: Answer): Answer {
  const parts = [{ label: tr('Крипто', 'Crypto'), a: crypto }, { label: tr('Банкинг', 'Banking'), a: banking }];
  const yes = parts.filter((p) => p.a.answer === 'yes');
  const shown = yes.length ? yes : parts;
  return {
    answer: yes.length ? 'yes' : 'no',
    confidence: yes.length ? Math.max(...yes.map((p) => p.a.confidence)) : Math.min(crypto.confidence, banking.confidence),
    // One trailing "." or ";" goes before the "; " join; the last part keeps its punctuation.
    justification: shown.map((p, i) => `${p.label}: ${i < shown.length - 1 ? p.a.justification.replace(/\s*[.;]?\s*$/, '') : p.a.justification}`).join('; '),
    quotes: shown.flatMap((p) => p.a.quotes),
  };
}

export const RESULT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    vacancy: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        company: { type: 'string' },
        location: { type: 'string', description: 'Location and work format as stated in the vacancy' },
        position: {
          type: 'string',
          description:
            'Clean position name for the resume header: the job title without codes, IDs, requisition numbers, gender markers like (m/w/d), locations, work format or company name',
        },
        language: { type: 'string', description: 'Step C: ISO 639-1 code of the language of the vacancy text' },
      },
      required: ['title', 'company', 'location', 'position', 'language'],
      additionalProperties: false,
    },
    contacts: {
      type: 'array',
      description: 'Step C: every Telegram contact and e-mail address in the vacancy text',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['telegram', 'email'] },
          value: { type: 'string', description: 'Exactly as written in the vacancy text' },
          purpose: { type: 'string', enum: ['apply', 'other'] },
          quote: { type: 'string', description: 'The sentence of the vacancy text that names it' },
        },
        required: ['kind', 'value', 'purpose', 'quote'],
        additionalProperties: false,
      },
    },
    answers: {
      type: 'array',
      items: answerSchema,
      description: 'One entry per question id (q1 to q3, q3_pt, qs_stated, qs, qs_far, q4 to q6, q7_crypto, q7_banking, q8 to q10), each id once',
    },
    keywords: { type: 'array', items: { type: 'string' }, description: 'Step A: ATS keywords from the vacancy text' },
    looking_for: { type: 'string', description: 'Step B: plain English text starting with "The company is looking for a"' },
    position_section: {
      type: 'object',
      description: 'Step E: whether the resume needs the Position section with the step B text',
      properties: {
        why: { type: 'string', description: 'In the output language: one short sentence, which keywords the resume lacks or why it needs none' },
        needed: { type: 'boolean' },
      },
      required: ['why', 'needed'],
      additionalProperties: false,
    },
    score: {
      type: 'object',
      description: 'The overall score: how well the vacancy fits the candidate (see the question rules)',
      properties: {
        points: {
          type: 'array',
          description: 'What raised and what lowered the value, one short point each (see the question rules)',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string', description: 'In the output language: one short sentence' },
              tone: { type: 'string', enum: [...SCORE_TONES], description: 'How good or bad this point is for the candidate' },
            },
            required: ['text', 'tone'],
            additionalProperties: false,
          },
        },
        calculation: {
          type: 'array',
          description: 'How the value was reached, one step a line (see the question rules)',
          items: { type: 'string', description: 'In the output language: one step' },
        },
        value: { type: 'integer', description: '0 to 100' },
      },
      required: ['value', 'points', 'calculation'],
      additionalProperties: false,
    },
    reply: { type: 'string', description: 'Step D: short answers to the questions a letter asks the candidate, one per line; empty when none' },
  },
  required: ['vacancy', 'answers', 'contacts', 'keywords', 'looking_for', 'position_section', 'score', 'reply'],
  additionalProperties: false,
};

const B_PREFIX = 'The company is looking for a';

/** Enforces the plain-text rules for step B in code, not only in the prompt. */
export function cleanLookingFor(text: string): string {
  let t = text;
  t = t.replace(/https?:\/\/\S+|www\.\S+/gi, ' ');
  t = t.replace(/\s*[—–]\s*/g, ', '); // em and en dashes
  t = t.replace(/["“”„«»`]/g, '');
  t = t.replace(/(^|\s)['‘’]|['‘’](?=\s|$|[.,;:])/g, '$1'); // quote marks, keep apostrophes inside words
  t = t.replace(/[()[\]{}]/g, '');
  // Markdown and arrows: emphasis marks, headings and quote marks at line start, "->" and "=>"
  // (a ">" before a number stays: ">5 years"). "#" and "_" inside words stay (C#, F#, snake_case are keywords).
  t = t.replace(/\*+/g, '');
  t = t.replace(/(^|\s)_+(?=\S)|(?<=\S)_+(?=\s|$|[.,;:])/g, '$1');
  t = t.replace(/^\s*#+\s+/gm, '').replace(/^\s*>+\s+/gm, '').replace(/\s*(?:-+|=)>\s*/g, ' ');
  t = t.replace(/^\s*[-•]\s+/gm, '');
  t = t.replace(/\s+/g, ' ');
  t = t.replace(/\s+([,.;:])/g, '$1').replace(/,\s*,/g, ',').replace(/,\s*\./g, '.');
  return t.trim();
}

export function missingKeywords(text: string, keywords: string[]): string[] {
  const hay = text.toLowerCase();
  return keywords.filter((k) => k.trim() && !hay.includes(k.trim().toLowerCase()));
}

export interface PostProcessed {
  result: AnalysisResult;
  template: Template;
  warnings: string[];
}

export function postProcess(raw: AnalysisResult, warnings: string[] = []): PostProcessed {
  const looking_for = cleanLookingFor(raw.looking_for);
  if (!looking_for.startsWith(B_PREFIX)) warnings.push(tr(`Текст не начинается с ${q(B_PREFIX)}.`, `The text does not start with ${q(B_PREFIX)}.`));
  const missing = missingKeywords(looking_for, raw.keywords);
  if (missing.length) warnings.push(tr(`В текст не вошли ключевые слова: ${missing.join(', ')}`, `Keywords missing from the text: ${missing.join(', ')}`));
  const result = { ...raw, looking_for };
  return { result, template: pickTemplate(result), warnings };
}

/** Markdown report in the user's exact format: only Да/Нет (Yes/No) are bold. */
export function renderReport(p: PostProcessed): string {
  const r = p.result;
  const lines: string[] = [];
  const failed = failedFilters(r);
  if (p.template === 'not_mine') lines.push(tr('ВАКАНСИЯ СОВСЕМ НЕ МОЯ', 'THIS JOB IS NOT MINE AT ALL'), '');
  else if (failed.length) lines.push(failedText(failed), '');
  lines.push(`${r.vacancy.title} | ${r.vacancy.company} | ${r.vacancy.location}`, '');
  for (const id of visibleQuestions(r)) lines.push(renderLine(id, r.answers[id]!, lineMark(r, id)));
  lines.push('', r.looking_for);
  return lines.join('\n');
}

/** `mark`: a note right after the percent, before the justification (line 3: "нужен PT"). */
export function renderLine(id: QuestionId, a: Answer, mark?: string): string {
  const word = answerWord(id, a);
  let line = `${lineNumber(id)}. ${question(id)}${word ? ` **${word}**` : ''} — ${clampPct(a.confidence)}%${mark ? ` (${mark})` : ''}`;
  if (showsJustification(id, a)) line += `: ${justificationText(a, id)}`;
  return line;
}

/** q9 and q10 are bullet lists (at most 5 items); other questions are a sentence plus quotes. */
export function justificationPoints(id: QuestionId, a: Answer): string[] | null {
  if (id !== 'q9' && id !== 'q10') return null;
  const items = a.justification
    .split(/\n+/)
    // List markers only: "•x", "- x", "-x" (dash before a letter), "* x", "1. x", "1.x"; content like
    // "-20%", "*Hybrid*", "2.5 years" stays.
    .map((l) => l.replace(/^\s*(?:•|-(?=\s|\p{L})|\*(?=\s)|\d+[.)](?!\d))\s*/u, '').trim())
    .filter(Boolean)
    .slice(0, 5);
  const quotes = a.quotes.filter(Boolean).map(q);
  return quotes.length ? [...items, ...quotes].slice(0, 5) : items;
}

/** The strengths: they raise the overall score but decide nothing, so their line stays closed even when unsure (the user, 2026-12-08). */
const STRENGTHS: QuestionId[] = ['q4', 'q5', 'q6', 'q7'];

/**
 * q10 is shown only when something is strongly mine, so it opens right away; so does a filter answered "no" (the user's
 * decision, 2026-12-10), but q1, whose justification the red banner already shows; others but the strengths open when unsure.
 */
export function opensByDefault(id: QuestionId, a: Answer): boolean {
  if (id === 'q10' || (id !== 'q1' && FILTERS.includes(id) && a.answer === 'no')) return true;
  return !STRENGTHS.includes(id) && clampPct(a.confidence) < LOW_CONFIDENCE;
}

export function justificationText(a: Answer, id?: QuestionId): string {
  const points = id ? justificationPoints(id, a) : null;
  if (points) return points.join('; ');
  const quotes = a.quotes.filter(Boolean).map(q).join(' ');
  return `${a.justification}${quotes ? ' ' + quotes : ''}`;
}

export function clampPct(n: number): number {
  return Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
}
