// URL helpers shared by the companion and the extension.

const TRACKING = new Set([
  'ref', 'refid', 'referrer', 'src', 'trk', 'trkinfo', 'from', 'tk', 'gh_src', 'fbclid', 'gclid', 'msclkid', 'mc_cid',
  'mc_eid', '_hsenc', '_hsmi', 'hsctatracking', 'campaign', 'medium', 'origin', 'eid', 'ebp', 'pagenum',
  'sort', 'lang', 'locale', 'hl', 'tab', 'feedid', 'lever-origin', 'iis', 'iisn',
  'li_fat_id', 'lipi', 'licu', 'lici', 'midtoken', 'midsig', 'trkemail', 'otptoken', 'trackingid', // added by LinkedIn
]);
/** Parameters that name the job itself, always kept: any ...id (positionId, gh_jid), jk, token, currentJob, jobSeqNo, sourceJobKey. */
const JOB_PARAM = /id$|^(?:jk|token)$|(?:job|vacancy|posting|opening|req|requisition|offer|advert|role)(?:[_-]?(?:no|nr|num|number|code|key|ref|seq[_-]?no))?$/;
/** A guess that this is where the visitor came from, by the name: sl_source, appsource, sourceType, igbTracker (but not resource). */
const TRACKING_NAME = /(?<!re)source|track(?:er|ing)/;
/** The same by the whole value: LinkedIn, www.linkedin.com, LinkedIn Job Board (but not "LinkedIn Ads Specialist"). */
const JOB_SITE_VALUE = /^(?:www\.)?(?:linkedin|indeed|glassdoor|wellfound|welcometothejungle)(?:\.[a-z]{2,3}){0,2}(?:[\s_-]*(?:jobs?|boards?|postings?))*$/i;
/** A path part that says the id after it is a job's: jobs, job-ads, job_posts, JobDetail, externaljobs, vacancies. */
const JOB_PART = /^(?:(?:external|internal)?jobs?(?:[_-]?(?:ads?|posts?|postings?|details?|offers?|openings?))?|vacanc(?:y|ies)|positions?|openings?|postings?|requisitions?)$/i;
/** A page's extension, which says nothing of the job: "pm-25557.aspx" is "pm-25557". */
export const PAGE_EXT = /\.(?:aspx?|html?|php)$/i;
/** A path part that lists jobs: what follows it names one (with an id, below). */
const JOBS_PART = /^(?:jobs?|vacanc(?:y|ies)|careers?|positions?|postings?|openings?|opportunit(?:y|ies))$/i;
/** An id of letters and digits mixed through it, three of each at least ("QV3W33W8"; not "fy2026", "team2026", "2026q"). */
const MIXED_ID = /^(?![a-z]+\d+$)(?!\d+[a-z]+$)(?=(?:[a-z]*\d){3})(?=(?:\d*[a-z]){3})[a-z\d]{6,20}$/i;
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

/**
 * LinkedIn job id when present (search view and job page agree); elsewhere origin + path + the query
 * parameters that identify the job (see jobParams). Its own result gives itself: saved keys, which older
 * rules may have made, are compared by the current ones.
 */
