// The Hirify Agent API (https://api.hirify.me/api/agent/openapi.json) with the user's own key. Only this official
// API: Hirify's terms forbid calls with the site's cookies, so they are never sent. The contract leaves the answers
// open; their fields are the ones Hirify's own CLI reads (npm hirify-cli, bin/lib/commands.js).
import { tr } from '../../shared/i18n.ts';
import { hostOf, isLink, isLinkedIn } from '../../shared/urls.ts';
import { withLog } from '../../shared/problems.ts';
import { logProblem, withDetails } from './problems.ts';
import type { PageCapture } from './extract.ts';
import { type HirifyApplication, telegramUsername } from '../../shared/telegram.ts';
import { hirifyPage } from './hirify-queue.ts';

const API = 'https://api.hirify.me/api/agent';
/** For Claude, not for the extension: the sign-in is in the browser, there is no key. */
export const HIRIFY_MCP = 'https://api.hirify.me/api/mcp';

/** Throws what to tell the user. Only fixed words go to the log: an answer can hold contacts, an error the key. */
async function call(key: string, path: string, method: 'GET' | 'POST' = 'GET'): Promise<any> {
  const fail = (message: string, log: string, status?: number) => withDetails(withLog(new Error(message), log), { status });
  // fetch refuses other characters in a header, with an error that can quote them.
  if (!/^[\x21-\x7e]+$/.test(key)) throw fail(tr('В ключе Hirify есть лишние символы. Скопируйте его ещё раз.', 'The Hirify key has characters that cannot be in a key. Copy it again.'), 'key with wrong characters');
  let r: Response;
  let d: any;
  try {
    r = await fetch(API + path, {
      method,
      headers: { authorization: `Bearer ${key}`, accept: 'application/json' },
      credentials: 'omit',
      signal: AbortSignal.timeout(10_000),
    });
    d = await r.json().catch(() => null);
  } catch (e) {
    throw (e as Error).name === 'TimeoutError'
      ? fail(tr('Hirify не ответил за 10 с.', 'Hirify did not answer in 10 s.'), 'not in time')
      : fail(tr('Нет связи с Hirify.', 'No connection to Hirify.'), 'no connection');
  }
  if (r.ok && d?.ok === true) return d.data ?? {};
  if (r.status === 401) throw fail(tr('Hirify не принимает ключ: он неверный или отозван.', 'Hirify does not accept the key: it is wrong or revoked.'), 'key refused', 401);
  const why = d?.error?.notice?.message ?? d?.error?.message;
  throw fail(`${tr('Hirify ответил ошибкой', 'Hirify answered with an error')}: HTTP ${r.status}${why ? `, ${why}` : ''}`, 'error answer', r.status);
}

/**
 * The applications sent through Hirify, with the times of their history (free to read). A stage is Hirify's word:
 * Applied, Viewed, Rejected, Interview… Only a time the history gives counts: "sent" links letters by its time, and a
 * mark dated "now" would come back on every check after the user took it away.
 */
export async function hirifyApplications(key: string): Promise<HirifyApplication[]> {
  const all: any[] = [];
  for (let page = 1; page <= 10; page++) {
    const got = (await call(key, `/applications?source=hirify&per_page=50&page=${page}`)) as any[];
    if (!Array.isArray(got)) break;
    all.push(...got);
    if (got.length < 50) break;
  }
  const time = (t: unknown) => (typeof t === 'string' && /T\d{2}:\d{2}/.test(t) && !Number.isNaN(Date.parse(t)) ? new Date(t).toISOString() : undefined);
  const list: HirifyApplication[] = [];
  for (const a of all) {
    const applicationId = Number(a.application_id);
    if (!Number.isSafeInteger(applicationId) || typeof a.url !== 'string') continue;
    const stage = String(a.stage ?? '');
    const { history } = await call(key, `/application?application_id=${applicationId}`);
    const at = (re: RegExp) => time([...(Array.isArray(history) ? history : [])].reverse().find((h: any) => re.test(String(h?.stage)))?.at);
    const appliedAt = at(/^applied$/i);
    if (!appliedAt) continue;
    const rejectedAt = /reject/i.test(stage) ? at(/reject/i) : undefined;
    const interviewAt = /interview/i.test(stage) ? at(/interview/i) : undefined;
    list.push({ applicationId, url: a.url, company: a.company_masked || typeof a.company !== 'string' ? '' : a.company.trim(), stage, appliedAt, ...(rejectedAt && { rejectedAt }), ...(interviewAt && { interviewAt }) });
  }
  return list;
}

