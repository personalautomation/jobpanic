// The analysis's questions, schema, post-processing and report: the same in the companion (Node) and the extension (browser).

import { type Text, config, filterOf, lineIds, modelIds, notMineId, optionalIds, payIds, questionOf, say } from './config.ts';
import { q, tr } from './i18n.ts';

/**
 * The id of a question: of the configuration's (shared/config.ts), or of an older one in an older session. The user's first
 * set keeps the ids it had (q1…q10, qs the pay), so old sessions show as before.
 */
export type QuestionId = string;

export interface Answer {
  /** yes or no; for the choice of the master resume among more than two, the template's id. */
  answer: string;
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
  /** The subject the vacancy asks the application's e-mail to have, else ''; older sessions have none. */
  subject?: string;
}

export interface AnalysisResult {
  /** position: clean job title for the resume header; language: ISO 639-1 of the vacancy text (older sessions may lack them). */
  vacancy: { title: string; company: string; location: string; position?: string; language?: string };
  /** Older sessions have none. */
  contacts?: VacancyContact[];
  /**
   * Every answer of the model by its id, the hidden ones too (a filter's warning, the pay's `_far`), but a pay's `_stated`:
   * the pay's own answer is here only when the vacancy states it, otherwise its line is not shown and decides nothing.
   * Read them with answerOf: older sessions keep some elsewhere.
   */
  answers: Record<QuestionId, Answer>;
  /** Older sessions (before 2026-12-11): q7 joined these two, now the lines q7_crypto and q7_banking. */
  q7parts?: { crypto: Answer; banking: Answer };
  /** Older sessions: the answer of q3_pt. */
  portuguese?: Answer;
  /** Older sessions: the answer of qs_far. */
  payFar?: Answer;
  keywords: string[];
  looking_for: string;
  /**
   * Step E: the vacancy's specific keywords the master resume of q8 has in no form; more of them than the setting's number = the
   * Position section (text B) is needed (the user, 2026-12-24). Not shown; older sessions have the model's own `needed`, or nothing (= needed).
   */
  position_section?: { missing?: string[]; needed?: boolean; why: string };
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
  /**
   * Step F: of a LinkedIn post that names no way to apply (no contact, no link), the message to its author, in the post's language,
   * within DIRECT_MESSAGE_MAX (the user's request, 2026-12-29). Empty otherwise; older sessions have none.
   */
  direct_message?: string;
  /**
   * Step G: the phrases of the master resume of q8 to make bold in the copy, the most important for this vacancy first (the user's
   * request, 2027-01-01). Not shown; older sessions have none.
   */
  highlights?: Highlight[];
}

/** A phrase of the resume, copied from it, and the quality the vacancy asks for that it shows. */
export interface Highlight {
  quality: string;
  phrase: string;
}

/** LinkedIn's limit for the note of a request to connect (with Premium, as the user has; other accounts may get less). */
export const DIRECT_MESSAGE_MAX = 300;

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

// Where an older session kept an answer that now has its own id.
const LEGACY: Record<QuestionId, (r: AnalysisResult) => Answer | undefined> = {
  q7_crypto: (r) => r.q7parts?.crypto,
  q7_banking: (r) => r.q7parts?.banking,
  q3_pt: (r) => r.portuguese,
  qs_far: (r) => r.payFar,
};

/**
 * What the lists of vacancies need of an analysis: the vacancy and each answer's yes or no, without the justifications and
 * quotes (a tenth of its size: a page of the dashboard or of the Hirify window gets every analysis there is).
 */
export interface Verdicts {
  vacancy: Pick<AnalysisResult['vacancy'], 'title' | 'company' | 'location'>;
  answers: Record<QuestionId, Pick<Answer, 'answer'>>;
}
export const verdictsOf = (r: AnalysisResult): Verdicts => ({
  vacancy: { title: r.vacancy.title, company: r.vacancy.company, location: r.vacancy.location },
  answers: Object.fromEntries(allAnswers(r).map(([id, { answer }]) => [id, { answer }])),
});

