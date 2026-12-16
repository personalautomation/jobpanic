// The vacancy's id as the address gives it, shown beside the vacancy with «Неверно» (the user's decision, 2026-12-16): the
// model, given only this page (its address and its text, CLAUDE.md), says where the id is and whether the default reads it
// wrong; the rule's scope is the code's (the user's decision, 2026-12-16): this page's exact host, and its very path (a list,
// one vacancy) or its first path part (where the id is). The user adds the rule to the configuration's `urlRules`
// (docs/vacancies.md).
import { type Lang, tr } from './i18n.ts';
import { config } from './config.ts';
import { type UrlRule, canonicalUrl, firstPart, hostOf, isLinkedIn, namesOneJob, paramOf, pathOf, sharedAtsHost } from './urls.ts';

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
  /** The default rule reads this address wrong, so a rule is needed. */
  rule_needed: boolean;
  /** Why, in a sentence, in the output language. */
  why: string;
}

/** With what the call cost (null: the model's price is unknown). */
export type UrlIdReply = UrlIdAnswer & { costUsd: number | null };

export const URL_ID_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['one_vacancy', 'where', 'param', 'part', 'id', 'rule_needed', 'why'],
  properties: {
    one_vacancy: { type: 'boolean' },
    where: { type: 'string', enum: ['whole_path', 'param', 'path_part', 'none'] },
    param: { type: 'string' },
    part: { type: 'integer' },
    id: { type: 'string' },
    rule_needed: { type: 'boolean' },
    why: { type: 'string' },
  },
};

const SYSTEM = `You read the address of a job page and the page's text, and say how the address identifies the vacancy. The tool that asks keys each vacancy by its address. By default:
- the whole address without a form's ending (/apply, /application) is the vacancy's id;
- its query parameters are kept except tracking ones (utm_*, ref, source and the like); once the path's last part starts with a long number or a UUID and an earlier part is a jobs word (jobs, careers, vacancies…), only the parameters naming the job (jobId, gh_jid and the like) are kept;
- a parameter naming the job (jobId=7) makes the address one vacancy;
- an address is a list of vacancies when it is a site's root (or a locale or an index page alone), when its last path part is a list word (careers, jobs, vacancies, vagas, search…), or when it is a company's board on an applicant tracking system (the company alone, or with a list word, maybe after a locale).
The user said this is wrong here.

Answer:
- one_vacancy: whether the page shows one vacancy (its description), not a list or a search of several.
- where: where this vacancy's id is in the address: whole_path (the path without parameters), param (a query parameter: give its name in param), path_part (the path up to a part: give that part's number, from 1, in part; the parts after it, like a title, may change), none (a list, or the address holds no id).
- id: the id as written in the address ('' for none).
- rule_needed: true only when the default reads this address wrong: a list it takes for a vacancy, a vacancy it takes for a list, an id in a parameter it drops, or a changing title after the id.
- why: one sentence, in the output language.
Use only the address and the page given.`;

export function urlIdPrompt(url: string, text: string, lang: Lang): { system: string; user: string } {
  const language = lang === 'en' ? 'English' : 'Russian';
  const host = hostOf(url);
  const own = (config().urlRules ?? []).filter((r) => r.host === host && (r.pathIs !== undefined || r.first !== undefined));
  const rules = own.length
    ? `\nThe user's rules for this site (path: for that very path; first: for the addresses whose path starts with that part):\n${own.map((r) => `- ${JSON.stringify(r.pathIs !== undefined ? { path: r.pathIs, kind: r.kind } : { first: r.first, kind: r.kind, param: r.param, part: r.part })}`).join('\n')}`
    : '';
  return {
    system: `${SYSTEM}${rules}\nOutput language: ${language}.`,
    // The text is enough to tell one vacancy from a list: its start, not a whole long page.
    user: `<address>${url}</address>\n<page_text>\n${text.slice(0, 20_000)}\n</page_text>`,
  };
}

/** The addresses whose keys are the code's (LinkedIn's jobs and posts, Gmail's threads): no rule changes them. */
export const ownKeyed = (url: string) => isLinkedIn(url) || canonicalUrl(url).startsWith('gmail:');

/** The rule the answer proposes, or null when the default is right. Its scope: this page's exact host, and its very path (a
 * list, one vacancy) or its first path part (the id in a parameter or a path part). */
export function ruleOf(a: UrlIdAnswer, url: string): UrlRule | null {
  const host = hostOf(url);
  if (!a.rule_needed || !host || ownKeyed(url)) return null;
  const u = new URL(url);
  const here = { host, pathIs: pathOf(u).toLowerCase(), note: a.why };
  const under = { host, first: firstPart(u), note: a.why };
  if (!a.one_vacancy || a.where === 'none') return { ...here, kind: 'list' };
  if (a.where === 'param' && a.param.trim()) return { ...under, kind: 'idParam', param: a.param.trim() };
  if (a.where === 'path_part' && a.part > 0) return { ...under, kind: 'idPath', part: a.part };
  if (a.where === 'whole_path') return { ...here, kind: 'job' };
  return null;
}

/** Why the proposed rule cannot be added ('' when it can): applied to this very page it must give the model's answer. */
export function ruleProblem(r: UrlRule, a: UrlIdAnswer, url: string): string {
  // On a site of many companies the first part is not always the company (a locale, "embed"): a rule would reach them all.
  if (sharedAtsHost(url)) return tr('сайт многих компаний: правило задело бы и чужие вакансии', 'a site of many companies: the rule would reach their vacancies too');
  const u = new URL(url);
  const parts = pathOf(u).split('/').filter(Boolean);
  const id = a.id.trim().toLowerCase();
  if (r.kind === 'idParam' && (!id || (paramOf(u, r.param) ?? '').toLowerCase() !== id)) return tr('параметр не даёт этот ID', 'the parameter does not give this id');
  // The last part kept is the id (or starts with it: 123-title): a part after it, a title that may change, is not kept.
  const last = r.part ? (parts[r.part - 1] ?? '').toLowerCase() : '';
  if (r.kind === 'idPath' && (!id || !last || !last.startsWith(id.split('/').pop()!))) return tr('часть пути не даёт этот ID', 'the path part does not give this id');
  return '';
}

/** The rule in words, for the user to confirm. */
export function ruleText(r: UrlRule): string {
  const where =
    r.pathIs !== undefined ? tr(`адрес ${r.host}${r.pathIs || '/'}`, `the address ${r.host}${r.pathIs || '/'}`)
    : r.first ? tr(`адреса ${r.host}/${r.first}/…`, `addresses ${r.host}/${r.first}/…`)
    : tr(`главная ${r.host}`, `the root of ${r.host}`);
  if (r.kind === 'list') return tr(`${where} — список, не вакансия`, `${where}: a list, not a vacancy`);
  if (r.kind === 'job') return tr(`${where} — одна вакансия, весь путь`, `${where}: one vacancy, the whole path`);
  if (r.kind === 'idParam') return tr(`${where}: вакансию называет параметр ${r.param}`, `${where}: the parameter ${r.param} names the vacancy`);
  return tr(`${where}: вакансию называют первые ${r.part} частей пути`, `${where}: the first ${r.part} parts of the path name the vacancy`);
}
