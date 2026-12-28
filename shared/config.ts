// The user's configuration (docs/config.md): the profile, the questions of the analysis, the master resumes, the Gmail
// label. Stored by the companion in <root>\config\jobpanic.json, cached in the browser; the code reads the one in effect
// through config(), set by each side when it loads (companion/src/user-config.ts, extension/lib/user-config.ts).
import { DEFAULT_CONFIG } from './default-config.ts';
import { tr } from './i18n.ts';
import type { UrlRule } from './urls.ts';

/** A text the user sees, in both interface languages. */
export interface Text {
  ru: string;
  en: string;
}
export const say = (t: Text): string => tr(t.ru, t.en);

/** One question of the analysis. `rule`: how the model answers it (English, read as part of the prompt). */
export interface Question {
  id: string;
  short: Text;
  question: Text;
  rule: string;
  /** Three ready answers of a dispute of its justification (lib/Disputable.tsx); none = the generic ones. */
  disputes?: Text[];
}

export interface Filter extends Question {
  /** Its "no" = the job is not mine at all: the red banner, no resume (q1). */
  notMine?: boolean;
  /** Its "no" fails the vacancy. */
  fails?: boolean;
  /** Its "no" is orange, not red, with this tooltip: the user may apply anyway (q2, the pay). */
  orange?: Text;
  /** A hidden question asked with it: its "yes" puts `mark` on this line, opens the red flags, fails nothing («нужен PT»). */
  warning?: { id: string; mark: Text; rule: string };
  /**
   * The pay against the minimum of the profile: shown only when the vacancy states the pay (the hidden `<id>_stated`);
   * its "no" is red when far below (`<id>_far`), and opens the red flags.
   */
  pay?: boolean;
}

/** A master resume: its folder in masterCV and the short name shown (PM, Dir). */
export interface ResumeTemplate {
  id: string;
  label: string;
  folder: string;
}

export interface UserConfig {
  version: 1;
  /** When it was last edited: the newer copy wins between the browser and the disk. */
  changedAt: string;
  /** Who the candidate is: the prompt's <candidate_profile>. */
  profile: string;
  /** Which roles are "mine": the prompt's <fit_rules>. */
  fit: string;
  filters: Filter[];
  strengths: Question[];
  /** 1…N; with one the choice is not asked. */
  templates: ResumeTemplate[];
  /** Which master resume (id q8): with two templates "yes" = the first. */
  templateQuestion: Question;
  /** q9. */
  redFlags: Question;
  /** q10. */
  uniqueFit: Question;
  /** The rules of the overall score. */
  score: string;
  /** IANA time zone of the candidate: a meeting time in a letter that names none. */
  timezone: string;
  /** The Gmail label of letters about the job search. */
  gmailLabel: string;
  /**
   * The candidate's address for applications (a Gmail alias, name+cv@…): every letter to it is about work, so the mail
   * check reads it whatever its sender and subject, and labels it. Not set: none.
   */
  workAddress?: string;
  /**
   * The candidate's own answers to the usual questions of application forms (name, contacts, address, work
   * authorization, pay, notice, demographics): the first source of the forms prepared ahead (shared/form-prep.ts).
   * Older configurations have none.
   */
  applicationFacts?: string;
  /**
   * The sites whose addresses the default rule reads wrong (a list, one vacancy, or the vacancy's id in a parameter or a path
   * part), each scoped by its host and first path part: proposed
   * by the model after «Неверно» beside the vacancy's id and added by the user (shared/urls.ts, docs/vacancies.md). Older
   * configurations have none.
   */
  urlRules?: UrlRule[];
}

let current: UserConfig = DEFAULT_CONFIG;
/** The configuration in effect. */
export const config = (): UserConfig => current;
export const setConfig = (c: UserConfig): void => {
  current = c;
};

const isText = (v: unknown): v is Text => !!v && typeof (v as Text).ru === 'string' && typeof (v as Text).en === 'string';
const isQuestion = (v: unknown): v is Question =>
  !!v && typeof (v as Question).id === 'string' && isText((v as Question).short) && isText((v as Question).question) && typeof (v as Question).rule === 'string';
// A filter's own parts the code reads (a file imported by hand may have them half).
const isFilter = (f: Filter): boolean =>
  isQuestion(f) && (f.orange === undefined || isText(f.orange)) && (f.warning === undefined || (typeof f.warning.id === 'string' && isText(f.warning.mark) && typeof f.warning.rule === 'string'));

const isUrlRule = (r: UrlRule): boolean =>
  !!r && typeof r.host === 'string' && ['list', 'job', 'idParam', 'idPath'].includes(r.kind) && (r.first === undefined || typeof r.first === 'string') && (r.pathIs === undefined || typeof r.pathIs === 'string') &&
  (r.kind !== 'idParam' || typeof r.param === 'string') && (r.kind !== 'idPath' || (Number.isInteger(r.part) && r.part! > 0));