/** An answer, also of an older session that kept it elsewhere. */
export const answerOf = (r: AnalysisResult, id: QuestionId): Answer | undefined => r.answers[id] ?? LEGACY[id]?.(r);

/** Every answer with its id, those an older session kept elsewhere too (its joined q7 left out). */
export function allAnswers(r: AnalysisResult): [QuestionId, Answer][] {
  const legacy = Object.keys(LEGACY).flatMap((id): [QuestionId, Answer][] => {
    const a = !r.answers[id] && LEGACY[id]!(r);
    return a ? [[id, a]] : [];
  });
  return [...Object.entries(r.answers).filter(([id]) => !(id === 'q7' && r.q7parts)), ...legacy];
}

/** The number a line shows, in the panel and the report: its place in the configuration's lines. */
export const lineNumber = (id: QuestionId): number => lineIds().indexOf(id) + 1;

// The lines of an older configuration, for its sessions and feedback: shown by these names.
const OLD_QUESTIONS: Record<string, { question: Text; short: Text }> = {
  q7: { question: { ru: 'Компания/проект из области крипто/банкинга?', en: 'Is the company/project in crypto/banking?' }, short: { ru: 'Крипто/банкинг?', en: 'Crypto/banking?' } },
};
const wording = (id: QuestionId, key: 'question' | 'short'): string => {
  const q = (questionOf(id) ?? OLD_QUESTIONS[id])?.[key];
  return q ? say(q) : id;
};

export const question = (id: QuestionId): string => wording(id, 'question');
/** One-line labels for the side panel; the full wording is the tooltip and is used in the copied report. */
export const shortQuestion = (id: QuestionId): string => wording(id, 'short');
/** The one-line label as a name ("Crypto" of "Crypto?"): the dashboard's focus, the resume's industry. */
export const shortLabel = (id: QuestionId): string => shortQuestion(id).replace(/\s*\?$/, '');
/** The number of the resume's line, which messages point at. */
export const templateLine = (): number => lineNumber(config().templateQuestion.id);

/** The filters, shown as filters (justification on "no", red and green quotes). */
export const filterIds = (): QuestionId[] => config().filters.map((f) => f.id);
export const strengthIds = (): QuestionId[] => config().strengths.map((s) => s.id);
const TEMPLATE_ID = () => config().templateQuestion.id;
const RED_FLAGS_ID = () => config().redFlags.id;
const UNIQUE_ID = () => config().uniqueFit.id;

/** A pay's line says "no": a red flag, not a failed filter (the user's decision, 2026-12-08). */
const lowPay = (r: AnalysisResult): boolean => config().filters.some((f) => f.pay && r.answers[f.id]?.answer === 'no');
/** The pay of this line is far below the minimum: its "no" is red, not orange (the user's decision, 2026-12-08). */
export const farLowPay = (r: AnalysisResult, id: QuestionId): boolean =>
  !!filterOf(id)?.pay && r.answers[id]?.answer === 'no' && answerOf(r, payIds(id).far)?.answer === 'yes';

/** A filter's warning said yes («нужен PT»): a red flag, not a failed filter. */
const warned = (r: AnalysisResult): boolean => config().filters.some((f) => !!warningOf(r, f.id));
/** The answer of the line's warning, when it said yes. */
export const warningOf = (r: AnalysisResult, id: QuestionId): Answer | undefined => {
  const w = filterOf(id)?.warning;
  const a = w && answerOf(r, w.id);
  return a?.answer === 'yes' ? a : undefined;
};

/**
 * In the copied report the justification is shown for filters when the answer is "no", for the others when
 * "yes", always for the red flags and the unique fit. In the panel every line has it behind a collapsed <details>.
 */
function showsJustification(id: QuestionId, a: Answer): boolean {
  if (id === RED_FLAGS_ID() || id === UNIQUE_ID()) return true;
  if (id === TEMPLATE_ID()) return a.answer !== 'no';
  return filterOf(id) ? a.answer === 'no' : a.answer === 'yes';
}

/** A note after a line's answer, the same in the panel and the copied report: its warning's mark ("нужен PT"). */
export const lineMark = (r: AnalysisResult, id: QuestionId): string | undefined => (warningOf(r, id) ? say(filterOf(id)!.warning!.mark) : undefined);

