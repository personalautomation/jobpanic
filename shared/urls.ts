// URL helpers shared by the companion and the extension.
import { config } from './config.ts';
import { isGmail } from './mail.ts';

const TRACKING = new Set([
  'ref', 'refid', 'referrer', 'src', 'trk', 'trkinfo', 'from', 'tk', 'gh_src', 'fbclid', 'gclid', 'msclkid', 'mc_cid',
  'mc_eid', '_hsenc', '_hsmi', 'hsctatracking', 'campaign', 'medium', 'origin', 'eid', 'ebp', 'pagenum',
  'sort', 'lang', 'locale', 'hl', 'tab', 'feedid', 'lever-origin', 'iis', 'iisn',
  'li_fat_id', 'lipi', 'licu', 'lici', 'midtoken', 'midsig', 'trkemail', 'otptoken', 'trackingid', // added by LinkedIn
]);
/** Parameters that name the job itself, always kept: any ...id (positionId, gh_jid), jk, token, currentJob, jobSeqNo, sourceJobKey. */
const JOB_PARAM = /id$|^(?:jk|token)$|(?:job|vacancy|posting|opening|req|requisition|offer|advert|role)(?:[_-]?(?:no|nr|num|number|code|key|ref|seq[_-]?no))?$/;
/** Parameters that filter a list (?departmentId=5, ?locationId=3, ?role=engineering): named like a job's, but a list's page
 * with one stays a list (namesOneJob); the key still keeps them. */
