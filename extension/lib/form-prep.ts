// The background's side of the forms prepared ahead (shared/form-prep.ts, docs/forms.md): for each recent analysis with a
// score above the threshold, not sent and without an outcome, it finds the employer's form, reads its fields in a
// tab in the back, and has the model answer them. One at a time; each analysis once (a failure is kept, not
// tried again by itself). Nothing is typed into the page here, and nothing is ever sent to the employer.
import { type FormReply, type PreparedForm, askedFields, formPrompt, jobKey, mayPrep, prepForUrl, preparedFor, readFormAnswers, resumeFieldOf, wantsPrep } from '../../shared/form-prep.ts';
import { config } from '../../shared/config.ts';
import { matchAddress } from '../../shared/match.ts';
import { getLang, tr } from '../../shared/i18n.ts';
import type { MemoryEntry } from '../../shared/handoff.ts';
import { messageOf } from '../../shared/problems.ts';
import { RESUMES_FILE } from '../../shared/prompt.ts';
import { canonicalUrl, hostOf, isLinkedIn } from '../../shared/urls.ts';
import { isForm, notSearch, type PrepScan } from './form-apply.ts';
import { hasAnswer } from './form-fill.ts';
import { autoRevealedKey, keepPassed, keptReveals } from './hirify-queue.ts';
import { hirifySlug, revealHirify } from './hirify.ts';
import { CompanionOffline, companionUp, hirifyPrepared } from './companion.ts';
import { duplicateKey, laterMarks, outcomeOf, userMarks } from './duplicates.ts';
import { logProblem, withDetails } from './problems.ts';
import type { Settings } from './settings.ts';
import { waitForLoad } from './source.ts';
import * as store from './store.ts';
import { ON_PHONE } from './platform.ts';

export interface PrepDeps {
  /** The vacancy was sent or given an outcome: nothing to prepare. */
  decided: (id: string) => Promise<boolean>;
  /**
   * Every application by the ids of all its analyses (one vacancy); `accepted`: its resume's changes were accepted lately
   * and it is not sent yet (the user applies).
   */
  applications: () => Promise<{ ids: string[]; accepted: boolean }[]>;
  /** The model's answers (from the browser with an API key, else by the companion). */
  answer: (system: string, user: string) => Promise<FormReply>;
}

const LOAD_MS = 25_000;
/** After the page says it is loaded: its script draws the form. */
const SETTLE_MS = 3000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * A tab in the back of the current window (the user's decision, 2026-12-18): a window of its own, even minimized, took
 * the focus from what the user was typing on Windows.
 */
const openInBack = (url: string) => browser.tabs.create({ url, active: false });

interface FrameScan extends PrepScan {
  frameId: number;
}

/** Every frame's fields (a form is often in one); `click`: press the button to the form in that frame. */
async function scanTab(tabId: number, click?: number): Promise<FrameScan[]> {
  const found =
    click === undefined
      ? await browser.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['/form-prep.js'] })
      : await browser.scripting.executeScript({ target: { tabId, frameIds: [click] }, func: () => (globalThis as { jobpanicPrep?: (c: boolean) => unknown }).jobpanicPrep?.(true) });
  return found.flatMap((f) => (f.result ? [{ ...(f.result as PrepScan), frameId: f.frameId }] : []));
}

/** Not typed: a page often has one of them set by itself (its language, a ticked box). */
const CHOSEN = ['select', 'combobox', 'radio', 'checkbox', 'checkboxes', 'buttons'];

/**
 * The form's fields on the page, following its "Apply" button up to twice; empty when there is none. `text`: what every
 * page on the way says (the form's own may hold labels only). `inUse`: the tab the user works in (✍), never led away from
 * a page where something is typed; with no way on, or something typed, its few fields are the form.
 */
async function findForm(tabId: number, inUse = false): Promise<{ fields: PrepScan['fields']; url: string; text: string }> {
  let text = '';
  for (let hop = 0; ; hop++) {
    await sleep(SETTLE_MS);
    let frames = await scanTab(tabId);
    // What loads only once seen was told to load: read again, once a page.
    if (!frames.some((f) => isForm(f.fields)) && frames.some((f) => f.woken)) {
      await sleep(SETTLE_MS);
      frames = await scanTab(tabId);
    }
    text += `${frames.map((f) => f.text).join('\n')}\n\n`;
    const forms = frames.filter((f) => isForm(f.fields));
    const url = (await browser.tabs.get(tabId)).url ?? '';
    if (forms.length) return { fields: forms.flatMap((f) => f.fields), url, text };
    const way = frames.find((f) => f.frameId === 0 && f.apply) ?? frames.find((f) => f.apply);
    const typed = inUse && frames.some((f) => f.fields.some((x) => !CHOSEN.includes(x.type) && hasAnswer(x.answer)));
    if (!way?.apply || hop >= 2 || typed) return { fields: inUse ? frames.flatMap((f) => f.fields.filter(notSearch)) : [], url, text };
    if (way.apply.href) {
      await browser.tabs.update(tabId, { url: way.apply.href });
      await waitForLoad(tabId, LOAD_MS, url);
    } else {
      await scanTab(tabId, way.frameId);
      await waitForLoad(tabId, 8000, url); // a click may load another page, or only open the form here
    }
  }
}