/**
 * The red flags only when the role is not mine, a filter failed, a warning said yes or the pay is low; the unique fit only
 * when there is something special and the role is mine; a pay only when the vacancy states it; lines of the configuration only.
 */
export function visibleQuestions(r: AnalysisResult): QuestionId[] {
  const notMine = failedFilters(r).length > 0;
  return lineIds().filter((id) => {
    const a = answerOf(r, id);
    if (!a) return false; // the pay when it is not stated
    if (id === RED_FLAGS_ID()) return notMine || warned(r) || lowPay(r);
    if (id === UNIQUE_ID()) return !notMine && a.answer === 'yes';
    return true;
  });
}

/** The word shown in bold: Да/Нет (Yes/No), the template's name for the choice of the resume, none for the red flags and the unique fit. */
export function answerWord(id: QuestionId, a: Answer): string {
  if (id === TEMPLATE_ID()) return templateLabel(templateOfAnswer(a));
  if (id === RED_FLAGS_ID() || id === UNIQUE_ID()) return '';
  return a.answer === 'yes' ? tr('Да', 'Yes') : tr('Нет', 'No');
}

/** Details open by default when the model is unsure, so the user checks it by eye. */
export const LOW_CONFIDENCE = 70;

/** A template's id (ResumeTemplate.id), or not_mine. */
export type Template = string;
export type CvTemplate = string;

/** The overall score's colour: the ring in the panel, the mark on a card of LinkedIn's search. */
export const scoreTone = (value: number) => (value >= 60 ? 'yes' : value >= 40 ? 'maybe' : 'no');

/** The filter whose "no" means the job is not mine at all (q1) said no. */
export const notMineAtAll = (r: AnalysisResult): boolean => {
  const id = notMineId();
  return !!id && r.answers[id]?.answer === 'no';
};

export function pickTemplate(r: AnalysisResult): Template {
  if (notMineAtAll(r)) return 'not_mine';
  return cvTemplate(r);
}

/** The template an answer to the choice names: with two "yes" = the first; with more, its id. */
function templateOfAnswer(a: Answer | undefined): CvTemplate {
  const ts = config().templates;
  if (a?.answer === 'no' && ts.length > 1) return ts[1]!.id;
  return ts.find((t) => t.id === a?.answer)?.id ?? ts[0]!.id;
}

/** The master resume's folder in masterCV of a template (one folder per template: both files may have one name). */
export const masterFolder = (t: CvTemplate): string => config().templates.find((x) => x.id === t)?.folder ?? t;

/**
 * The template of a master named by its path in masterCV ("Director/CV_X.docx"); a bare name of an older application or a
 * copy: "PMO" in it means the second template (the old flat layout), else the first.
 */
export const templateOfFile = (name: string): CvTemplate => {
  const ts = config().templates;
  const parts = name.split(/[\\/]/);
  if (parts.length > 1) {
    const folder = parts.at(-2)!.toLowerCase();
    return ts.find((t) => t.folder.toLowerCase() === folder)?.id ?? ts[0]!.id;
  }
  return /pmo/i.test(name) && ts[1] ? ts[1].id : ts[0]!.id;
};

/** An application's template: its master (or, of an older one, its copy) decides; `fallback` when it has neither. */
export const appTemplate = <T>(app: { masterFile?: string; cvFile?: string } | null | undefined, fallback: T): CvTemplate | T =>
  app?.masterFile || app?.cvFile ? templateOfFile((app.masterFile || app.cvFile)!) : fallback;

/** Which master resume to start from, even when the role is not mine. */
export function cvTemplate(r: AnalysisResult): CvTemplate {
  return templateOfAnswer(answerOf(r, TEMPLATE_ID()));
}

/** The other templates, for "take another" (⇄). */

export const templateLabel = (t: Template): string =>
  t === 'not_mine' ? tr('не моя', 'not mine') : (config().templates.find((x) => x.id === t)?.label ?? t);