/** Says whether Hirify accepts the key and what is left. Spends none of the allowances. Never throws. */
export async function checkHirify(key: string): Promise<string> {
  try {
    const { quota } = await call(key, '/me');
    const left = [
      typeof quota?.reveal?.remaining === 'number' && `${tr('раскрытий контактов', 'contact reveals')}: ${quota.reveal.remaining}`,
      typeof quota?.read?.remaining === 'number' && `${tr('просмотров вакансий', 'vacancy views')}: ${quota.read.remaining}`,
    ].filter(Boolean);
    return tr('Hirify принимает ключ.', 'Hirify accepts the key.') + (left.length ? ` ${tr('Осталось', 'Left')}: ${left.join(', ')}.` : '');
  } catch (e) {
    return (e as Error).message;
  }
}

/** The vacancy's name in Hirify's API, from the address of its page: "1503532-project-manager". */
export function hirifySlug(url: string): string | undefined {
  if (hostOf(url) !== 'hirify.me') return undefined;
  return new URL(url).pathname.match(/^\/(?:[a-z]{2}\/)?jobs\/(\d+-[\w-]+)\/?$/)?.[1];
}

export interface Revealed {
  /** Web pages to apply on. */
  links: string[];
  /** Everything else as text: an e-mail, a Telegram name or chat. */
  contacts: string[];
  /** False: this vacancy was revealed before, nothing was spent. */
  charged: boolean;
  left?: number;
}

const CHATS = ['t.me', 'telegram.me', 'wa.me'];

/**
 * Where a LinkedIn short link (lnkd.in) leads: its page before an external link names it. Anything else, or a failure,
 * is left as it is (the link still works when opened). Without cookies: no LinkedIn account is needed.
 */
async function unshorten(link: string): Promise<string> {
  if (hostOf(link) !== 'lnkd.in') return link;
  try {
    const r = await fetch(link, { credentials: 'omit', signal: AbortSignal.timeout(8000) });
    if (r.redirected && isLink(r.url) && !isLinkedIn(r.url)) return r.url;
    const html = await r.text();
    const href = html.match(/<a\b[^>]*data-tracking-control-name="external_url_click"[^>]*>/)?.[0].match(/\bhref="([^"]+)"/)?.[1];
    const target = href?.replace(/&amp;/g, '&');
    return isLink(target) && URL.canParse(target) ? target : link;
  } catch {
    return link;
  }
}

/** Where to apply. Spends one reveal, only on a click of the user; the same vacancy again is free. */
export async function revealHirify(key: string, slug: string): Promise<Revealed> {
  const d = await call(key, `/vacancies/${slug}/reveal`, 'POST');
  const values: unknown[] = (Array.isArray(d.contacts) ? d.contacts : []).map((c: any) => (typeof c === 'string' ? c : (c?.value ?? c?.url ?? c?.email)));
  const found = [...new Set(values.filter((v): v is string => typeof v === 'string' && !!v.trim()).map((v) => v.trim()))];
  // A LinkedIn short link often leads to a chat (2026-12-07: lnkd.in -> t.me/<recruiter>): seen here, no tab is opened for it.
  // Each once; the same Telegram account once ("name" and t.me/name).
  const seen = new Set<string>();
  const unshortened = (await Promise.all(found.map(unshorten))).filter((v) => {
    const k = telegramUsername(v)?.toLowerCase() ?? v;
    return !seen.has(k) && !!seen.add(k);
  });
  const isPage = (v: string) => isLink(v) && URL.canParse(v) && !CHATS.includes(hostOf(v));
  return {
    links: unshortened.filter(isPage),
    contacts: unshortened.filter((v) => !isPage(v)),
    charged: d.charged !== false,
    ...(typeof d.quota?.remaining === 'number' && { left: d.quota.remaining }),
  };
}