export function canonicalUrl(url: string): string {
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
    // The form's tab of an Ashby or Lever job is the same job: the original is found as the job, sent from the form.
    const host = u.hostname.toLowerCase();
    if (host === 'jobs.ashbyhq.com' || host === 'jobs.lever.co') u.pathname = u.pathname.replace(/^(\/[^/]+\/[0-9a-f-]{36})\/(?:application|apply)\/*$/i, '$1');
    // Hash routes of single-page career sites (#/job/123, #!/jobs/9) identify the job too.
    let route = '';
    if (/^#!?\//.test(u.hash)) {
      const qi = u.hash.indexOf('?');
      const hashPath = qi < 0 ? u.hash : u.hash.slice(0, qi);
      // "#/" keeps its slash: without it, it is not a route.
      route = hashPath.replace(/([^#!/])\/+$/, '$1') + jobParams(hashPath, qi < 0 ? '' : u.hash.slice(qi + 1));
    }
    return `${u.origin.toLowerCase()}${u.pathname.replace(/\/+$/, '').toLowerCase()}${jobParams(u.pathname, u.search)}${route}`;
  } catch {
    // No usable URL: never equal to anything, so two URL-less vacancies are not "the same".
    return '';
  }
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
  'oraclecloud.com', 'avature.net', 'phenompeople.com',
];

/**
 * The address names one vacancy, not a list of them: a LinkedIn job or post; a parameter that names the job; a last path
 * part with its id (5+ digits or a UUID at its start, or at its end 6+ digits, 5 after a title of two words or more, or a requisition id like R1234, JR1234, REQ1234: fewer digits alone may be a year or a postal code; a 6-digit one, rare here, passes; a page's extension .aspx, .html, .php left out); on an ATS, the part after its
 * job prefix (Workable /j/, Recruitee /o/, Breezy /p/); after a part that lists jobs (/job/, /careers/…), an id of letters and digits
 * mixed as the last part (careers-page.com/…/job/QV3W33W8) or a number of 5 digits or more anywhere after it, the title following
 * (tecpartners.co.uk/careers/31873/index7/Tech-Lead): the user's decision, 2026-12-16, recruiters' sites in the Hirify queue.
 * Pessimistic: a list linked as a vacancy would join other ones to it.
 */
export function namesOneJob(url: string): boolean {
  const key = canonicalUrl(url);
  if (!key || !isLink(url)) return false;
  if (key.startsWith('linkedin:') || key.startsWith('gmail:')) return true;
  // A post is one vacancy only with its role: it may offer several.
  if (/linkedin\.com\/(?:posts|feed\/update)\//.test(key)) return key.includes('#role=');
  const u = new URL(url);
  // The parameters the key kept: a click id (gclid, fbclid) ends in "id" too, but is dropped from it.
  if ([...new URLSearchParams(key.split('?')[1] ?? '').keys()].some((k) => JOB_PARAM.test(k))) return true;
  const parts = u.pathname.split('/').filter(Boolean);
  // A page's extension says nothing: "pm-25557.aspx" is "pm-25557".
  const last = (parts.at(-1) ?? '').replace(PAGE_EXT, '');
  const before = parts.at(-2) ?? '';
  return (
    ID_PART.test(last) ||
    /[-_](?:(?:j?r|req)\d{4,}|\d{6,})$/i.test(last) ||
    // 5 digits after a title of two words or more (the user's decision, 2026-12-15: "senior-project-manager-25557"); after one word
    // they may be a postal code ("berlin-10115").
    /^[a-z]+(?:[-_][a-z]+)+[-_]\d{5}$/i.test(last) ||
    (isAtsHost(url) && /^[jop]$/i.test(before) && !!last) ||
    (JOBS_PART.test(before) && MIXED_ID.test(last)) ||
    // A number after a jobs part, the job's title of three words or more last (".../careers/31873/index7/Tech-Lead-Cto"):
    // a shorter last part may be a postal code and its place (".../jobs/10115/berlin", ".../jobs/10115/berlin-mitte").
    (/^[a-z]+(?:[-_][a-z]+){2,}$/i.test(last) && parts.some((p, i) => i > 0 && i < parts.length - 1 && /^\d{5,}$/.test(p) && JOBS_PART.test(parts[i - 1]!)))
  );
}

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

/**
 * The vacancy a LinkedIn post names by its link, to be analysed instead of the post (the user's decision, 2026-12-08):
 * the one link to an ATS, else the post's only outside link (often lnkd.in). Pessimistic: two ATS links, or several
 * without one, leave the post to be analysed.
 */
export function postJobLink(links: string[] | undefined): string | undefined {
  const ats = (links ?? []).filter(isAtsHost);
  if (ats.length) return ats.length === 1 ? ats[0] : undefined;
  return links?.length === 1 ? links[0] : undefined;
}

/** Registrable-ish domain for "same site" checks: last two labels (three for co.uk-style). */
export function siteOf(url: string): string {
  const parts = hostOf(url).split('.');
  const n = parts.length >= 3 && parts[parts.length - 2]!.length <= 3 ? 3 : 2;
  return parts.slice(-n).join('.');
}

/** Sites that show other companies' vacancies: never a company's own site, whatever the model says. */
const AGGREGATORS = new Set([
  'linkedin', 'indeed', 'glassdoor', 'welcometothejungle', 'djinni', 'himalayas', 'wellfound', 'remoteok', 'google', 'facebook',
]);

/** The name in a domain, without subdomains and the ending: jobs.keyrus.pt and keyrus.com -> keyrus, x.acme.co.uk -> acme. */
function brandOf(url: string): string {
  const parts = hostOf(url).split('.');
  const country = parts.length >= 3 && parts.at(-1)!.length === 2 && /^(co|com|org|net|gov|edu|ac)$/.test(parts.at(-2)!);
  return parts.at(country ? -3 : -2) ?? '';
}

/** Whether the page is on the company's own site, also under another country's domain. */
export function isCompanySite(pageUrl: string, companyWebsite: string): boolean {
  const brand = brandOf(pageUrl);
  return !!brand && !AGGREGATORS.has(brand) && brand === brandOf(companyWebsite);
}

/**
 * The vacancy's main link, kept in the application (companion/src/main-url.ts): the original posting when it is
 * confirmed, else the page the application was sent from, else the first.
 */
export interface MainUrl {
  url: string;
  why: 'original' | 'applied' | 'first';
}

export const isLink = (url?: string): url is string => !!url && /^https?:\/\//i.test(url);

/** Every link of a vacancy, the main one first, then its other pages and `own` (a page without an application has only those). */
export function vacancyLinks(app: { urls?: string[]; mainUrl?: MainUrl } | null | undefined, ...own: string[]): string[] {
  const links: string[] = [];
  for (const url of [app?.mainUrl?.url ?? '', ...(app?.urls ?? []), ...own])
    if (isLink(url) && !links.some((x) => sameLink(x, url))) links.push(url);
  return links;
}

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