/** "Не пройдены фильтры: 2, 3": the report and the panel's banner. */
export const failedText = (failed: QuestionId[]): string => `${tr('Не пройдены фильтры', 'Failed filters')}: ${failed.map(lineNumber).join(', ')}`;

/** The filters that fail the vacancy and said no. */
export function failedFilters(r: Pick<Verdicts, 'answers'>): QuestionId[] {
  return config().filters.filter((f) => (f.fails || f.notMine) && r.answers[f.id]?.answer === 'no').map((f) => f.id);
}

// The model returns the answers as a list of one object shape: ten copies of the object (q1..q10 as
// properties) compiled into a grammar too large for the API's structured outputs ("The compiled grammar
// is too large"). answersFromList turns the list back into AnalysisResult['answers'].
const answerSchema = () => {
  const ts = config().templates;
  return {
    type: 'object',
    // The model writes the properties in this order: the reasoning first, so that the answer follows it (with the answer
    // first it said "the pay reaches the minimum" under a "no").
    properties: {
      id: { type: 'string', enum: modelIds() },
      quotes: { type: 'array', items: { type: 'string' }, description: 'Exact quotes from the vacancy text' },
      justification: { type: 'string', description: 'Short justification in the output language stated in the instructions' },
      // More than two master resumes: the choice is answered with the template's id.
      answer: { type: 'string', enum: ['yes', 'no', ...(ts.length > 2 ? ts.map((x) => x.id) : [])], description: 'The answer the justification leads to' },
      confidence: { type: 'integer', description: 'Probability in percent (0 to 100) that the answer is correct' },
    },
    required: ['id', 'answer', 'confidence', 'justification', 'quotes'],
    additionalProperties: false,
  };
};

/** The model's answer: as AnalysisResult, but answers as a list (see answerSchema). */
export type ModelResult = Omit<AnalysisResult, 'answers'> & { answers: (Answer & { id: QuestionId })[] };

/**
 * The list back into answers. A question answered twice keeps its first answer, with a warning; a placeholder (confidence 0,
 * no justification) gives way to a real answer after it.
 * A missing question is an error: a guessed answer would decide the filters or the template (q1 "no" =
 * not mine) and be served from cache on every repeat.
 */
export function answersFromList(m: ModelResult, c = config()): { result: AnalysisResult; warnings: string[] } {
  const got: Record<QuestionId, Answer> = {};
  const warnings: string[] = [];
  const placeholder = (x: Answer) => !x.justification.trim() && !x.confidence;
  for (const { id, ...a } of m.answers) {
    if (got[id] && placeholder(got[id]) && !placeholder(a)) got[id] = a;
    else if (got[id]) warnings.push(tr(`Модель ответила на вопрос ${id} дважды, взят первый ответ.`, `The model answered question ${id} twice; the first answer is kept.`));
    else got[id] = a;
  }
  const optional = optionalIds(c);
  const missing = modelIds(c).filter((id) => !got[id] && !optional.includes(id));
  if (missing.length) throw new Error(tr(`Модель не ответила на вопросы: ${missing.join(', ')}. Проанализируйте заново.`, `The model did not answer questions ${missing.join(', ')}. Analyse again.`));
  // A pay's line only when the vacancy states the pay: otherwise it is not shown and decides nothing.
  // One master resume: not asked, its line is always it.
  if (c.templates.length === 1) got[c.templateQuestion.id] = { answer: 'yes', confidence: 100, justification: '', quotes: [] };
  for (const f of c.filters.filter((x) => x.pay)) {
    const { stated, far } = payIds(f.id);
    if (got[stated]?.answer !== 'yes') {
      delete got[f.id];
      delete got[far];
    }
    delete got[stated];
  }
  return { result: { ...m, answers: got }, warnings };
}

/** The schema of the structured output, for the questions of the configuration in effect. */
export const resultSchema = () => ({
  ...RESULT_SCHEMA_BASE,
  properties: {
    ...RESULT_SCHEMA_BASE.properties,
    answers: { type: 'array', items: answerSchema(), description: `One entry per question id (${modelIds().join(', ')}), each id once` },
  },
});