/**
 * The employer's own text (Hirify rewrites the one on its page), or null. The name of its field is not documented:
 * the longest text of the answer. A wrong one only leaves the original posting unlinked.
 */
export async function hirifyOriginalText(key: string, slug: string): Promise<string | null> {
  const d = await call(key, `/vacancies/${slug}/original`);
  if (d.available === false) return null;
  const texts = (v: unknown): string[] => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(texts) : []);
  const longest = texts(d).sort((a, b) => b.length - a.length)[0] ?? '';
  const text = plain(longest);
  return text.length >= 200 ? text : null;
}

/** A text of the API as plain text: tags out (a paragraph, item or line break keeps its line), entities decoded. */
const codePoint = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ');

function plain(html: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', laquo: '«', raquo: '»', hellip: '…' };
  return html
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<h\d[^>]*>/gi, '\n\n')
    .replace(/<br\s*\/?>|<\/(p|div|h\d|ul|ol)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (_, e: string) => (/^#x/i.test(e) ? codePoint(parseInt(e.slice(2), 16)) : e[0] === '#' ? codePoint(parseInt(e.slice(1), 10)) : (named[e.toLowerCase()] ?? ' ')))
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The vacancy as Hirify's API gives it: the fields are not documented, so all are optional. */
export interface HirifyVacancy {
  title?: string;
  company?: string;
  company_masked?: boolean;
  description?: string;
  cities?: string[];
  regions?: { name?: string; name_en?: string }[];
  specializations?: { name?: string; name_en?: string }[];
  work_format?: string[];
  work_type?: string;
  remote_type?: string;
  grades?: string[];
  english_level?: string;
  skills?: string[];
  salary?: { min?: number | null; max?: number | null; currency?: string } | null;
  /** How the salary stands on its market: Hirify's statistics of similar vacancies. */
  salary_stats?: { primary?: { period?: string; currency?: string; median?: number; p25?: number; p75?: number; sufficient?: boolean } | null } | null;
  created_at?: string;
}

/** The vacancy was taken down: the API does not know it, and its page on Hirify says so. */
export class HirifyGone extends Error {
  constructor() {
    super(tr('Вакансию сняли с Hirify.', 'The vacancy was taken down from Hirify.'));
  }
}

/** Hirify's banner on the page of a vacancy taken down after complaints (seen 2026-12-02, in Russian without cookies). */
const TAKEN_DOWN = /сняли её с публикации|Подозрительная вакансия|removed it from publication|Suspicious (?:job|vacancy)/i;
/** Hirify's banner on the page of a vacancy closed (seen 2026-12-08): still shown and analysed, "Снята" is suggested. */
const ARCHIVED = /Эта вакансия в архиве|This (?:job|vacancy) is archived/i;

/** The text of a page's markup: block by block, scripts and styles left out. */
function textOf(html: string): { title: string; text: string } {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style, noscript, svg').forEach((e) => e.remove());
  const root = doc.querySelector('main') ?? doc.body;
  const lines: string[] = [];
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const t = n.textContent?.replace(/\s+/g, ' ').trim();
      if (t) lines.push(t);
    } else n.childNodes.forEach(walk);
  };
  if (root) walk(root);
  return { title: doc.querySelector('h1')?.textContent?.trim() ?? '', text: lines.join('\n') };
}