/** Hirify's reveal for the form: the user's own when there is one, else the background's (one of the day's allowance). */
async function revealFor(s: Settings, slug: string): Promise<{ links: string[]; contacts: string[] }> {
  const { mine, auto } = await keptReveals(slug);
  if (mine ?? auto) return (mine ?? auto)!;
  const r = await revealHirify(s.hirifyKey, slug);
  const kept = { links: r.links, contacts: r.contacts };
  await browser.storage.local.set({ [autoRevealedKey(slug)]: kept });
  return kept;
}

/** The page to look for the form on: Hirify's link, the original found, or the analysis's own. */
function pageOf(row: { url: string }, data: MemoryEntry['data']): string {
  const src = data.source;
  return src?.url && (src.status === 'found' || src.status === 'already_source') ? src.url : row.url;
}

/** A prepared form's key: the analysis's stable id, its session id too when that is another. */
const baseOf = (row: Omit<MemoryEntry, 'data'>) => ({ id: store.stableId(row), ...(row.id !== row.clientId && { sessionId: row.id }), at: new Date().toISOString() });
/** A page whose form may be read: not LinkedIn, which fights scraping. */
const scrapable = (url: string) => /^https?:/.test(url) && !isLinkedIn(url);

async function prepare(s: Settings, row: Omit<MemoryEntry, 'data'>, data: MemoryEntry['data'], deps: PrepDeps): Promise<PreparedForm> {
  const base = baseOf(row);
  const slug = hirifySlug(row.url);
  let reveal: PreparedForm['reveal'];
  let start: string;
  if (slug) {
    if (!s.hirifyKey) return { ...base, status: 'skipped' };
    reveal = await revealFor(s, slug);
    const link = reveal.links.find((l) => !isLinkedIn(l));
    if (!link) return { ...base, status: reveal.links.length ? 'skipped' : 'contacts', reveal };
    start = link;
  } else start = pageOf(row, data);
  if (!scrapable(start)) return { ...base, status: 'skipped', reveal };

  const tab = await openInBack(start);
  let form: Awaited<ReturnType<typeof findForm>>;
  try {
    await waitForLoad(tab.id!, LOAD_MS);
    form = await findForm(tab.id!);
  } finally {
    await browser.tabs.remove(tab.id!).catch(() => {});
  }
  return answered(row, data, deps, form, start, reveal);
}

/** The model's answers to the form found from `start`; `noform` without fields. */
async function answered(row: Omit<MemoryEntry, 'data'>, data: MemoryEntry['data'], deps: PrepDeps, form: Awaited<ReturnType<typeof findForm>>, start: string, reveal?: PreparedForm['reveal']): Promise<PreparedForm> {
  const where = { ...baseOf(row), startUrl: start, formUrl: form.url || start, ...(reveal && { reveal }) };
  if (!form.fields.length) return { ...where, status: 'noform', woken: true };
  const c = config();
  const rules = await store.getRules().catch(() => undefined);
  const v = data.result.vacancy;
  // The rest is asked for by the next ✍.
  const fields = askedFields(form.fields).map(({ key, section, question, type, required, options, hint }) => ({ key, section, question, type, required, ...(options && { options }), ...(hint && { hint }) }));
  const { system, user } = formPrompt({
    facts: c.applicationFacts ?? '', profile: c.profile, resumes: rules?.[RESUMES_FILE],
    vacancy: { company: v.company, title: v.position || v.title, text: row.description, url: where.formUrl, language: v.language }, page: form.text, fields, lang: getLang(),
  });
  const { language, answers, resume_field, costUsd } = await deps.answer(system, user);
  // The model names the resume's file field ('' none, or one that is not a file field).
  const resumeKey = fields.some((f) => f.type === 'file' && f.key === resume_field) ? resume_field : '';
  return { ...where, status: 'ready', language: language || v.language || '', fields: readFormAnswers(fields, answers, language || v.language), resumeKey, costUsd };
}

