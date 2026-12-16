// The vacancy's id as the address gives it, shown beside the vacancy with «Неверно» (the user's decision, 2026-12-16): the
// model, given only this page (its address and its text, CLAUDE.md), says where the id is, and proposes a rule for the site
// when the default one reads it wrong. The user adds the rule to the configuration's `urlRules` (docs/vacancies.md).
import { type Lang, tr } from './i18n.ts';
import { type UrlRule, canonicalUrl, hostOf, namesOneJob } from './urls.ts';

/** The vacancy's id as shown (its key without the scheme), null when the address is a list's. */
export function vacancyIdOf(url: string): string | null {
  if (!namesOneJob(url)) return null;
  return canonicalUrl(url).replace(/^https?:\/\//, '');
}

export interface UrlIdAnswer {
  /** The page shows one vacancy (not a list of them). */
  one_vacancy: boolean;
  /** Where the vacancy's id is in the address. */
  where: 'whole_path' | 'param' | 'path_part' | 'none';
  /** The parameter's name ('param'), else ''. */
  param: string;
  /** The path part (from 1) the id ends at ('path_part'), else 0. */
  part: number;
  /** The id as written in the address, '' for a list. */
  id: string;
  /** The default rule reads this site's addresses wrong, so a rule for the site is needed. */
  rule_needed: boolean;
  /** A regular expression the paths of such addresses on this site match ('' for every path of the site). */
  path_pattern: string;
  /** Why, in a sentence, in the output language. */
  why: string;
}

/** With what the call cost (null: the model's price is unknown). */
export type UrlIdReply = UrlIdAnswer & { costUsd: number | null };

export const URL_ID_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['one_vacancy', 'where', 'param', 'part', 'id', 'rule_needed', 'path_pattern', 'why'],
  properties: {
    one_vacancy: { type: 'boolean' },
    where: { type: 'string', enum: ['whole_path', 'param', 'path_part', 'none'] },
    param: { type: 'string' },
    part: { type: 'integer' },
    id: { type: 'string' },
    rule_needed: { type: 'boolean' },
    path_pattern: { type: 'string' },
    why: { type: 'string' },
  },
};

const SYSTEM = `You read the address of a job page and the page's text, and say how the address identifies the vacancy. The tool that asks keys each vacancy by its address: by default the whole address without its query parameters is the vacancy's id (parameters whose name ends in "id", like jobId or gh_jid, are kept), and an address is a list of vacancies only when it is a site's root or its last path part is a word like careers, jobs, vacancies, search. The user said this default is wrong here.

Answer:
- one_vacancy: whether the page shows one vacancy (its description), not a list or a search of several.
- where: where this vacancy's id is in the address: whole_path (the path without parameters, as the default), param (a query parameter: give its name in param), path_part (the path up to a part: give that part's number, from 1, in part; the parts after it, like a title, may change), none (a list, or the address holds no id).
- id: the id as written in the address ('' for none).
- rule_needed: true only when the default reads this site's addresses wrong: a list it takes for a vacancy, an id in a parameter it drops, or a changing title after the id.
- path_pattern: a JavaScript regular expression (case ignored) matching the paths of this site's addresses of the same kind (a list's, or a vacancy's with its id where you said), without the domain and parameters; '' for every path of the site. Keep it general: not this vacancy's id, title or number.
- why: one sentence, in the output language.
Use only the address and the page given.`;

export function urlIdPrompt(url: string, text: string, lang: Lang): { system: string; user: string } {
  const language = lang === 'en' ? 'English' : 'Russian';
  return {
    system: `${SYSTEM}\nOutput language: ${language}.`,
    // The text is enough to tell one vacancy from a list: its start, not a whole long page.
    user: `<address>${url}</address>\n<page_text>\n${text.slice(0, 20_000)}\n</page_text>`,
  };
}

/** The rule the answer proposes for the site, or null when the default is right (nothing to add). */
export function ruleOf(a: UrlIdAnswer, url: string): UrlRule | null {
  const host = hostOf(url);
  if (!a.rule_needed || !host) return null;
  const path = a.path_pattern.trim() || undefined;
  const base = { host, ...(path && { path }), note: a.why };
  if (!a.one_vacancy || a.where === 'none') return { ...base, kind: 'list' };
  if (a.where === 'param' && a.param.trim()) return { ...base, kind: 'idParam', param: a.param.trim() };
  if (a.where === 'path_part' && a.part > 0) return { ...base, kind: 'idPath', part: a.part };
  return null;
}

/** The rule in words, for the user to confirm. */
export function ruleText(r: UrlRule): string {
  const where = r.path ? tr(`адреса ${r.host}, путь которых подходит под ${r.path}`, `addresses of ${r.host} whose path matches ${r.path}`) : tr(`все адреса ${r.host}`, `every address of ${r.host}`);
  return r.kind === 'list'
    ? tr(`${where} — список, не вакансия`, `${where}: a list, not a vacancy`)
    : r.kind === 'idParam'
      ? tr(`${where}: вакансию называет параметр ${r.param}`, `${where}: the parameter ${r.param} names the vacancy`)
      : tr(`${where}: вакансию называют первые ${r.part} частей пути`, `${where}: the first ${r.part} parts of the path name the vacancy`);
}