/** Whole enough to build a prompt: anything else never replaces a good copy. */
export const isConfig = (v: unknown): v is UserConfig => {
  const c = v as UserConfig;
  return (
    !!c && c.version === 1 && typeof c.changedAt === 'string' && typeof c.profile === 'string' && typeof c.fit === 'string' &&
    Array.isArray(c.filters) && c.filters.every(isFilter) && Array.isArray(c.strengths) && c.strengths.every(isQuestion) &&
    Array.isArray(c.templates) && c.templates.length > 0 && c.templates.every((t) => typeof t?.id === 'string' && typeof t.label === 'string' && typeof t.folder === 'string') &&
    isQuestion(c.templateQuestion) && isQuestion(c.redFlags) && isQuestion(c.uniqueFit) && typeof c.score === 'string' &&
    typeof c.timezone === 'string' && typeof c.gmailLabel === 'string' && (c.workAddress === undefined || typeof c.workAddress === 'string') && (c.applicationFacts === undefined || typeof c.applicationFacts === 'string') &&
    (c.urlRules === undefined || (Array.isArray(c.urlRules) && c.urlRules.every(isUrlRule)))
  );
};

/** The newer of two copies (the disk's and the browser's); on a tie the first. */
export const newer = (a: UserConfig, b: UserConfig): UserConfig => (Date.parse(b.changedAt) > Date.parse(a.changedAt) ? b : a);

export const payIds = (id: string) => ({ stated: `${id}_stated`, far: `${id}_far` });

/**
 * The lines in their order: the number a line shows is its place here (lineNumber). The resume's line is there with one
 * template too (its link makes the resume), only not asked (modelIds).
 */
export function lineIds(c = config()): string[] {
  return [...c.filters.map((f) => f.id), ...c.strengths.map((s) => s.id), c.templateQuestion.id, c.redFlags.id, c.uniqueFit.id];
}

/**
 * A filter's questions in the order the rules list them: whether the pay is stated before its amount, the line, its
 * warning, how far below the pay is. All but the line are hidden: they only colour it.
 */
export function askedOf(f: Filter): { id: string; rule: string; hidden: boolean }[] {
  const pay = f.pay ? payIds(f.id) : undefined;
  return [
    ...(pay ? [{ id: pay.stated, rule: PAY_STATED, hidden: true }] : []),
    { id: f.id, rule: f.rule, hidden: false },
    ...(f.warning ? [{ id: f.warning.id, rule: f.warning.rule, hidden: true }] : []),
    ...(pay ? [{ id: pay.far, rule: payFar(f.id), hidden: true }] : []),
  ];
}

/** What the model answers: the lines and the hidden questions (the resume's line only when there is a choice). */
export const modelIds = (c = config()): string[] => [
  ...c.filters.flatMap((f) => askedOf(f).map((q) => q.id)),
  ...c.strengths.map((s) => s.id),
  ...(c.templates.length > 1 ? [c.templateQuestion.id] : []),
  c.redFlags.id,
  c.uniqueFit.id,
];

/** Asked later than the others: an older raw answer without them is still read (a pay's line too). */
export const optionalIds = (c = config()): string[] =>
  c.filters.flatMap((f) => askedOf(f).filter((q) => q.hidden || f.pay).map((q) => q.id));

/** The question of an id, of any group. */
export const questionOf = (id: string, c = config()): Question | undefined =>
  [...c.filters, ...c.strengths, c.templateQuestion, c.redFlags, c.uniqueFit].find((x) => x.id === id);
export const filterOf = (id: string, c = config()): Filter | undefined => c.filters.find((f) => f.id === id);
/** The filter whose "no" means the job is not mine at all (q1). */
export const notMineId = (c = config()): string | undefined => c.filters.find((f) => f.notMine)?.id;

// The pay's hidden questions: the same for everybody.
const PAY_STATED = `Does the vacancy state the pay as an amount or a range (a salary, a daily or hourly rate)? "Competitive
  salary", "attractive package" or a bonus alone are no amount: answer no. Quote the amount.`;
const payFar = (id: string) => `Is the stated pay far below the minimum: the top of the range, converted as in ${id}, under three quarters of the
  minimum? Not shown, it only colours ${id}. When the pay is not stated, reaches the minimum or has only its floor stated ("from X", its top unknown), the answer is no. Answer it once.`;

const item = (id: string, rule: string) => `- ${id} ${rule.trim()}`;

/** The choice of the master resume: one question for two templates, the template's id for more, none for one. */
function templateSection(c: UserConfig): string {
  if (c.templates.length < 2) return '';
  const q = c.templateQuestion;
  const rule = c.templates.length === 2 ? q.rule : `${q.rule.trim()}\n  Answer with the id of the template: ${c.templates.map((t) => `${t.id} (${t.label})`).join(', ')}.`;
  return `Template:\n${item(q.id, rule)}\n`;
}