/**
 * The form read in the user's own tab, no window of its own, no reveal, whatever the score; its answers kept for analysis
 * `id`, so the panel fills them in; an error when the browser does not have the analysis. Two callers:
 * - «↗ Откликнуться» of the vacancy's page (the user's decision, 2026-12-18), `id` the analysis the tab was opened for
 *   (`OpenedFrom`): nothing when it already has a form for this page;
 * - ✍ in the panel (the user's requests, 2026-12-24), with `others`, the analyses whose form is this page's as well: when one of
 *   them (or `id`) has it, only the fields empty now that it does not know are answered and added to it (a later step).
 * Kept only when there is something to fill in; ✍ is told when there is not.
 */
export async function prepareInTab(tabId: number, start: string, id: string, deps: PrepDeps, others?: string[]): Promise<void> {
  if (!scrapable(start)) return;
  const row = (await store.findRow(id)) as Omit<MemoryEntry, 'data'> | undefined;
  const data = row && (await store.getAnswer(row.id));
  if (!row || !data?.result) throw withDetails(new Error(tr('Анализа ещё нет в браузере, попробуйте через несколько секунд.', 'The browser does not have the analysis yet, try again in a few seconds.')), { expected: true });
  await inTurn(async () => {
    const preps = await store.listPreps();
    const known = [store.stableId(row), ...(others ?? [])].map((a) => prepForUrl(preps, start, a)).find((p) => p);
    if (known && !others) return;
    if ((await browser.tabs.get(tabId)).status !== 'complete') await waitForLoad(tabId, LOAD_MS);
    const form = known ? await knownForm(tabId, known) : await findForm(tabId, !!others);
    // Only a form found, which replaces the analysis's form of another page (the user applies here now): none found
    // keeps that one, and leaves the analysis to the background's preparing ahead.
    if (!form.fields.length) {
      if (others) throw withDetails(new Error(tr('Форму на этой странице не нашёл. Откройте её и нажмите ✍ ещё раз.', 'No form found on this page. Open it and press ✍ again.')), { expected: true });
      return;
    }
    if (known) {
      const fields = form.fields.filter((f) => notSearch(f) && !hasAnswer(f.answer) && !preparedFor(known.fields ?? [], f));
      if (!fields.length) return;
      // Files alone need no model: the resume's is known by its name.
      const more = fields.every((f) => f.type === 'file')
        ? { fields: readFormAnswers(fields, []), resumeKey: resumeFieldOf({ ...known, fields: readFormAnswers(fields, []), resumeKey: undefined }), costUsd: 0 }
        : await answered(row, data, deps, { ...form, fields }, start);
      return void (await store.putPrep({ ...known, fields: [...(known.fields ?? []), ...(more.fields ?? [])], resumeKey: resumeFieldOf(known) || more.resumeKey, costUsd: (known.costUsd ?? 0) + (more.costUsd ?? 0) }));
    }
    const p = await answered(row, data, deps, form, start);
    // A few fields may be a sign-in or a subscription: kept beside the analysis's real form, never in its place.
    await store.putPrep(isForm(form.fields) ? p : { ...p, id: `${p.id}:few`, sessionId: p.id });
  });
}

/** The fields on the tab for a form prepared already: a step of it, or, from the job's page, the form its "Apply" leads to. */
async function knownForm(tabId: number, known: PreparedForm): Promise<Awaited<ReturnType<typeof findForm>>> {
  const frames = await scanTab(tabId);
  const fields = frames.flatMap((f) => f.fields);
  const url = (await browser.tabs.get(tabId)).url ?? '';
  if (isForm(fields) || fields.some((f) => preparedFor(known.fields ?? [], f))) return { fields, url, text: frames.map((f) => f.text).join('\n') };
  const form = await findForm(tabId, true);
  // A few fields are a step only on the form's own page, else the job page's own (a subscription).
  return isForm(form.fields) || canonicalUrl(form.url) === canonicalUrl(known.formUrl ?? '') ? form : { ...form, fields: [] };
}

let turn: Promise<void> = Promise.resolve();
/** Forms are prepared one at a time (the background, «↗ Откликнуться», ✍): the next finds a form just made, not paid twice. */
function inTurn(work: () => Promise<void>): Promise<void> {
  return (turn = turn.catch(() => {}).then(work));
}

/**
 * Decided by the user without an application: an outcome or "Later" on the vacancy, or left in the Hirify window (the
 * companion's `passed`, with the browser's copy: the companion off, the copy alone).
 */
async function passedOver(s: Settings): Promise<(url: string) => boolean> {
  const [marks, later, disk] = await Promise.all([userMarks(), laterMarks(), hirifyPrepared(s).then((r) => r.passed ?? [], () => [] as string[])]);
  const passed = new Set(await keepPassed(disk));
  return (url) => {
    const slug = hirifySlug(url);
    return !!outcomeOf(marks, [url]) || !!later[duplicateKey(url)] || (!!slug && passed.has(slug));
  };
}

const WANTED = 'prepWanted';