/**
 * The API does not know the vacancy: its page on Hirify (the link of the bot's message), without the site's cookies
 * (Hirify's terms). Taken down only on Hirify's own word for it (seen 2026-12-02): 410 with "Job no longer available"
 * about this very vacancy, or the page's banner of one taken down after complaints; any other failure (a 404, a 5xx, a
 * page of nginx) may be Hirify broken. A live page gives the text to analyse; the window shows the page itself.
 * `archived`: the page says the vacancy is in the archive (closed): the window suggests "Снята".
 */
async function fromSite(slug: string): Promise<{ page: PageCapture; archived: boolean }> {
  const r = await fetch(hirifyPage(slug), { credentials: 'omit', signal: AbortSignal.timeout(15_000) }).catch(() => null);
  const status = r?.status ?? 0;
  if (status === 410) {
    const body = (await r!.json().catch(() => null)) as { statusMessage?: string; data?: { vacancy_id?: number } } | null;
    if (/no longer available/i.test(body?.statusMessage ?? '') && String(body?.data?.vacancy_id) === slug.match(/^\d+/)?.[0]) throw new HirifyGone();
  }
  if (status === 200) {
    const { title, text } = textOf(await r!.text());
    if (TAKEN_DOWN.test(text)) throw new HirifyGone();
    if (text.length >= 200) return { page: { url: hirifyPage(slug), pageTitle: title, title, company: '', header: title, description: text, source: 'page' }, archived: ARCHIVED.test(text) };
  }
  throw withDetails(
    withLog(new Error(tr(`API Hirify не знает эту вакансию, а её страницу прочитать не удалось${status ? ` (HTTP ${status})` : ''}. Откройте её по ссылке «Открыть на hirify.me».`, `Hirify's API does not know this vacancy, and its page could not be read${status ? ` (HTTP ${status})` : ''}. Open it with "Open on hirify.me".`)), 'vacancy not found'),
    { expected: true, status: 404 },
  );
}

/**
 * The vacancy, and its page as if captured from it: its title, company and text from the API (one of the day's 1000
 * reads). `vacancy` is missing when only Hirify's page has it (`fromSite`).
 */
export async function readHirifyVacancy(key: string, slug: string): Promise<{ vacancy?: HirifyVacancy; page: PageCapture; original?: boolean; archived?: boolean }>;
/** `site` false (the background worker, which cannot parse a page): null when only Hirify's page has it. */
export async function readHirifyVacancy(key: string, slug: string, site: false): Promise<{ vacancy?: HirifyVacancy; page: PageCapture; original?: boolean; archived?: boolean } | null>;
export async function readHirifyVacancy(key: string, slug: string, site = true): Promise<{ vacancy?: HirifyVacancy; page: PageCapture; original?: boolean; archived?: boolean } | null> {
  // The employer's own text is what is shown and analysed (the user's decision, 2026-12-03): Hirify's is its AI's
  // retelling. Asked together; one of the day's 1000 original texts, no reveal.
  const own = hirifyOriginalText(key, slug).catch((e) => (void logProblem('Hirify original text not read', e), null));
  const vacancy = (await call(key, `/vacancies/${slug.match(/^\d+/)?.[0] ?? slug}`).catch((e) => {
    if ((e as { status?: number }).status !== 404) throw e;
    return null;
  })) as HirifyVacancy | null;
  if (!vacancy) return site ? await fromSite(slug) : (void own.catch(() => {}), null);
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const title = str(vacancy.title);
  const company = vacancy.company_masked ? '' : str(vacancy.company);
  const employer = await own;
  const description = employer ?? plain(str(vacancy.description));
  if (!description) throw withLog(new Error(tr('Hirify не дал текста вакансии.', 'Hirify gave no text of the vacancy.')), 'no vacancy text');
  return { vacancy, original: !!employer, page: { url: hirifyPage(slug), pageTitle: title, title, company, header: [title, company].filter(Boolean).join('\n'), description, source: 'page' } };
}
