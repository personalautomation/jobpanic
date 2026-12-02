// The Hirify Agent API (https://api.hirify.me/api/agent/openapi.json) with the user's own key. Only this official
// API: Hirify's terms forbid calls with the site's cookies, so they are never sent. The contract leaves the answers
// open; their fields are the ones Hirify's own CLI reads (npm hirify-cli, bin/lib/commands.js).
import { tr } from '../../shared/i18n.ts';
import { hostOf } from '../../shared/urls.ts';
import { withLog } from '../../shared/problems.ts';
import { withDetails } from './problems.ts';
import type { PageCapture } from './extract.ts';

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

/** Where to apply. Spends one reveal, only on a click of the user; the same vacancy again is free. */
export async function revealHirify(key: string, slug: string): Promise<Revealed> {
  const d = await call(key, `/vacancies/${slug}/reveal`, 'POST');
  const values: unknown[] = (Array.isArray(d.contacts) ? d.contacts : []).map((c: any) => (typeof c === 'string' ? c : (c?.value ?? c?.url ?? c?.email)));
  const found = [...new Set(values.filter((v): v is string => typeof v === 'string' && !!v.trim()).map((v) => v.trim()))];
  const isPage = (v: string) => /^https?:\/\//i.test(v) && URL.canParse(v) && !CHATS.includes(hostOf(v));
  return {
    links: found.filter(isPage),
    contacts: found.filter((v) => !isPage(v)),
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
  const text = longest.replace(/<[^>]+>|&[a-z\d#]+;/gi, ' ').trim();
  return text.length >= 200 ? text : null;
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
  created_at?: string;
}

/**
 * The vacancy, and its page as if captured from it: its title, company and text from the API. Takes one of the day's
 * 1000 reads.
 */
export async function readHirifyVacancy(key: string, slug: string): Promise<{ vacancy: HirifyVacancy; page: PageCapture }> {
  const vacancy = (await call(key, `/vacancies/${slug.match(/^\d+/)?.[0] ?? slug}`).catch((e) => {
    // A vacancy taken down: nothing to read, but it can still be decided ("Not mine").
    if ((e as { status?: number }).status === 404) throw withDetails(withLog(new Error(tr('Этой вакансии больше нет в Hirify: её сняли. Её можно пропустить кнопкой «Не моё».', 'This vacancy is no longer on Hirify: it was taken down. Skip it with "Not mine".')), 'vacancy gone'), { expected: true, status: 404 });
    throw e;
  })) as HirifyVacancy;
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const title = str(vacancy.title);
  const company = vacancy.company_masked ? '' : str(vacancy.company);
  const description = str(vacancy.description).replace(/<[^>]+>|&[a-z\d#]+;/gi, ' ').trim();
  if (!description) throw withLog(new Error(tr('Hirify не дал текста вакансии.', 'Hirify gave no text of the vacancy.')), 'no vacancy text');
  return { vacancy, page: { url: `https://hirify.me/jobs/${slug}`, pageTitle: title, title, company, header: [title, company].filter(Boolean).join('\n'), description, source: 'page' } };
}
