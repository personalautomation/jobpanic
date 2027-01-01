// The background's side of the forms prepared ahead (shared/form-prep.ts, docs/forms.md): for each analysis with a
// score above the threshold, not sent and without an outcome, it finds the employer's form, reads its fields in a
// tab in the back, and has the model answer them. One at a time; each analysis once (a failure is kept, not
// tried again by itself). Nothing is typed into the page here, and nothing is ever sent to the employer.
import { oneByOne } from '../../shared/once.ts';
import { type FormReply, type FormsStatus, type PreparedForm, askedFields, formPrompt, inRussian, jobKey, prepForUrl, postingKey, preparedFor, readFormAnswers, resumeFieldOf, resumeNamed, wantsPrep, withRace } from '../../shared/form-prep.ts';
import { config } from '../../shared/config.ts';
import { matchAddress } from '../../shared/match.ts';
import { getLang, tr } from '../../shared/i18n.ts';
import type { MemoryEntry } from '../../shared/handoff.ts';
import { messageOf } from '../../shared/problems.ts';
import { RESUMES_FILE } from '../../shared/prompt.ts';
import { hostOf, isLinkedIn } from '../../shared/urls.ts';
import { isForm, type PrepScan } from './form-apply.ts';
import { hasAnswer, isPhone } from './form-fill.ts';
import { autoRevealedKey, keepPassed, keptReveals } from './hirify-queue.ts';
import { hirifySlug, revealHirify } from './hirify.ts';
import { CompanionOffline, companionUp, hirifyPrepared } from './companion.ts';
import { duplicateKey, laterMarks, outcomeOf, userMarks } from './duplicates.ts';
import { logProblem, withDetails } from './problems.ts';
import type { Settings } from './settings.ts';
import { waitForLoad } from './source.ts';
import * as store from './store.ts';
import { noted } from './unfinished.ts';
import { ON_PHONE } from './platform.ts';