/** The user is applying to this analysis (any of its ids): its form is prepared whatever its score (shared wantsPrep). */
const wantedIds = async () => ((await browser.storage.local.get(WANTED))[WANTED] ?? {}) as Record<string, string>;
export async function wantPrep(id: string): Promise<void> {
  await browser.storage.local.set({ [WANTED]: { ...(await wantedIds()), [id]: new Date().toISOString() } });
}

/** The analyses to prepare now: wanted by the user, or recent and above the threshold; not prepared yet, not decided. */
async function todo(s: Settings, deps: PrepDeps): Promise<{ row: Omit<MemoryEntry, 'data'>; data: MemoryEntry['data'] }[]> {
  const statusOf = new Map((await store.listPreps()).map((p) => [p.id, p.status]));
  const rows = (await store.listVacancies()) as Omit<MemoryEntry, 'data'>[];
  const wanted = await wantedIds();
  // The analyses of one application are one vacancy. "Accept all changes" (wherever pressed: Word, the dashboard) is
  // the user applying, as "Apply" is.
  const groupOf = new Map<string, number>();
  const accepted = new Set<string>();
  (await deps.applications()).forEach((a, n) => a.ids.forEach((id) => (groupOf.set(id, n), a.accepted && accepted.add(id))));
  const idsOf = (row: Omit<MemoryEntry, 'data'>) => [row.id, ...(row.clientId ? [row.clientId] : [])];
  // One form a vacancy: its analyses are one by its application's group or its page (postingKey), and only the newest
  // one that can be prepared is (rows go newest first); none once one of them has its form (status ready).
  const keysOf = (row: Omit<MemoryEntry, 'data'>) => [
    // A list's address is no one job's (jobKey ''): two vacancies analysed there stay two; nor is one kept apart (matchAddress).
    ...[jobKey(matchAddress(row))].filter(Boolean),
    ...idsOf(row).flatMap((id) => (groupOf.has(id) ? [`group:${groupOf.get(id)}`] : [])),
  ];
  // A form found holds every analysis of the vacancy back; a failed or formless try only the older ones (below), so a
  // newer analysis may try again.
  const taken = new Set(rows.filter((r) => statusOf.get(store.stableId(r)) === 'ready').flatMap(keysOf));
  let passed: ((url: string) => boolean) | undefined; // asks the companion: only once one passes the score
  const out = [];
  for (const row of rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    const keys = keysOf(row);
    if (keys.some((k) => taken.has(k))) continue;
    // Tried already and no form found: the older analyses of the vacancy are not tried one by one after it.
    // Skipped looked at no page (no Hirify key, LinkedIn): it holds no other analysis back.
    const status = statusOf.get(store.stableId(row));
    if (status) {
      if (status !== 'skipped') keys.forEach((k) => taken.add(k));
      continue;
    }
    const byUser = idsOf(row).some((id) => accepted.has(id) || id in wanted);
    if (!(byUser || mayPrep(row))) continue; // the score is in the answer: read only for these
    const data = await store.getAnswer(row.id);
    if (!data?.result || !wantsPrep({ url: row.url, createdAt: row.createdAt, score: data.result.score?.value, wanted: byUser })) continue;
    // The user's own "Apply" is no passing over.
    const address = matchAddress(row);
    if (!byUser && address && (passed ??= await passedOver(s))(address)) continue;
    if (await deps.decided(row.id)) continue;
    keys.forEach((k) => taken.add(k));
    out.push({ row, data });
  }
  return out;
}

let running: Promise<void> | undefined;
let again = false;

/** Prepares what there is to prepare, one at a time; called again while it works, it looks once more at the end. */
export function prepareForms(s: Settings, deps: PrepDeps): Promise<void> {
  if (ON_PHONE) return Promise.resolve(); // no tabs to open there: the laptop's come through the companion (engine.ts syncPreps)
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    // The answers need the companion (the subscription, or no key) and it is off: nothing is opened, all wait for it.
    if (!(s.provider === 'api' && s.apiKey) && !(await companionUp(s, 0))) return;
    do {
      again = false;
      for (const { row, data } of await todo(s, deps)) {
        await inTurn(async () => {
          if ((await store.listPreps()).some((p) => p.id === store.stableId(row))) return; // by the user meanwhile
          let p: PreparedForm;
          try {
            p = await prepare(s, row, data, deps);
          } catch (e) {
            if (e instanceof CompanionOffline) return; // the answer needs the companion: tried again when it is on
            void logProblem('form not prepared', e, { sessionId: store.stableId(row), site: hostOf(row.url) });
            p = { id: store.stableId(row), at: new Date().toISOString(), status: 'failed', error: messageOf(e) };
          }
          await store.putPrep(p);
        });
      }
    } while (again);
  })().finally(() => {
    running = undefined;
  });
  return running;
}