const RESULT_SCHEMA_BASE = {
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
          subject: { type: 'string', description: 'The subject line the vacancy asks for in the e-mail to this address; empty when it asks for none' },
        },
        required: ['kind', 'value', 'purpose', 'quote', 'subject'],
        additionalProperties: false,
      },
    },
    keywords: { type: 'array', items: { type: 'string' }, description: 'Step A: ATS keywords from the vacancy text' },
    looking_for: { type: 'string', description: 'Step B: plain English text starting with "The company is looking for a" (or "an")' },
    position_section: {
      type: 'object',
      description: 'Step E: the specific keywords the resume lacks',
      properties: {
        missing: { type: 'array', items: { type: 'string' }, description: 'Step A keywords, copied as written: specific to this vacancy and in the resume in no form; all of them' },
        why: { type: 'string', description: 'In the output language: one short sentence, what the resume lacks most, or that it lacks nothing specific' },
      },
      required: ['missing', 'why'],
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
    direct_message: { type: 'string', description: 'Step F: the message to the author of a LinkedIn post that names no way to apply, under 280 characters; else empty' },
    highlights: {
      type: 'array',
      description: 'Step G: the phrases of the resume to make bold: only what sets this vacancy apart from others of the same role, the most important first, mostly 3 to 6, 10 at most',
      items: {
        type: 'object',
        properties: {
          quality: { type: 'string', description: 'In the output language, 2 to 5 words: what this vacancy asks for, and most of the same role do not, that the phrase shows' },
          phrase: { type: 'string', description: 'Copied from the resume character for character' },
        },
        required: ['quality', 'phrase'],
        additionalProperties: false,
      },
    },
  },
  required: ['vacancy', 'answers', 'contacts', 'keywords', 'looking_for', 'position_section', 'score', 'reply', 'direct_message', 'highlights'],
  additionalProperties: false,
};

const B_PREFIX = 'The company is looking for a';

/** Acronyms read as words, by their sound; the others letter by letter ("an SAP", "a UX"). */
const SAID_AS_WORD = /^(?:RAG|LIMS|SOC|SAF|SAAS|LEAN|LEAD|HEAD|SCRUM|REST|NODE|SALES|FULL|LATAM)/;

/** "a" or "an" before this word. */
export function article(next: string): 'a' | 'an' {
  const w = next.replace(/^[^\p{L}\p{N}]+/u, '');
  const letters = /^(?:[A-Z]{2,5}(?![A-Z])|[A-Z][&/.][A-Z\d])/.test(w) && !SAID_AS_WORD.test(w);
  const an = letters ? /^[AEFHILMNORSX]/.test(w) : /^(?:[aeiou]|8|1[18]\b|hour|honest)/i.test(w) && !/^(?:eu(?!\b)|uni|ukr|us[ae]|util|one\b|once)/i.test(w);
  return an ? 'an' : 'a';
}

/** A message template's "a {position}" with the article the title needs. */
export const withArticle = (template: string, title: string) => template.replace(/\ban? (?=\{position\})/g, () => `${article(title)} `);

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
  t = t.trim();
  // The model keeps to "a" ("a AI Lead", "a an Engineering Manager").
  return t.replace(/^(The company is looking for )an?\s+(?:an?\s+)?(?=(\S+))/, (_, start: string, next: string) => `${start}${article(next)} `);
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

/**
 * The cap 25 is for a pay far below the minimum with a strength found; the model at times takes any strength for it (seven
 * analyses by 2026-12-24: "= 70", "cap 25: AI matches", "= 25"). With no such pay, no failed filter and no blocker among the
 * points it is dropped, and the value is what the steps before it come to. Only as the last step before the total.
 */