export interface PrepDeps {
  /** The vacancy was sent or given an outcome: nothing to prepare. */
  decided: (id: string) => Promise<boolean>;
  /**
   * Every application by the ids of all its analyses (one vacancy); `accepted`: its resume's changes were accepted
   * and it is not sent yet (the user applies); `decided`: sent or given an outcome.
   */
  applications: () => Promise<{ ids: string[]; accepted: boolean; decided: boolean }[]>;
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

/** The page read; when it has no form, once more after what loads only once seen was told to load. */
async function scanAwake(tabId: number): Promise<FrameScan[]> {
  const frames = await scanTab(tabId);
  if (frames.some((f) => isForm(f.fields)) || !frames.some((f) => f.woken)) return frames;
  await sleep(SETTLE_MS);
  return scanTab(tabId);
}

/**
 * The form's fields on the page, following its "Apply" button up to twice; empty when there is none. `text`: what every
 * page on the way says (the form's own may hold labels only).
 */
async function findForm(tabId: number): Promise<{ fields: PrepScan['fields']; url: string; text: string }> {
  let text = '';
  for (let hop = 0; ; hop++) {
    await sleep(SETTLE_MS);
    const frames = await scanAwake(tabId);
    text += `${frames.map((f) => f.text).join('\n')}\n\n`;
    const forms = frames.filter((f) => isForm(f.fields));
    const url = (await browser.tabs.get(tabId)).url ?? '';
    if (forms.length) return { fields: forms.flatMap((f) => f.fields), url, text };
    const way = frames.find((f) => f.frameId === 0 && f.apply) ?? frames.find((f) => f.apply);
    if (!way?.apply || hop >= 2) return { fields: [], url, text };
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
  return { ...(await answered(row, data, deps, form, start)), ...(reveal && { reveal }) };
}

/** The model's answers to the form found from `start`; `noform` without fields. `known`: the form as prepared so far, whose language and answers these keep to. */
async function answered(row: Omit<MemoryEntry, 'data'>, data: MemoryEntry['data'], deps: PrepDeps, form: Awaited<ReturnType<typeof findForm>>, start: string, known?: PreparedForm): Promise<PreparedForm> {
  const where = { ...baseOf(row), startUrl: start, formUrl: form.url || start };
  if (!form.fields.length) return { ...where, status: 'noform', woken: true };
  const c = config();
  const rules = await store.getRules().catch(() => undefined);
  const v = data.result.vacancy;
  // The rest is asked for by the next ✍.
  const fields = askedFields(withRace(form.fields)).map(({ key, section, question, type, required, options, hint }) => ({ key, section, question, type, required, ...(options && { options }), ...(hint && { hint }) }));
  const ask = (more: Pick<Parameters<typeof formPrompt>[0], 'fields' | 'before' | 'only'>) => formPrompt({
    facts: c.applicationFacts ?? '', profile: c.profile, resumes: rules?.[RESUMES_FILE],
    vacancy: { company: v.company, title: v.position || v.title, text: row.description, url: where.formUrl, language: known?.language || v.language }, page: form.text, lang: getLang(), ...more,
  });
  const first = ask({ fields, before: known?.fields });
  const { language, answers: given, resume_field, costUsd: cost } = await deps.answer(first.system, first.user);
  let answers = given;
  let costUsd = cost;
  // Answered in Russian for a page in another language: only those once more; a failure leaves them to the user, as before.
  const only = language || v.language || '';
  const again = inRussian(fields, given, only);
  if (again.length) {
    const p = ask({ fields: again, before: [...(known?.fields ?? []), ...readFormAnswers(fields, given, only)], only });
    try {
      const r = await deps.answer(p.system, p.user);
      const keys = new Set(again.map((f) => f.key));
      answers = [...given.filter((a) => !keys.has(a.key)), ...r.answers.filter((a) => keys.has(a.key))];
      costUsd = (cost ?? 0) + (r.costUsd ?? 0);
    } catch (e) {
      void logProblem('form answers in Russian not asked again', e, { sessionId: store.stableId(row), site: hostOf(where.formUrl) });
    }
  }
  // The model names the resume's file field ('' none, or one that is not a file field).
  const resumeKey = fields.some((f) => f.type === 'file' && f.key === resume_field) ? resume_field : '';
  return { ...where, status: 'ready', language: only, fields: readFormAnswers(fields, answers, only), resumeKey, costUsd };
}

/** The analysis `id` as the browser has it, to answer a form for. */
async function analysisOf(id: string): Promise<{ row: Omit<MemoryEntry, 'data'>; data: MemoryEntry['data'] }> {
  const row = (await store.findRow(id)) as Omit<MemoryEntry, 'data'> | undefined;
  const data = row && (await store.getAnswer(row.id));
  if (!row || !data?.result) throw withDetails(new Error(tr('Анализа ещё нет в браузере, попробуйте через несколько секунд.', 'The browser does not have the analysis yet, try again in a few seconds.')), { expected: true });
  return { row, data };
}

/**
 * «↗ Откликнуться» of the vacancy's page (the user's decision, 2026-12-18): the form is read in the tab the user opened,
 * no window of its own, no reveal, whatever the score; its answers kept for analysis `id`, the one the tab was opened for
 * (`OpenedFrom`), so its panel fills them in. Nothing when the vacancy (any analysis of its application) already has this form; kept only when a form is found.
 */
export async function prepareInTab(tabId: number, start: string, id: string, deps: PrepDeps): Promise<void> {
  if (!scrapable(start)) return;
  const { row, data } = await analysisOf(id);
  await inTurn(async () => {
    const same = (await deps.applications()).find((a) => a.ids.includes(row.id))?.ids ?? [];
    const has = async (url: string) => {
      const all = await store.listPreps();
      return [store.stableId(row), ...same].some((i) => prepForUrl(all, url, i));
    };
    if (await has(start)) return;
    if ((await browser.tabs.get(tabId)).status !== 'complete') await waitForLoad(tabId, LOAD_MS);
    const form = await findForm(tabId);
    if (await has(form.url)) return;
    const p = await answered(row, data, deps, form, start);
    // Only a form found, which replaces the analysis's form of another page (the user applies here now): none found
    // keeps that one, and leaves the analysis to the background's preparing ahead.
    if (p.status === 'ready') await store.putPrep(p);
  });
}

/**
 * ✍ in the panel (the user's requests, 2026-12-24): the fields on the user's tab as it is, however few; nothing on the page is
 * pressed or followed (their decision: an "Apply" may send). The empty ones (and the phone's: `notAnswered`) without an answer are answered and kept: added
 * to the form prepared for this page (of `id` or of `others`, whose form is this page's as well), else as a form of `id`
 * (fewer than three fields: not kept).
 * Returns the form to fill in, null when the tab was left.
 */
export async function answerHere(tabId: number, url: string, id: string, others: string[], deps: PrepDeps): Promise<PreparedForm | null> {
  const none = () => withDetails(new Error(tr('Пустых полей формы на этой странице не нашёл. Откройте форму и нажмите ✍ ещё раз.', 'No empty fields of a form found on this page. Open the form and press ✍ again.')), { expected: true });
  if (!scrapable(url)) throw none();
  const { row, data } = await analysisOf(id);
  return inTurn(async () => {
    const preps = await store.listPreps();
    const known = [store.stableId(row), ...others].map((a) => prepForUrl(preps, url, a)).find((p) => p);
    const isKnown = (f: PrepScan['fields'][number]) => !!known && !!preparedFor(known.fields ?? [], f);
    const frames = await scanAwake(tabId);
    if (postingKey((await browser.tabs.get(tabId)).url ?? '') !== postingKey(url)) return null; // left while it waited for its turn
    const all = frames.flatMap((f) => f.fields);
    const fields = all.filter((f) => (!hasAnswer(f.answer) || isPhone(f)) && !isKnown(f));
    if (!fields.length) {
      if (known && all.some(isKnown)) return known; // maybe prepared while this waited
      throw none();
    }
    // Files alone need no model: the resume's is known by its name.
    const p: PreparedForm = fields.every((f) => f.type === 'file')
      ? { ...baseOf(row), startUrl: url, formUrl: url, status: 'ready', language: '', fields: readFormAnswers(fields, []), resumeKey: resumeNamed(fields)?.key ?? '', costUsd: 0 }
      : await answered(row, data, deps, { fields, url, text: frames.map((f) => f.text).join('\n') }, url, known);
    const knownResume = known && resumeFieldOf(known);
    // The resume's field under a heading that changed has a new key: the one on this page wins over one that is not.
    const resumeKey = all.some((f) => f.key === knownResume) ? knownResume : p.resumeKey || knownResume || ''; // '' none: undefined would make `resumeFieldOf` guess
    const form = known ? { ...known, fields: [...(known.fields ?? []), ...p.fields!], resumeKey, costUsd: (known.costUsd ?? 0) + (p.costUsd ?? 0) } : p;
    // A few fields may be a sign-in or a subscription: filled in, but not kept as the analysis's form.
    if (known || isForm(all)) await store.putPrep(form);
    return form;
  });
}

/** Forms are prepared one at a time (the background, «↗ Откликнуться», ✍): the next finds a form just made, not paid twice. */
const inTurn = oneByOne();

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

/** The scores read, by the analysis's id: they never change, and the whole history is looked at each time. */
const scores = new Map<string, number | undefined>();
async function scoreOf(id: string): Promise<number | undefined> {
  if (!scores.has(id)) {
    const data = await store.getAnswer(id);
    if (!data?.result) return undefined; // not here yet
    scores.set(id, data.result.score?.value);
  }
  return scores.get(id);
}

/** The analyses to prepare now, those the user applies to first: wanted by the user, or above the threshold; not prepared yet, not decided. */
async function todo(s: Settings, deps: PrepDeps): Promise<{ row: Omit<MemoryEntry, 'data'>; data: MemoryEntry['data'] }[]> {
  const statusOf = new Map((await store.listPreps()).map((p) => [p.id, p.status]));
  const rows = (await store.listVacancies()) as Omit<MemoryEntry, 'data'>[];
  const wanted = await wantedIds();
  // The analyses of one application are one vacancy. "Accept all changes" (wherever pressed: Word, the dashboard) is
  // the user applying, as "Apply" and opening the resume (`wanted`) are: the accept and the resume count for all of them, and the one clicked is tried first.
  const groupOf = new Map<string, number>();
  const applying = new Set<string>();
  const closed = new Set<string>();
  (await deps.applications()).forEach((a, n) => {
    a.ids.forEach((id) => groupOf.set(id, n));
    const set = a.decided ? closed : a.accepted || a.ids.some((id) => id in wanted) ? applying : undefined;
    a.ids.forEach((id) => set?.add(id));
  });
  const idsOf = (row: Omit<MemoryEntry, 'data'>) => [row.id, ...(row.clientId ? [row.clientId] : [])];
  // One form a vacancy: its analyses are one by its application's group or its page (postingKey), and only the newest
  // one that can be prepared is (rows go newest first, after the one clicked and not tried yet); none once one of them has its form (status ready).
  const keysOf = (row: Omit<MemoryEntry, 'data'>) => [
    // A list's address is no one job's (jobKey ''): two vacancies analysed there stay two; nor is one kept apart (matchAddress).
    ...[jobKey(matchAddress(row))].filter(Boolean),
    ...idsOf(row).flatMap((id) => (groupOf.has(id) ? [`group:${groupOf.get(id)}`] : [])),
  ];
  // A form found holds every analysis of the vacancy back; a failed or formless try only the older ones (below), so a
  // newer analysis may try again. One sent or given an outcome holds the others back too, unless the user applies again.
  const taken = new Set(rows.filter((r) => statusOf.get(store.stableId(r)) === 'ready').flatMap(keysOf));
  const done = new Set(rows.filter((r) => idsOf(r).some((id) => closed.has(id))).flatMap(keysOf));
  let passed: ((url: string) => boolean) | undefined; // asks the companion: only once one passes the score
  const out = [];
  const clicked = (row: Omit<MemoryEntry, 'data'>) => Number(idsOf(row).some((id) => id in wanted) && !statusOf.has(store.stableId(row)));
  for (const row of [...rows].sort((a, b) => clicked(b) - clicked(a) || b.createdAt.localeCompare(a.createdAt))) {
    const keys = keysOf(row);
    if (keys.some((k) => taken.has(k))) continue;
    // Tried already and no form found: the older analyses of the vacancy are not tried one by one after it (one clicked on came before).
    // Skipped looked at no page (no Hirify key, LinkedIn): it holds no other analysis back.
    const status = statusOf.get(store.stableId(row));
    if (status) {
      if (status !== 'skipped') keys.forEach((k) => taken.add(k));
      continue;
    }
    const byUser = idsOf(row).some((id) => applying.has(id) || id in wanted);
    if (!byUser && keys.some((k) => done.has(k))) continue;
    if (!wantsPrep({ url: row.url, score: byUser ? undefined : await scoreOf(row.id), wanted: byUser })) continue;
    // The user's own "Apply" is no passing over.
    const address = matchAddress(row);
    if (!byUser && address && (passed ??= await passedOver(s))(address)) continue;
    if (await deps.decided(row.id)) continue; // marks still waiting too
    const data = await store.getAnswer(row.id);
    if (!data?.result) continue;
    keys.forEach((k) => taken.add(k));
    out.push({ row, data, byUser });
  }
  return out.sort((a, b) => Number(b.byUser) - Number(a.byUser));
}

let running: Promise<void> | undefined;
let again = false;
/** The analysis whose form is being prepared (`prepareForms`). */
let current: { id: string; name: string } | undefined;
const nameOf = ({ result: { vacancy: v } }: MemoryEntry['data']) => [v.position || v.title, v.company].filter(Boolean).join(' · ');

/** The answers need the companion (the subscription, or no key) and it is off. */
const noAnswers = async (s: Settings) => !(s.provider === 'api' && s.apiKey) && !(await companionUp(s, 0));

/** The state shown on the settings page. */
export async function formsStatus(s: Settings, deps: PrepDeps): Promise<FormsStatus> {
  const [rows, preps, companionOff, alarm] = await Promise.all([todo(s, deps), store.listPreps(), noAnswers(s), browser.alarms?.get('form-prep')]);
  const counts: FormsStatus['counts'] = { ready: 0, contacts: 0, noform: 0, skipped: 0, failed: 0 };
  for (const p of preps) counts[p.status]++;
  return {
    now: current?.name,
    waiting: rows.filter(({ row }) => row.id !== current?.id).map(({ data }) => nameOf(data)),
    companionOff, counts,
    nextAt: alarm && new Date(alarm.scheduledTime).toISOString(),
  };
}

/**
 * Prepares what there is to prepare, one at a time. What is left is looked for anew before each: one the user applies to
 * meanwhile goes next, one decided meanwhile is left out. Called again while it works, it looks once more at the end.
 */
export function prepareForms(s: Settings, deps: PrepDeps): Promise<void> {
  if (ON_PHONE) return Promise.resolve(); // no tabs to open there: the laptop's come through the companion (engine.ts syncPreps)
  if (running) {
    again = true;
    return running;
  }
  running = noted('forms', async () => {
    if (await noAnswers(s)) return; // nothing is opened, all wait for the companion
    const tried = new Set<string>(); // one that waits for the companion is not stored: once a run
    for (;;) {
      again = false;
      const next = (await todo(s, deps)).find(({ row }) => !tried.has(row.id));
      if (!next) {
        if (again) continue;
        return;
      }
      const { row, data } = next;
      tried.add(row.id);
      await inTurn(async () => {
        if ((await store.listPreps()).some((p) => p.id === store.stableId(row))) return; // by the user meanwhile
        let p: PreparedForm;
        current = { id: row.id, name: nameOf(data) };
        try {
          p = await prepare(s, row, data, deps);
        } catch (e) {
          if (e instanceof CompanionOffline) return; // the answer needs the companion: tried again when it is on
          void logProblem('form not prepared', e, { sessionId: store.stableId(row), site: hostOf(row.url) });
          p = { id: store.stableId(row), at: new Date().toISOString(), status: 'failed', error: messageOf(e) };
        } finally {
          current = undefined;
        }
        await store.putPrep(p);
      });
    }
  }).finally(() => {
    running = undefined;
  });
  return running;
}
