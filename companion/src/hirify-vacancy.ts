// A vacancy of the Hirify queue read by the companion (the queue prepared ahead, hirify-prepare.ts): the official Agent
// API with the user's own key (https://api.hirify.me/api/agent/openapi.json), never the site's cookies (Hirify's terms).
// The contract leaves the answers open; the fields are those Hirify's own CLI reads (npm hirify-cli). The texts of the
// answers hold contacts: errors carry only fixed words and the status.
import { timed } from './perf.ts';
import { tr } from '../../shared/i18n.ts';
import { type HirifyRead, type HirifyVacancy, hirifyPage, originalOf, plain } from '../../shared/hirify.ts';

const API = 'https://api.hirify.me/api/agent';
/** Hirify can be slow (10-15 s an answer, seen 2026-12-29). */
const WAIT_MS = 30_000;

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

/** `body`: a POST (Hirify's own reason of a refusal is then said: "already applied"). */
export async function call(key: string, path: string, body?: object): Promise<any> {
  if (!/^[\x21-\x7e]+$/.test(key)) throw new HirifyError(tr('В ключе Hirify есть лишние символы.', 'The Hirify key has characters that cannot be in a key.'));
  let r: Response;
  let d: any;
  try {
    const post = body && { method: 'POST', body: JSON.stringify(body) };
    r = await timed('Hirify API', () => fetch(API + path, { headers: { authorization: `Bearer ${key}`, accept: 'application/json', ...(post && { 'content-type': 'application/json' }) }, ...post, signal: AbortSignal.timeout(WAIT_MS) }));
    d = await r.json().catch((e: Error) => {
      if (e.name === 'TimeoutError') throw e; // cut off while it was read
      return null;
    });
  } catch (e) {
    throw new HirifyError((e as Error).name === 'TimeoutError' ? tr('Hirify не ответил за 30 с.', 'Hirify did not answer in 30 s.') : tr('Нет связи с Hirify.', 'No connection to Hirify.'));
  }
  if (r.ok && d?.ok === true) return d.data ?? {};
  if (r.status === 401) throw new HirifyError(tr('Hirify не принимает ключ: он неверный или отозван.', 'Hirify does not accept the key: it is wrong or revoked.'), 401);
  const why = body && (d?.error?.notice?.message ?? d?.error?.message);
  throw new HirifyError(`${tr('Hirify ответил ошибкой', 'Hirify answered with an error')}: HTTP ${r.status}${typeof why === 'string' ? `, ${why}` : ''}`, r.status);
}

/** The employer's own text, or null. */
async function originalText(key: string, slug: string): Promise<string | null> {
  return originalOf(await call(key, `/vacancies/${slug}/original`));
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
  // Its text too: it can be cut off after the answer began.
  const r = await timed('Hirify page', async () => {
    const page = await fetch(hirifyPage(slug), { signal: AbortSignal.timeout(WAIT_MS) });
    return { status: page.status, body: await page.text() };
  }).catch(() => null);
  const status = r?.status ?? 0;
  if (status === 410) {
    let body: { statusMessage?: string; data?: { vacancy_id?: number } } | null = null;
    try {
      body = JSON.parse(r!.body);
    } catch { /* not Hirify's own word */ }
    if (/no longer available/i.test(body?.statusMessage ?? '') && String(body?.data?.vacancy_id) === slug.match(/^\d+/)?.[0]) throw new HirifyGone();
  }
  if (status === 200) {
    const { title, text } = textOfPage(r!.body);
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