export function withoutUnfoundedCap(r: AnalysisResult): AnalysisResult {
  const steps = r.score?.calculation ?? [];
  if (r.score?.value !== 25 || !/^\W*(cap|limit|кап|ограничение|потолок|предел)\W*25(?!\d)/i.test(steps.at(-2) ?? '')) return r;
  if (failedFilters(r).length || filterIds().some((id) => farLowPay(r, id)) || r.score.points?.some((p) => p.tone === 'blocker')) return r;
  const before = steps.slice(0, -2);
  const total = (s = '') => /^\s*=\s*(\d+)\s*$/.exec(s)?.[1];
  const known = total(before.at(-1));
  // No total before the cap: the start (its first number) and each change with its sign.
  const start = /\d+/.exec(before[0] ?? '')?.[0];
  const changes = before.slice(1).map((s) => /^\s*([+−–-])\s*(\d+)/.exec(s));
  if (!known && (!start || changes.some((c) => !c))) return r;
  const value = clampPct(known ? Number(known) : changes.reduce((n, c) => n + (c![1] === '+' ? 1 : -1) * Number(c![2]), Number(start)));
  return { ...r, score: { ...r.score, value, calculation: known ? before : [...before, `= ${value}`] } };
}

/**
 * The caps of a failed filter, which the model at times forgets (29 of 348 analyses with one, 2026-12-17 to 28; the user's decision,
 * 2026-12-28): 15 when it is sure of the location's no (q2, 90 or more), 30 for any other filter failed.
 */
export function withFilterCap(r: AnalysisResult): AnalysisResult {
  const failed = failedFilters(r);
  if (!r.score || !failed.length) return r;
  const far = failed.includes('q2') && clampPct(r.answers.q2!.confidence) >= 90;
  const cap = far ? 15 : 30;
  if (r.score.value <= cap) return r;
  const why = (far ? ['q2'] : failed).map((id) => q(shortLabel(id))).join(', ');
  const step = tr(`потолок ${cap}: ${far ? 'уверенное ' : ''}${q('Нет')} в ${why}`, `cap ${cap}: ${far ? 'a sure ' : ''}${q('No')} to ${why}`);
  return { ...r, score: { ...r.score, value: cap, calculation: [...(r.score.calculation ?? []), step, `= ${cap}`] } };
}

export function postProcess(raw: AnalysisResult, warnings: string[] = []): PostProcessed {
  const looking_for = cleanLookingFor(raw.looking_for);
  if (!looking_for.startsWith(B_PREFIX)) warnings.push(tr(`Текст не начинается с ${q(B_PREFIX)}.`, `The text does not start with ${q(B_PREFIX)}.`));
  const missing = missingKeywords(looking_for, raw.keywords);
  if (missing.length) warnings.push(tr(`В текст не вошли ключевые слова: ${missing.join(', ')}`, `Keywords missing from the text: ${missing.join(', ')}`));
  const result = withFilterCap(withoutUnfoundedCap({ ...raw, looking_for }));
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
  for (const id of visibleQuestions(r)) lines.push(renderLine(id, answerOf(r, id)!, lineMark(r, id)));
  lines.push('', r.looking_for);
  return lines.join('\n');
}

/** `mark`: a note right after the percent, before the justification (line 3: "нужен PT"). */
export function renderLine(id: QuestionId, a: Answer, mark?: string): string {
  const word = answerWord(id, a);
  let line = `${lineNumber(id)}. ${question(id)}${word ? ` **${word}**` : ''} — ${clampPct(a.confidence)}%${mark ? ` (${mark})` : ''}`;
  const why = showsJustification(id, a) && justificationText(a, id);
  if (why) line += `: ${why}`;
  return line;
}

/** The red flags and the unique fit are bullet lists (at most 5 items); other questions are a sentence plus quotes. */
export function justificationPoints(id: QuestionId, a: Answer): string[] | null {
  if (id !== RED_FLAGS_ID() && id !== UNIQUE_ID()) return null;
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

/**
 * The unique fit is shown only when something is strongly mine, so it opens right away; so does a filter answered "no" (the
 * user's decision, 2026-12-10), but the not-mine one (q1), whose justification the red banner already shows; others open when
 * unsure, but the strengths: they raise the overall score but decide nothing, so their line stays closed (the user, 2026-12-08).
 */
export function opensByDefault(id: QuestionId, a: Answer): boolean {
  const f = filterOf(id);
  if (id === UNIQUE_ID() || (f && !f.notMine && a.answer === 'no')) return true;
  return !strengthIds().includes(id) && clampPct(a.confidence) < LOW_CONFIDENCE;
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