const FILTER_PARAM = /^(?:location|department|dept|team|office|category|country|city|region|area|function|division|role)(?:[_-]?ids?)?$/;
/** A guess that this is where the visitor came from, by the name: sl_source, appsource, sourceType, igbTracker (but not resource). */
const TRACKING_NAME = /(?<!re)source|track(?:er|ing)/;
/** The same by the whole value: LinkedIn, www.linkedin.com, LinkedIn Job Board (but not "LinkedIn Ads Specialist"). */
const JOB_SITE_VALUE = /^(?:www\.)?(?:linkedin|indeed|glassdoor|wellfound|welcometothejungle)(?:\.[a-z]{2,3}){0,2}(?:[\s_-]*(?:jobs?|boards?|postings?))*$/i;
/** A path part that says the id after it is a job's: jobs, job-ads, job_posts, JobDetail, externaljobs, vacancies, careers. */
const JOB_PART = /^(?:(?:external|internal)?jobs?(?:[_-]?(?:ads?|posts?|postings?|details?|offers?|openings?))?|vacanc(?:y|ies)|(?:open[_-]?)?positions?|openings?|postings?|requisitions?|careers?|opportunit(?:y|ies))$/i;
/** A page's extension, which says nothing of the job: "pm-25557.aspx" is "pm-25557". */
export const PAGE_EXT = /\.(?:aspx?|html?|php)$/i;
/** A path part that starts with a number of 5 digits or more, or with a UUID: 1484063, 1484063-project-manager. */
const ID_PART = /^(?:\d{5,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:-|$)/i;

/**
 * The parameters that tell one job from another, as a sorted and encoded "?a=1&b=2" (or ''). Careful on
 * purpose: a parameter kept for nothing costs little (a repeat is also found by its text), but one dropped
 * wrongly makes two jobs one, and shows the analysis of another job. In this order: TRACKING and utm_* are
 * dropped, JOB_PARAM is kept, the guesses (TRACKING_NAME, JOB_SITE_VALUE) are dropped, and the rest is kept
 * unless the path already names the job: its last part is an ID_PART and an earlier one is a JOB_PART.
 */
function jobParams(path: string, query: string): string {
  const parts = path.replace(/\/+$/, '').split('/');
  const idInPath = ID_PART.test(parts.pop() ?? '') && parts.some((p) => JOB_PART.test(p));
  const keep = [...new URLSearchParams(query)]
    // Real links have "Source " with a space, "&amp;utm_source=", and a second "?": gh_jid=123?utm_source=x
    // (with "&" after it, it is a whole link in the value, which may name the job).
    .map(([k, v]) => [k.toLowerCase().trim().replace(/^amp;/, ''), v.replace(/\?(?:utm_\w+|gh_src|source|src|ref)=[^&]*$/i, '').trim()] as const)
    .filter(([k, v]) => !TRACKING.has(k) && !k.startsWith('utm_')
      && (JOB_PARAM.test(k) || (!TRACKING_NAME.test(k) && !JOB_SITE_VALUE.test(v) && !idInPath)))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
  return keep.length ? '?' + keep.join('&') : '';
}

const POST = /^\/(?:posts|feed\/update)\//;

/**
 * A LinkedIn post may offer several roles (the user's decision, 2026-12-04): the address of an analysis made from one
 * names the role too, `#role=<the position the analysis named, else its title>`, so two roles of one post are two vacancies, and two
 * analyses of one role are one, whatever part of the post was selected. Other addresses stay as they are.
 */
export function withRole(url: string, vacancy: { title: string; position?: string }): string {
  try {
    const u = new URL(url);
    const slug = (vacancy.position || vacancy.title).toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
    // Always the role this analysis named: the link of another role of the post may be the address it was made on.
    if (!u.hostname.endsWith('linkedin.com') || !POST.test(u.pathname) || !slug) return url;
    u.hash = `role=${slug}`;
    return u.href;
  } catch {
    return url;
  }
}

/** Two addresses of one vacancy: the same canonical key, or, without a key (a list's), the very same address. */
export const sameLink = (a: string, b: string) => {
  if (a === b) return true;
  const key = canonicalUrl(b);
  return !!key && canonicalUrl(a) === key;
};

/** The link as sent to people (in the application's message or letter): without the role marker. */
export const withoutRole = (url: string) => (/^https:\/\/(?:[\w-]+\.)*linkedin\.com\/(?:posts|feed\/update)\//.test(url) ? url.replace(/#role=[^#]*$/, '') : url);

/** `read` of an address, once an address while the user's rules stay the same: it costs regular expressions, and the dashboard,
 * the marks and the repeats ask for the same few thousand again and again. */
function onceByRules(read: (url: string) => string): (url: string) => string {
  const known = new Map<string, string>();
  let rules: UrlRule[] | undefined;
  let made = '';
  return (url) => {
    const now = config().urlRules;
    if (now !== rules) {
      const text = JSON.stringify(now ?? []); // the configuration read again is another object, mostly with the same rules
      if (text !== made) known.clear();
      made = text;
      rules = now;
    }
    let key = known.get(url);
    if (key === undefined) {
      if (known.size > 20_000) known.clear();
      known.set(url, (key = read(url)));
    }
    return key;
  };
}

/**
 * LinkedIn job id when present (search view and job page agree); elsewhere origin + path + the query
 * parameters that identify the job (see jobParams). Its own result gives itself: saved keys, which older
 * rules may have made, are compared by the current ones.
 */
export const canonicalUrl = onceByRules((url) => {
  if (url.startsWith('linkedin:') || url.startsWith('gmail:')) return url;
  try {
    const u = new URL(url);
    // A letter offering a job (the queue of the Hirify window, the user's decision 2026-12-07): its thread is the vacancy.
    if (u.hostname === 'mail.google.com') {
      const thread = u.hash.match(/^#[a-z]+\/([0-9a-f]{16})$/)?.[1];
      return thread ? `gmail:${thread}` : '';
    }
    if (u.hostname.endsWith('linkedin.com')) {
      // The last number: the title before it can have one too.
      const id = u.pathname.match(/\/jobs\/view\/(?:[^/]*-)?(\d{6,})/)?.[1] ?? u.searchParams.get('currentJobId');
      if (id) return `linkedin:${id}`;
      // Only a post names one thing besides a job; the feed, saved items, searches and the like are lists:
      // their address would make every vacancy selected there "the same" (the user's report, 2026-12-04).
      if (!POST.test(u.pathname)) return '';
      // A post may offer several roles: its vacancy is the post and the role (withRole).
      const role = u.hash.match(/^#role=(.+)/)?.[1];
      return `${u.origin.toLowerCase()}${u.pathname.replace(/\/+$/, '').toLowerCase()}${role ? `#role=${role}` : ''}`;
    }
    // The form's page of a job (…/123/apply, …/application) is the same job: the original is found as the job, sent from the form.
    u.pathname = u.pathname.replace(FORM_SUFFIX, '') || '/';
    // Hash routes of single-page career sites (#/job/123, #!/jobs/9) identify the job too.
    let route = '';
    if (/^#!?\//.test(u.hash)) {
      const qi = u.hash.indexOf('?');
      // A job's form inside the route (#/job/123/apply) is the job's too.
      const hashPath = (qi < 0 ? u.hash : u.hash.slice(0, qi)).replace(FORM_SUFFIX, '');
      // "#/" keeps its slash: without it, it is not a route.
      route = hashPath.replace(/([^#!/])\/+$/, '$1') + jobParams(hashPath, qi < 0 ? '' : u.hash.slice(qi + 1));
    }
    // A rule of the user's for the site (learned with «Неверно»): where its id is.
    const own = ownRule(u);
    const byRule = own && ruleKey(own, u);
    if (byRule) return byRule;
    // Only stops the page being read as a list: the parameters and the hash route that tell its jobs apart stay.
    if (own?.kind === 'job') return `${u.origin.toLowerCase()}${pathOf(u).toLowerCase()}${jobParams(pathOf(u), u.search)}${route}`;
    return `${u.origin.toLowerCase()}${u.pathname.replace(/\/+$/, '').toLowerCase()}${jobParams(u.pathname, u.search)}${route}`;
  } catch {
    // No usable URL: never equal to anything, so two URL-less vacancies are not "the same".
    return '';
  }
});

/** The key a rule of the id's place gives (idParam: the path and that parameter; idPath: the path up to that part), else '' (the
 * parameter or the part is not in this address). */
export function ruleKey(r: UrlRule, u: URL): string {
  const origin = u.origin.toLowerCase();
  const id = r.kind === 'idParam' ? paramOf(u, r.param) : undefined;
  if (id !== undefined) return `${origin}${pathOf(u).toLowerCase()}?${encodeURIComponent(r.param!.toLowerCase())}=${encodeURIComponent(id)}`;
  const parts = pathOf(u).split('/').filter(Boolean);
  if (r.kind === 'idPath' && r.part && parts.length >= r.part) return `${origin}/${parts.slice(0, r.part).join('/').toLowerCase()}`;
  return '';
}

/**
 * Applicant tracking systems and company job boards: a vacancy opened there is already the company's
 * own posting, so there is nothing to look for.
 */
const ATS_HOSTS = [
  'greenhouse.io', 'lever.co', 'ashbyhq.com', 'myworkdayjobs.com', 'myworkdaysite.com', 'workday.com',
  'smartrecruiters.com', 'workable.com', 'zohorecruit.com', 'zohorecruit.eu', 'bamboohr.com', 'recruitee.com',
  'teamtailor.com', 'personio.de', 'personio.com', 'jobvite.com', 'icims.com', 'successfactors.com',
  'successfactors.eu', 'taleo.net', 'breezy.hr', 'applytojob.com', 'pinpointhq.com', 'rippling.com',
  'comeet.com', 'jobs.personio.com', 'join.com', 'homerun.co', 'gem.com', 'dover.com', 'eightfold.ai',
  'oraclecloud.com', 'avature.net', 'phenompeople.com', 'sapsf.eu', 'sapsf.com',
];

/** The form's page after a job's address (…/123/apply, …/application, …/applications/new, …/apply.aspx): the job's. */
export const FORM_SUFFIX = /\/(?:apply|application|applications\/new)(?:\.\w+)?\/*$/i;
/** The path a rule is matched on: without the form's suffix and the trailing slash ('' for the root). */
export const pathOf = (u: URL) => u.pathname.replace(FORM_SUFFIX, '').replace(/\/+$/, '');
/** A parameter's value by its name, case ignored (a saved key has it lowercased: jobParams), else undefined. */
export const paramOf = (u: URL, name?: string): string | undefined => {
  const n = name?.trim().toLowerCase();
  return n ? [...u.searchParams].find(([k]) => k.toLowerCase() === n)?.[1] : undefined;
};

/**
 * A rule for one site's addresses: the built-in ones (URL_RULES) and the user's (the configuration's `urlRules`, proposed by
 * the model after «Неверно» and added by the user: docs/vacancies.md). A user's rule is scoped by the code, never by the
 * model (the user's decision, 2026-12-16): its exact host, and the very path it was made on (a list, one vacancy) or the
 * path's first part (where the id is); one rule a scope, none on a site of many companies (sharedAtsHost).
 */
export interface UrlRule {
  /** The site. Built-in rules: its host or a domain it ends with (lever.co is jobs.lever.co too), '*' every site; the user's:
   * the exact host. */
  host: string;
  /** Built-in rules: a regular expression (case ignored) the path must match, without the form's suffix and the trailing
   * slash; none: every path. */
  path?: string;
  /** The user's 'list' and 'job' rules: the exact path, lowercased, without the form's suffix and the trailing slash ('' the
   * site's root), with its hash route when it has one that counts (`/vacatures#/overview`: rulePath). */
  pathIs?: string;
  /** The user's 'idParam' and 'idPath' rules: the path's first part, lowercased ('' the site's root). */
  first?: string;
  /** list: no vacancy. job: one vacancy, its whole path (a page the built-in rules take for a list). idParam: the vacancy is
   * the parameter `param` (the key keeps the path and it alone). idPath: the path up to its part `part` (from 1). */
  kind: 'list' | 'job' | 'idParam' | 'idPath';
  param?: string;
  part?: number;
  /** Why, in a few words. */
  note?: string;
  changedAt?: string;
  /** Added by itself after a collision of ids (shared/collision.ts), with what the model's call cost (null: unknown). */
  collision?: { costUsd: number | null };
}

const LOCALE = '(?:/[a-z]{2}(?:[-_][a-z]{2,4})?)?';
/** A locale with its region (/en-GB), which no company's short name looks like. */
const REGION_LOCALE = '(?:/[a-z]{2}[-_][a-z]{2})?';
const PAGE = '(?:\\.(?:aspx?|html?|php))?';
const INDEX = `(?:/(?:index|default|home)${PAGE})?`;
/** Whole path parts only: "paid-search-manager" is a job. */
const LIST = '(?:careers?|jobs?|vacanc(?:y|ies)|vagas|carreiras?|karriere|join-us|(?:open[_-]?)?positions|job[_-]?openings|openings|opportunit(?:y|ies)|job[_-]?boards?|(?:job)?search(?:[_-]?results?)?)';
/** The exceptions built in: any other address names one vacancy (the user's decision, 2026-12-16). */
export const URL_RULES: UrlRule[] = [
  { host: '*', path: `^${LOCALE}${INDEX}$`, kind: 'list', note: "the site's root" },
  // Not after a list word and an id (iCIMS: /jobs/12377/<title>/job).
  { host: '*', path: `^(?!.*/${LIST}/\\d{5,}/).*/${LIST}${PAGE}${INDEX}$`, kind: 'list', note: 'a list of jobs' },
  // A company's board on an ATS, where a closed job's link leads: the company alone, or with a list word, after a locale with
  // its region (ats.rippling.com/en-GB/acme); a bare one (/en) only on Workday's: elsewhere a short company name
  // (jobs.lever.co/hp) would pass for one.
  ...ATS_HOSTS.map((host): UrlRule => ({ host, path: `^${/workday/.test(host) ? LOCALE : REGION_LOCALE}/[^/]+(?:/${LIST})?$`, kind: 'list', note: "the company's board" })),
  { host: 'join.com', path: '^/companies/[^/]+$', kind: 'list', note: "the company's board" },
  { host: 'comeet.com', path: '^/jobs/[^/]+$', kind: 'list', note: "the company's board" },
  { host: 'dover.com', path: '^/jobs/[^/]+$', kind: 'list', note: "the company's board" },
  { host: 'myworkdaysite.com', path: `^${LOCALE}/recruiting/[^/]+/[^/]+$`, kind: 'list', note: "the company's board" },
  // Feeds whose address stays while another vacancy is read: Telegram's web app, a channel's page (t.me/s/<channel>,
  // t.me/<channel>); one post (t.me/<channel>/<post>) is one vacancy, as a LinkedIn post.
  { host: 'web.telegram.org', kind: 'list', note: 'a feed' },
  { host: 't.me', path: '^/(?:s/.*|[^/]+)$', kind: 'list', note: 'a feed' },
];

/** The path's first part, lowercased ('' for the root): a user's rule's scope on its site. */
export const firstPart = (u: URL) => (pathOf(u).split('/').find(Boolean) ?? '').toLowerCase();

/** The first built-in rule for this address. */
function builtInRule(u: URL): UrlRule | undefined {
  const h = u.hostname.toLowerCase().replace(/^www\./, '');
  const path = pathOf(u);
  return URL_RULES.find((r) => (r.host === '*' || h === r.host || h.endsWith('.' + r.host)) && (!r.path || new RegExp(r.path, 'i').test(path)));
}

export const bareHost = (h: string) => h.toLowerCase().replace(/^www\./, '');
/** The user's rules of a site, the newest first (docs/config.md): its host, case and www. ignored; a rule of another shape is
 * never read ('list' and 'job' have `pathIs`, 'idParam' `first` and `param`, 'idPath' `first` and `part`). */
export function userRules(host: string): UrlRule[] {
  return (config().urlRules ?? []).filter((r) => bareHost(r.host) === bareHost(host)
    && ((r.kind === 'list' || r.kind === 'job') ? typeof r.pathIs === 'string'
      : typeof r.first === 'string' && (r.kind === 'idParam' ? !!r.param : r.kind === 'idPath' && !!r.part)));
}

const ROUTE_PLAIN = new RegExp(`^(?:[a-z]{2}(?:[-_][a-z]{2,4})?|index|default|home|all|list|login|${LIST})${PAGE}$`, 'i');
/** The hash route (#/job/123) as the path's continuation, without the form's suffix: only when it holds a part beyond a locale,
 * an index page or a list word (#/en, #/list, #/all leave the page what its path makes it), else ''. */
export function routeOf(u: URL): string {
  const r = (/^#!?(\/[^?]*)/.exec(u.hash)?.[1] ?? '').replace(FORM_SUFFIX, '').replace(/\/+$/, '');
  return r.split('/').filter(Boolean).some((p) => !ROUTE_PLAIN.test(p)) ? r : '';
}
/** The path a user's 'list' or 'job' rule is for: the path, with its hash route when it counts (routeOf), lowercased. */
export const rulePath = (u: URL) => {
  const route = routeOf(u);
  return (pathOf(u) + (route ? `#${route}` : '')).toLowerCase();
};

/** The user's rule for this address (docs/config.md): an 'idParam' or 'idPath' rule for its first part that finds its id here
 * (its parameter is in the address, the path has that part) first, else a 'list' or 'job' rule for this very path (routeOf
 * included), else the user's own id rule of the first part that finds none: the page is then a list (namesOneJob; a wrong
 * join is worse than a missed repeat). One added by a collision that finds none decides nothing: it was made from one
 * record, its whole first part is not known to be lists. */
export function ownRule(u: URL): UrlRule | undefined {
  const rules = userRules(u.hostname);
  const ids = rules.filter((r) => (r.kind === 'idParam' || r.kind === 'idPath') && r.first!.toLowerCase() === firstPart(u));
  return ids.find((r) => !!ruleKey(r, u)) ?? rules.find((r) => (r.kind === 'list' || r.kind === 'job') && r.pathIs!.toLowerCase() === rulePath(u)) ?? ids.find((r) => !r.collision);
}

/**
 * The address names one vacancy, not a list of them: the whole address without its parameters (and its form's suffix) is the
 * vacancy's id (the user's decision, 2026-12-16: "project-manager is an id"), except where a rule says otherwise: the user's
 * (`urlRules` of the configuration: a list, one vacancy, or the id in a parameter or a path part) first, then a parameter
 * naming the job (/job?jobId=7; a list's filter such as ?departmentId=5 does not), then the built-in exceptions (URL_RULES: a
 * site's root, a last part that is a list word whatever other parameters it has, an ATS company's board, Telegram's feeds). A
 * hash route (#/job/123) is read as the path's continuation when it holds more than a locale, an index page or a list word. What has no key (LinkedIn's feed and searches) names none, nor does a LinkedIn post without its role.
 */
export function namesOneJob(url: string): boolean {
  const key = canonicalUrl(url);
  // A key of its own (linkedin:<id>, gmail:<thread>) names one too: folders are found by keys (hasAddress).
  if (key.startsWith('linkedin:') || key.startsWith('gmail:')) return true;
  if (!key || !isLink(url)) return false;
  // A post is one vacancy only with its role: it may offer several.
  if (/linkedin\.com\/(?:posts|feed\/update)\//.test(key)) return key.includes('#role=');
  const u = new URL(url);
  const own = ownRule(u);
  // An id rule that finds no id here: a list (ownRule).
  if (own) return own.kind === 'job' || (own.kind !== 'list' && !!ruleKey(own, u));
  // The parameters the key kept that name the job: a click id (gclid) ends in "id" too, but is dropped from it; a list's filter
  // (?departmentId=5, ?role=x) does not.
  const kept = [...new URLSearchParams(key.split('?')[1] ?? '').keys()];
  if (kept.some((k) => JOB_PARAM.test(k) && !FILTER_PARAM.test(k))) return true;
  // A list's page with another parameter (/careers?location=pt) stays a list: a site whose id is in its own parameter gets an
  // idParam rule through «Неверно» (a wrong join is worse than a missed repeat).
  const route = routeOf(u);
  if (route) u.pathname = pathOf(u) + route;
  return !builtInRule(u);
}

/** The key that finds a vacancy: the address's canonical key when it names one vacancy, else '' (a list's address is kept in
 * a folder but never finds a repeat, a folder, a group, a row or a Hirify item: it would join every vacancy shown there). */
export const vacancyKey = onceByRules((url) => (namesOneJob(url) ? canonicalUrl(url) : ''));

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function isAtsHost(url: string): boolean {
  const h = hostOf(url);
  return ATS_HOSTS.some((d) => h === d || h.endsWith('.' + d));
}

/** The labels a site of many companies puts before an ATS's domain (jobs.eu.lever.co, ats.rippling.com, wd3.myworkdaysite.com). */
const SHARED_LABEL = /^(?:www|jobs?|boards?|job-boards|apply|app|ats|careers?\d*|performancemanager\d*|hire|recruiting|api|eu|us|uk|wd\d+)$/;
/** An ATS's site of many companies, the company not in the host's name (jobs.lever.co/<company>, not acme.bamboohr.com). */
export function sharedAtsHost(url: string): boolean {
  const h = hostOf(url);
  const d = ATS_HOSTS.find((x) => h === x || h.endsWith('.' + x));
  return !!d && h.slice(0, -d.length).split('.').filter(Boolean).every((l) => SHARED_LABEL.test(l));
}

/**
 * The vacancy a LinkedIn post names by its link, to be analysed instead of the post (the user's decision, 2026-12-08):
 * the one link to an ATS, else the post's only outside link (often lnkd.in). Pessimistic: two ATS links, several
 * without one, or a home page written plainly (acme.com), leave the post to be analysed.
 */
export function postJobLink(links: string[] | undefined): string | undefined {
  const ats = (links ?? []).filter(isAtsHost);
  if (ats.length) return ats.length === 1 ? ats[0] : undefined;
  return links?.length === 1 && !/^https?:\/\/[^/?#]+\/?$/.test(links[0]!) ? links[0] : undefined;
}

/** Registrable-ish domain for "same site" checks: last two labels (three for co.uk-style). */
export function siteOf(url: string): string {
  const parts = hostOf(url).split('.');
  const n = parts.length >= 3 && parts[parts.length - 2]!.length <= 3 ? 3 : 2;
  return parts.slice(-n).join('.');
}

/** Sites that show other companies' vacancies: never a company's own site, whatever the model says. Not every one, on purpose: one is added when it is met in a real vacancy. */
const AGGREGATORS = new Set([
  'linkedin', 'indeed', 'glassdoor', 'welcometothejungle', 'djinni', 'himalayas', 'wellfound', 'remoteok', 'google', 'facebook',
  'hirify', 'lnkd', 'telegram', 'ziprecruiter', 'simplyhired', 'jooble', 'adzuna', 'jobgether', 'jobleads', 'xing', 'stepstone', 'eurojobs',
  'itjobs', 'net-empregos', 'expressoemprego', 'empregosonline', 'teamlyzer', // Portugal
  'justjoin', 'nofluffjobs', 'remotive', 'weworkremotely', 'habr', 'geekjob',
]);
/** Those whose name is a common word, or a part of another site: by the whole domain (landing.ai is a company). */
const AGGREGATOR_HOSTS = ['t.me', 'landing.jobs', 'emprego.sapo.pt', 'europa.eu', 'monster.com', 'talent.com', 'dice.com', 'builtin.com', 'relocate.me', 'arc.dev', 'hh.ru'];
const isAggregator = (url: string): boolean => AGGREGATORS.has(brandOf(url)) || AGGREGATOR_HOSTS.some((h) => `.${hostOf(url)}`.endsWith(`.${h}`));

/** The name in a domain, without subdomains and the ending: jobs.keyrus.pt and keyrus.com -> keyrus, x.acme.co.uk -> acme. */
function brandOf(url: string): string {
  const parts = hostOf(url).split('.');
  const country = parts.length >= 3 && parts.at(-1)!.length === 2 && /^(co|com|org|net|gov|edu|ac)$/.test(parts.at(-2)!);
  return parts.at(country ? -3 : -2) ?? '';
}

/** Whether the page is on the company's own site, also under another country's domain. */
export function isCompanySite(pageUrl: string, companyWebsite: string): boolean {
  const brand = brandOf(pageUrl);
  return !!brand && !isAggregator(pageUrl) && brand === brandOf(companyWebsite);
}

/** Whether the address is one vacancy's and may be the employer's own (its site or its ATS): what an application gives as the vacancy's link. */
export const onCompanySite = (url: string): boolean => isLink(url) && !isAggregator(url) && namesOneJob(url);

/**
 * The address to give to another person: as it is, without the user's own Google account and `utm_…`; LinkedIn's as the job's
 * alone, the rest of it (its alert letters' tokens) is about the user.
 */
export function shareable(url: string): string {
  const [, page, query, hash = ''] = url.match(/^([^?#]*)\?([^#]*)(#.*)?$/) ?? [];
  if (query === undefined) return url;
  if (isLinkedIn(url)) {
    const job = !/\/jobs\/view\//.test(page!) && new URLSearchParams(query).get('currentJobId');
    return job ? `https://www.linkedin.com/jobs/view/${job}` : page!;
  }
  const kept = query.split('&').filter((p) => !/^(?:authuser|utm_\w+)=/i.test(p)).join('&');
  return `${page}${kept && `?${kept}`}${hash}`;
}

/**
 * The vacancy's main link, kept in the application (companion/src/main-url.ts): the original posting when it is
 * confirmed, else the page the application was sent from, else the first.
 */
export interface MainUrl {
  url: string;
  /** user: picked on the vacancy's page, kept while it is among the addresses. */
  why: 'original' | 'applied' | 'first' | 'user';
  /** Of the user's pick: the confirmed original known then ('' = none); a later one is listed among the addresses. */
  original?: string;
}

export const isLink = (url?: string): url is string => !!url && /^https?:\/\//i.test(url);

/** Every link of a vacancy, the main one first, then its other pages and `own` (a page without an application has only those). */
export function vacancyLinks(app: { urls?: string[]; mainUrl?: MainUrl } | null | undefined, ...own: string[]): string[] {
  const links: string[] = [];
  for (const url of [app?.mainUrl?.url ?? '', ...(app?.urls ?? []), ...own])
    if (isLink(url) && !links.some((x) => sameLink(x, url))) links.push(url);
  return links;
}

/** An address a vacancy was analysed at that is no page of it: the user's own letter in Gmail, LinkedIn's feed, saved items or a search (a text
 * selected in a post whose address the page does not tell). Never opened to apply, nor sent. */
export const isNoPosting = (url: string): boolean => isGmail(url) || (isLinkedIn(url) && !canonicalUrl(url));

/** LinkedIn's own address, its short links (lnkd.in) too. */
export const isLinkedIn = (url: string): boolean => {
  const host = hostOf(url);
  return host === 'lnkd.in' || host === 'linkedin.com' || host.endsWith('.linkedin.com');
};

/** The address LinkedIn's page before an external link (lnkd.in, /safety/go) leads to, or null. */
export function leavingLinkedIn(url: string | undefined, text: string): string | null {
  if (!url || !isLinkedIn(url)) return null;
  const u = new URL(url);
  if (hostOf(url) !== 'lnkd.in' && !u.pathname.startsWith('/safety/go')) return null;
  return u.searchParams.get('url') ?? text.match(/https?:\/\/\S+/g)?.map((a) => a.replace(/[.,;:!?)…]+$/, '')).find((a) => !isLinkedIn(a)) ?? null;
}
