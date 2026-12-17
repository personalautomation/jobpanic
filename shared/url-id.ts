// The vacancy's id as the address gives it, shown beside the vacancy with «Неверно» (the user's decision, 2026-12-16): the
// model, given only this page (its address and its text, CLAUDE.md), says whether it is one vacancy and where its id is; a
// rule is proposed only when the code decides otherwise (ruleOf). Its scope is the code's (the user's decision, 2026-12-16):
// this page's host, and its very path with its hash route (a list, one vacancy) or its first path part (where the id is).
// The user adds the rule to the configuration's `urlRules` (docs/vacancies.md).
import { type Lang, tr } from './i18n.ts';
import { type UrlRule, bareHost, canonicalUrl, firstPart, hostOf, isLinkedIn, namesOneJob, paramOf, pathOf, ruleKey, rulePath, sharedAtsHost, userRules } from './urls.ts';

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
  /** Why, in a sentence, in the output language. */
  why: string;
}

/** With what the call cost (null: the model's price is unknown). */
export type UrlIdReply = UrlIdAnswer & { costUsd: number | null };

export const URL_ID_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['one_vacancy', 'where', 'param', 'part', 'id', 'why'],
  properties: {
    one_vacancy: { type: 'boolean' },
    where: { type: 'string', enum: ['whole_path', 'param', 'path_part', 'none'] },
    param: { type: 'string' },
    part: { type: 'integer' },
    id: { type: 'string' },
    why: { type: 'string' },
  },
};

const SYSTEM = `You read the address of a job page and the page's text, and say how the address identifies the vacancy. The tool that asks keys each vacancy by its address. By default:
- the whole address without a form's ending (/apply, /application) is the vacancy's id;
- its query parameters are kept except tracking ones (utm_*, ref, source and the like); once the path's last part starts with a long number or a UUID and an earlier part is a jobs word (jobs, careers, vacancies…), only the parameters naming the job (jobId, gh_jid and the like) are kept;
- a parameter naming the job (jobId=7, gh_jid, a name ending in "id") makes the address one vacancy, except a list's filter (departmentId, locationId, teamId, role and the like);
- a hash route (#/job/123) is read as the path's continuation, unless it holds only a locale, an index page or a list word (#/en, #/list);
- an address is a list of vacancies when it is a site's root (or a locale or an index page alone), when its last path part is a list word (careers, jobs, vacancies, vagas, search…) not after a long number, whatever other parameters it has (/careers?location=pt), when it is a company's board on an applicant tracking system (the company alone, or with a list word, maybe after a locale), or a Telegram feed (web.telegram.org, t.me/<channel>; a post t.me/<channel>/<n> is one vacancy).
{{disputed}}
Answer:
- one_vacancy: whether the page shows one vacancy (its description), not a list or a search of several.
- where: where this vacancy's id is in the address: whole_path (the path without parameters), param (a query parameter: give its name in param), path_part (the path up to a part: give that part's number, from 1, in part; the parts after it, like a title, may change), none (a list, or the address holds no id).
- id: the id as written in the address ('' for none).
- why: one sentence, in the output language.
Use only the address and the page given.`;

/** `disputed`: the user said «Неверно» (a collision of ids asks without it: nothing was said wrong, shared/collision.ts). */
export function urlIdPrompt(url: string, text: string, lang: Lang, disputed = true): { system: string; user: string } {
  const language = lang === 'en' ? 'English' : 'Russian';
  const own = userRules(hostOf(url));
  const rules = own.length
    ? `\nThe user's rules for this site (path: for that very path; first: for the addresses whose path starts with that part):\n${own.map((r) => `- ${JSON.stringify(r.pathIs !== undefined ? { path: r.pathIs, kind: r.kind } : { first: r.first, kind: r.kind, param: r.param, part: r.part })}`).join('\n')}`
    : '';
  return {
    system: `${SYSTEM.replace('{{disputed}}', disputed ? 'The user said this is wrong here.\n' : '')}${rules}\nOutput language: ${language}.`,
    // The text is enough to tell one vacancy from a list: its start, not a whole long page.
    user: `<address>${url}</address>\n<page_text>\n${text.slice(0, 20_000)}\n</page_text>`,
  };
}

/** One rule a scope: the same host (case and www. ignored), and the same path or first path part. */
export const sameScope = (a: UrlRule, b: UrlRule) => bareHost(a.host) === bareHost(b.host) && a.pathIs === b.pathIs && a.first === b.first;

/** The sites whose keys are the code's (LinkedIn's jobs and posts, Gmail's letters, Hirify's vacancies): no rule changes them. */
export const ownKeyed = (url: string) => isLinkedIn(url) || hostOf(url) === 'mail.google.com' || hostOf(url) === 'hirify.me';

/** The rule the answer proposes, or null when the code already reads the address so (compared with what it decides now, not
 * the model's word). Its scope: this page's exact host, and its very path (a list, one vacancy) or its first path part (the
 * id in a parameter or a path part). */
export function ruleOf(a: UrlIdAnswer, url: string): UrlRule | null {
  const host = hostOf(url);
  if (!host || ownKeyed(url)) return null;
  const u = new URL(url);
  const one = namesOneJob(url);
  const here = { host, pathIs: rulePath(u), note: a.why };
  const under = { host, first: firstPart(u), note: a.why };
  let r: UrlRule | null = null;
  if (!a.one_vacancy || a.where === 'none') r = one ? { ...here, kind: 'list' } : null;
  else if (a.where === 'whole_path') r = one ? null : { ...here, kind: 'job' };
  else if (a.where === 'param' && a.param.trim()) r = { ...under, kind: 'idParam', param: a.param.trim() };
  else if (a.where === 'path_part' && a.part > 0) r = { ...under, kind: 'idPath', part: a.part };
  // The id's place: needed only when it gives another key than the code's now.
  return r && (r.kind === 'idParam' || r.kind === 'idPath') && one && ruleKey(r, u) === canonicalUrl(url) ? null : r;
}

/** Why the proposed rule cannot be added ('' when it can): applied to this very page it must give the model's answer. */
export function ruleProblem(r: UrlRule, a: UrlIdAnswer, url: string): string {
  // On a site of many companies the first part is not always the company (a locale, "embed"): a rule would reach them all.
  if (sharedAtsHost(url)) return tr('сайт многих компаний: правило задело бы и чужие вакансии', 'a site of many companies: the rule would reach their vacancies too');
  const u = new URL(url);
  const parts = pathOf(u).split('/').filter(Boolean);
  const id = a.id.trim().toLowerCase().replace(/\/+$/, '');
  if (r.kind === 'idParam' && (!id || (paramOf(u, r.param) ?? '').toLowerCase() !== id)) return tr('параметр не даёт этот ID', 'the parameter does not give this id');
  // The last part kept is the id (or starts with it: 123-title): a part after it, a title that may change, is not kept.
  const last = r.part ? (parts[r.part - 1] ?? '').toLowerCase() : '';
  const idLast = id.split('/').pop();
  if (r.kind === 'idPath' && (!idLast || !last || !last.startsWith(idLast))) return tr('часть пути не даёт этот ID', 'the path part does not give this id');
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
