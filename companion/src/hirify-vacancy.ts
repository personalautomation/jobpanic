// A vacancy of the Hirify queue read by the companion (the queue prepared ahead, hirify-prepare.ts): the official Agent
// API with the user's own key (https://api.hirify.me/api/agent/openapi.json), never the site's cookies (Hirify's terms).
// The contract leaves the answers open; the fields are those Hirify's own CLI reads (npm hirify-cli). The texts of the
// answers hold contacts: errors carry only fixed words and the status.
import { tr } from '../../shared/i18n.ts';
import type { HirifyRead, HirifyVacancy } from '../../shared/hirify.ts';

const API = 'https://api.hirify.me/api/agent';
export const hirifyPage = (slug: string) => `https://hirify.me/jobs/${slug}`;

/** The vacancy was taken down: the API does not know it, and its page on Hirify says so. */
export class HirifyGone extends Error {
  constructor() {
    super(tr('Вакансию сняли с Hirify.', 'The vacancy was taken down from Hirify.'));
  }
}

class HirifyError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

async function call(key: string, path: string): Promise<any> {
  if (!/^[\x21-\x7e]+$/.test(key)) throw new HirifyError(tr('В ключе Hirify есть лишние символы.', 'The Hirify key has characters that cannot be in a key.'));
  let r: Response;
  let d: any;
  try {
    r = await fetch(API + path, { headers: { authorization: `Bearer ${key}`, accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
    d = await r.json().catch(() => null);
  } catch (e) {
    throw new HirifyError((e as Error).name === 'TimeoutError' ? tr('Hirify не ответил за 15 с.', 'Hirify did not answer in 15 s.') : tr('Нет связи с Hirify.', 'No connection to Hirify.'));
  }
  if (r.ok && d?.ok === true) return d.data ?? {};
  if (r.status === 401) throw new HirifyError(tr('Hirify не принимает ключ: он неверный или отозван.', 'Hirify does not accept the key: it is wrong or revoked.'), 401);
  throw new HirifyError(`${tr('Hirify ответил ошибкой', 'Hirify answered with an error')}: HTTP ${r.status}`, r.status);
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', laquo: '«', raquo: '»', hellip: '…', euro: '€', pound: '£', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', bull: '•', middot: '·' };
const named = (k: string) => (Object.hasOwn(NAMED, k) ? NAMED[k] : undefined);
const codePoint = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ');
const decode = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (_, e: string) => (/^#x/i.test(e) ? codePoint(parseInt(e.slice(2), 16)) : e[0] === '#' ? codePoint(parseInt(e.slice(1), 10)) : (named(e) ?? named(e.toLowerCase()) ?? `&${e};`))); // one not in the table stays as written: the model reads it

/** A text of the API (or a page) as plain text: tags out (a paragraph, item or line break keeps its line), entities decoded. */
export function plain(html: string): string {
  return decode(
    html
      .replace(/<li\b[^>]*>/gi, '\n- ')
      .replace(/<h\d[^>]*>/gi, '\n\n')
      .replace(/<br\s*\/?>|<\/(p|div|h\d|ul|ol|section|article|header|footer|li|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The employer's own text, or null. Its field is not documented: the longest text of the answer. */
async function originalText(key: string, slug: string): Promise<string | null> {
  const d = await call(key, `/vacancies/${slug}/original`);
  if (d.available === false) return null;
  const texts = (v: unknown): string[] => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(texts) : []);
  const text = plain(texts(d).sort((a, b) => b.length - a.length)[0] ?? '');
  return text.length >= 200 ? text : null;
}

/** Hirify's banner on the page of a vacancy taken down after complaints (seen 2026-12-02). */
const TAKEN_DOWN = /сняли её с публикации|Подозрительная вакансия|removed it from publication|Suspicious (?:job|vacancy)/i;
/** Hirify's banner on the page of a vacancy closed (seen 2026-12-08): still shown and analysed, "Снята" is suggested. */
const ARCHIVED = /Эта вакансия в архиве|This (?:job|vacancy) is archived/i;

/** The text of a page's markup, scripts and styles left out; its <main> when it has one. */
export function textOfPage(html: string): { title: string; text: string } {
  const clean = html.replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, ' ');
  const main = clean.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? clean.match(/<body\b[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? clean;
  const h1 = clean.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  return { title: h1 ? plain(h1) : '', text: plain(main.replace(/<\/?(span|a|b|i|strong|em)\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, '\n')) };
}

/**
 * The API does not know the vacancy: its page on Hirify, without cookies. Taken down only on Hirify's own word (410 with
 * "Job no longer available" about this very vacancy, or the page's banner); any other failure may be Hirify broken.
 */
async function fromSite(slug: string): Promise<HirifyRead> {
  const r = await fetch(hirifyPage(slug), { signal: AbortSignal.timeout(15_000) }).catch(() => null);
  const status = r?.status ?? 0;
  if (status === 410) {
    const body = (await r!.json().catch(() => null)) as { statusMessage?: string; data?: { vacancy_id?: number } } | null;
    if (/no longer available/i.test(body?.statusMessage ?? '') && String(body?.data?.vacancy_id) === slug.match(/^\d+/)?.[0]) throw new HirifyGone();
  }
  if (status === 200) {
    const { title, text } = textOfPage(await r!.text());
    if (TAKEN_DOWN.test(text)) throw new HirifyGone();
    if (text.length >= 200) return { page: { url: hirifyPage(slug), pageTitle: title, title, company: '', header: title, description: text, source: 'page' }, archived: ARCHIVED.test(text) };
  }
  throw new HirifyError(tr(`API Hirify не знает эту вакансию, а её страницу прочитать не удалось${status ? ` (HTTP ${status})` : ''}.`, `Hirify's API does not know this vacancy, and its page could not be read${status ? ` (HTTP ${status})` : ''}.`), status || undefined);
}

/**
 * The vacancy and its page as if captured from it: the employer's own text when Hirify has it (the user's decision,
 * 2026-12-03: Hirify's description is its AI's retelling), else that retelling. One of the day's 1000 reads (and 1000
 * original texts). `vacancy` is missing when only Hirify's page has it.
 */
export async function readHirifyVacancy(key: string, slug: string): Promise<HirifyRead> {
  // Without it the analysis reads Hirify's retelling: said in the journal (its status, never its text) when the API knows the vacancy.
  let lost = '';
  const own = originalText(key, slug).catch((e) => ((lost = String((e as { status?: number })?.status ?? (e as Error)?.name ?? 'error')), null));
  const vacancy = (await call(key, `/vacancies/${slug.match(/^\d+/)?.[0] ?? slug}`).catch((e) => {
    if ((e as HirifyError).status !== 404) throw e;
    return null;
  })) as HirifyVacancy | null;
  if (!vacancy) return await fromSite(slug);
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const title = str(vacancy.title);
  const company = vacancy.company_masked ? '' : str(vacancy.company);
  const employer = await own;
  if (lost) console.warn(`hirify original ${slug}: not read (${lost})`);
  const description = employer ?? plain(str(vacancy.description));
  if (!description) throw new HirifyError(tr('Hirify не дал текста вакансии.', 'Hirify gave no text of the vacancy.'));
  return { vacancy, original: !!employer, page: { url: hirifyPage(slug), pageTitle: title, title, company, header: [title, company].filter(Boolean).join('\n'), description, source: 'page' } };
}