/** Which <resume> block (by its folder) the answer of the template question picks: rules/ats-text.md {{template_pick}}. */
export function templatePick(c = config()): string {
  const [a, b] = c.templates;
  const id = c.templateQuestion.id;
  if (!b) return `the master resume (the resume block template="${a!.folder}")`;
  if (c.templates.length === 2) return `the master resume that ${id} picks: the resume\nblock template="${a!.folder}" when ${id} is yes, template="${b.folder}" when ${id} is no`;
  return `the master resume that ${id} picks: the resume block of the template it names (${c.templates.map((t) => `${t.id}: template="${t.folder}"`).join(', ')})`;
}

/**
 * rules/questions.md with the questions of the configuration in its places: {{filters}}, {{strengths}}, {{template}},
 * {{red_flags}}, {{red_flags_ids}}, {{score}}.
 */
export function renderQuestionRules(template: string, c = config()): string {
  const filters = c.filters.flatMap((f) => askedOf(f).map((q) => item(q.id, q.rule)));
  const parts: Record<string, string> = {
    filters: filters.join('\n'),
    strengths: c.strengths.map((s) => item(s.id, s.rule)).join('\n'),
    template: templateSection(c),
    red_flags: [item(c.redFlags.id, c.redFlags.rule), item(c.uniqueFit.id, c.uniqueFit.rule)].join('\n'),
    red_flags_ids: `${c.redFlags.id} and ${c.uniqueFit.id}`,
    score: c.score.trim(),
  };
  return template.replace(/\{\{(\w+)\}\}/g, (all, k: string) => parts[k] ?? all);
}

/** Every id the configuration uses (the lines, the hidden questions, the resume's choice): they name answers. */
const allIds = (c: UserConfig): string[] => [
  ...c.filters.flatMap((f) => askedOf(f).map((q) => q.id)),
  ...c.strengths.map((s) => s.id),
  c.templateQuestion.id,
  c.redFlags.id,
  c.uniqueFit.id,
];
/** What keeps an edited configuration from being saved; empty when it can be. Named as the editor shows them. */
export function configProblems(c: UserConfig): string[] {
  const p: string[] = [];
  const questions = [...c.filters, ...c.strengths, c.templateQuestion, c.redFlags, c.uniqueFit];
  const name = (q: Question) => `«${say(q.short).trim() || q.id}»`;
  // Ids are made by the code (freeId); two alike come only from a file edited by hand: fixed there.
  const ids = allIds(c);
  for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i)))
    p.push(tr(`Два вопроса с одним id «${id}» (${questions.filter((q) => q.id === id).map(name).join(', ')}): исправьте файл и загрузите его снова.`, `Two questions share the id “${id}” (${questions.filter((q) => q.id === id).map(name).join(', ')}): fix the file and import it again.`));
  for (const q of questions.filter((x) => x !== c.templateQuestion || c.templates.length > 1)) {
    if (!q.rule.trim()) p.push(tr(`У вопроса ${name(q)} нет правила для модели.`, `The question ${name(q)} has no rule for the model.`));
    if (!q.short.ru.trim() || !q.short.en.trim() || !q.question.ru.trim() || !q.question.en.trim())
      p.push(tr(`У вопроса ${name(q)} не заполнено название или формулировка (нужны обе на двух языках).`, `The question ${name(q)} lacks its name or wording (both are needed in both languages).`));
  }
  for (const f of c.filters) if (f.warning && !f.warning.rule.trim()) p.push(tr(`У предупреждения фильтра ${name(f)} нет правила.`, `The warning of the filter ${name(f)} has no rule.`));
  if (c.filters.filter((f) => f.notMine).length > 1) p.push(tr('«Совсем не моя» может быть только у одного фильтра.', '“Not mine at all” can be set on one filter only.'));
  if (new Set(c.templates.map((t) => t.id)).size !== c.templates.length) p.push(tr('У двух шаблонов один id: исправьте файл и загрузите его снова.', 'Two templates share an id: fix the file and import it again.'));
  c.templates.forEach((t, i) => {
    if (!t.label.trim() || !t.folder.trim()) p.push(tr(`У шаблона ${i + 1} нет названия или папки.`, `Template ${i + 1} has no label or folder.`));
  });
  if (!c.profile.trim()) p.push(tr('Профиль пуст: модели не с чем сравнивать вакансию.', 'The profile is empty: the model has nothing to compare the vacancy with.'));
  if (!c.gmailLabel.trim()) p.push(tr('Не задан ярлык Gmail.', 'The Gmail label is not set.'));
  return p;
}

/**
 * An id for a new question or template: never one a deleted question had, whose answers older analyses still keep (the
 * time it was made, with the prefix). Not shown: a line shows its number.
 */
export function freeId(c: UserConfig, prefix: string): string {
  const ids = new Set([...allIds(c), ...c.templates.map((t) => t.id)]);
  const base = `${prefix}${Date.now().toString(36)}`;
  let id = base;
  for (let n = 1; ids.has(id); n++) id = `${base}_${n}`;
  return id;
}
