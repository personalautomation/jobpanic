// The Hirify Agent API (https://api.hirify.me/api/agent/openapi.json) with the user's own key. Only this official
// API: Hirify's terms forbid calls with the site's cookies, so they are never sent. The contract leaves the answers
// open; their fields are the ones Hirify's own CLI reads (npm hirify-cli, bin/lib/commands.js).
import { tr } from '../../shared/i18n.ts';
import { hostOf, isLink, isLinkedIn } from '../../shared/urls.ts';
import { withLog } from '../../shared/problems.ts';
import { withDetails } from './problems.ts';
import { type HirifyApplication, telegramUsername } from '../../shared/telegram.ts';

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
