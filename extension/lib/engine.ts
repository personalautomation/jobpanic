// Runs in the background, not in the panel: closing the panel must not lose an answer already paid for.
// The analysis itself needs no companion (Ubuntu): the rules and the earlier analyses are kept here, the
// model is called directly. The companion gets every analysis afterwards, when it is running.
import { emailsIn, unmasked } from '../../shared/mail-address.ts';
import { telegramToApply } from '../../shared/telegram.ts';
import { syncUserData } from './user-data.ts';
import Anthropic from '@anthropic-ai/sdk';
import { type ModelResult, renderReport, resultSchema, verdictsOf } from '../../shared/analysis.ts';
import { builtInRule, editRules, keepConfig, loadUserConfig, storedConfig } from './user-config.ts';
import { config } from '../../shared/config.ts';
import { boardCandidates } from './boards.ts';
import { type ModelFormReply, type PreparedForm, formSchema, prepForUrl } from '../../shared/form-prep.ts';
import { ON_PHONE } from './platform.ts';
import { type PrepDeps, answerHere, formsStatus, prepareForms, prepareInTab, wantPrep } from './form-prep.ts';
import { namesGiven, type SentBefore, sentTo } from '../../shared/company.ts';
import { callApi, chatParams, checkRefusal } from '../../shared/api.ts';
import { type Block, type Chat, type ChatContext, type ChatTurn, chatIntro, chatMessages, hasThinking, savedTurn } from '../../shared/chat.ts';
import { type Mark, applyMark, inOrder, sentByProof } from '../../shared/marks.ts';
import { mergeNotes } from '../../shared/notes.ts';
import { once, oneByOne } from '../../shared/once.ts';
import { rawCost, sumCosts } from '../../shared/price.ts';
import { type Handoff, type MemoryEntry, processRaw } from '../../shared/handoff.ts';
import { type Lang, getLang, setLang, tr } from '../../shared/i18n.ts';
import { type Analysed, apartAddress, matchAddress, matchAnalysed, repeatByOf, pageKey, tooShort } from '../../shared/match.ts';
import { addressOnly, findRepeat, collides, collisionRule, listRule, withCollision } from '../../shared/collision.ts';
import { RULE_FILES, type Rules, buildPromptFrom, isRules } from '../../shared/prompt.ts';
import { WEB_SCHEMA, WEB_SYSTEM, type WebAnswer, type WebSearch, type WebVacancy, webPrompt, webSearch } from '../../shared/source.ts';
import { messageOf, withLog } from '../../shared/problems.ts';
import { type UrlRule, canonicalUrl, hostOf, withRole } from '../../shared/urls.ts';
import { URL_ID_SCHEMA, type UrlIdAnswer, type UrlIdReply, urlIdPrompt } from '../../shared/url-id.ts';
import { analysisIds, type AnalyzeResponse, type Application, CompanionOffline, type HistoryData, type SavedVacancy, type SessionMeta, answerFormThere, askUrlIdThere, folders, pushSettings, request } from './companion.ts';
import type { AheadReply, Analyzed, CardScore, ChatQuestion, ChatReply, ChatState, Dashboard, DashboardReply, Checked, EngineRequest, History, KnownStatus, LocalAnswer, Refused, Saved } from './engine-client.ts';
import type { PageCapture } from './extract.ts';
import { logProblem, sendProblems, withDetails } from './problems.ts';
import { type Settings, loadSettings } from './settings.ts';
import * as store from './store.ts';
import type { Revision } from './store.ts';
import { CODE } from './version.ts';
import { logTiming, sendTimings, timed } from './perf.ts';
import { noted } from './unfinished.ts';
import { opName } from './engine-client.ts';

// The rules as they were at the build, used until the companion has been reached once.
const BUILT_IN = Object.fromEntries(RULE_FILES.map((f) => [f, builtInRule(f)])) as Rules;

/** Null: the companion is not running, or its answer did not come (in time, or whole: logged). Throws when it answers with an error. */
const companion = <T>(s: Settings, path: string, body?: unknown, lang?: Lang): Promise<T | null> =>
  request<T>(s, path, body, lang, 15_000).catch((e) => {
    if (e instanceof CompanionOffline) return null;
    throw e;
  });

async function recall(page: PageCapture, since?: string): Promise<LocalAnswer | null> {
  if (tooShort(page)) return null;
  const rows = await store.listVacancies();
  // Found by its address alone, its text another: analysed, then the titles tell (a collision of ids, shared/collision.ts).
  const { repeat: match, apart: shared } = findRepeat(matchAnalysed(rows, page), page.url, since);
  if (!match) return null;
  const data = await store.getAnswer(match.sessionId);
  const row = rows.find((r) => r.id === match.sessionId);
  // Its own address kept apart, or this page another vacancy's address too.
  const apart = (row && apartAddress(row)) ?? shared;
  return data ? { ...data, clientId: row?.clientId, cached: true, cachedAt: match.createdAt, cachedBy: repeatByOf(match), ...(apart && { apart }) } : null;
}

/** After the analysis: a saved one found by its address alone whose role (the models' titles) is another one: a collision of
 * ids (shared/collision.ts). */
async function collidingWith(page: PageCapture, title: string): Promise<Analysed | undefined> {
  const rows = await store.listVacancies();
  for (const m of matchAnalysed(rows, page).filter((m) => addressOnly(m, page.url))) {
    const old = rows.find((r) => r.id === m.sessionId);
    if (old && collides(m, title, (await store.getAnswer(m.sessionId))?.result.vacancy.title ?? '', page.url)) return old;
  }
}

/** The rule the model gives the existing record, added to the browser's configuration by itself and sent to the companion,
 * for the pages to come; what the call cost (null: none made). When the model or the companion fails, the address alone is made
 * a list (listRule). The new analysis is kept apart whatever happens here (`apart`). */
async function settleCollision(s: Settings, old: { url: string; text: string }, url: string): Promise<number | null> {
  let rule: UrlRule | null;
  let cost: number | null = null;
  let mine: Awaited<ReturnType<typeof storedConfig>> = undefined;
  try {
    // Before the first sync no rule can be kept (editRules): no paid call.
    mine = await storedConfig();
    if (!mine) return null;
    ({ rule, costUsd: cost } = await collisionRule(old, url, (u, text) => askUrlId(s, u, text, false)));
  } catch (e) {
    void logProblem('id collision not settled', e, { site: hostOf(url) });
    rule = listRule(url);
  }
  if (!mine) return cost;
  const rules = rule && withCollision(mine.urlRules ?? [], rule);
  if (rules)
    try {
      await editRules(() => rules);
      await syncConfig(s);
    } catch (e) {
      void logProblem('id collision not settled', e, { site: hostOf(url) });
    }
  return cost;
}

/** Another role on a saved analysis's address (`apart`): its address is kept, but finds and joins nothing (matchAddress). */
const entryOf = (item: Pick<Handoff, 'page' | 'at' | 'clientId' | 'apart' | 'ahead'>, data: MemoryEntry['data']): MemoryEntry => ({
  id: data.sessionId, clientId: item.clientId, url: canonicalUrl(item.page.url), address: item.page.url, ...(item.apart && { apart: true }), ...(item.ahead && { ahead: true }), createdAt: item.at, description: item.page.description.trim(), data,
});

/** Analyses whose collision is being settled: not sent before the rule and its cost are in (flush skips them). */
const settling = new Set<string>();

/**
 * The key is the user's own and stays in their browser. Without its own log: the SDK prints an event of the
 * stream that it cannot read, which is the model's text.
 */
const claude = (s: Settings) => new Anthropic({ apiKey: s.apiKey, dangerouslyAllowBrowser: true, logLevel: 'off' });

/**
 * Streaming: Chrome stops a background worker whose fetch has no response for 30 s, and a stream starts
 * responding at once.
 */
function sender(s: Settings, onText: (t: string) => void = () => {}) {
  const client = claude(s);
  return (params: any) =>
    timed('step', `Claude API ${params.model} ${params.output_config?.effort ?? ''}${params.tools ? ' web' : ''}`, (parts) => {
      const start = performance.now();
      return client.beta.messages.stream(params).on('text', (t) => ((parts['to the first text'] ??= performance.now() - start), onText(t))).finalMessage();
    });
}

/**
 * Why the API refused the call before any work (e.g. the organisation does not allow calls from a browser):
 * nothing was paid, the companion can make the same call. Undefined: another error.
 */
const refusal = (e: unknown) => (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError ? e.message : undefined);

async function analyze(s: Settings, page: PageCapture, sourceOf?: string, ahead?: boolean): Promise<Analyzed> {
  const item: Handoff = {
    clientId: crypto.randomUUID(), at: '', lang: getLang(), page, system: '', user: '',
    model: s.model, effort: s.effort, durationMs: 0, sourceOf, ...(ahead && { ahead }),
  };
  const failed = async (error: string, e: unknown): Promise<Analyzed> => {
    await logProblem('analysis failed', e, { site: hostOf(page.url), sessionId: item.clientId });
    item.at = new Date().toISOString();
    item.error = error;
    item.ahead = undefined; // a failed one stays in History
    // Queued for the log only: page.html shows what was wrong with the page.
    await store.addAnalysis(item).catch((e) => logProblem('failed analysis not queued', e));
    void flush().catch(() => {});
    return { error };
  };
  const short = tooShort(page);
  if (short) return failed(short, withLog(new Error(short), `no job description on the page (${page.source}, ${page.description.trim().length} characters)`));

  const saved = await store.getRules().catch(() => undefined);
  const rules = isRules(saved) ? saved : BUILT_IN;
  Object.assign(item, { rules, config: config(), ...buildPromptFrom(rules, page, item.lang) });
  const started = Date.now();
  try {
    item.raw = (
      await callApi<ModelResult>(sender(s), { model: s.model, effort: s.effort, system: item.system, user: item.user, schema: resultSchema() })
    ).raw;
    item.durationMs = Date.now() - started;
    item.at = new Date().toISOString();
    const processed = processRaw(item.raw, item.config);
    // Another role on a saved analysis's address: kept apart (a broken memory must not lose the paid answer).
    const old = await collidingWith(page, processed.result.vacancy.title).catch((e) => void logProblem('id collision not settled', e, { site: hostOf(page.url) }));
    if (old) item.apart = { costUsd: null };
    item.page = { ...page, url: withRole(page.url, processed.result.vacancy) };
    const data = { sessionId: item.clientId, sessionPath: '', model: (item.raw as { model: string }).model, ...processed, report: renderReport(processed) };
    // The answer is shown even when it could not be stored (a full disk).
    const context: ChatContext = {
      system: item.system, user: item.user, model: data.model, effort: item.effort, report: data.report,
      answer: (item.raw as { content: Block[] }).content,
    };
    // Stored and queued first (the paid answer is kept), held from the queue while the existing record's rule is settled; its
    // cost the analysis's.
    if (old) settling.add(item.clientId);
    const unsaved = await store.addAnalysis(item, entryOf(item, data), context).then(() => undefined, (e) => (void logProblem('analysis not stored', e, { sessionId: item.clientId }), true));
    if (old && item.apart)
      try {
        item.apart.costUsd = await settleCollision(s, { url: old.address || old.url, text: old.description }, page.url);
        if (!unsaved && item.apart.costUsd !== null) await store.addAnalysis(item).catch((e) => logProblem('analysis not stored', e, { sessionId: item.clientId }));
      } catch (e) {
        void logProblem('id collision not settled', e, { site: hostOf(page.url) }); // the paid answer stays shown and queued
      } finally {
        settling.delete(item.clientId);
      }
    if (!unsaved) prepLater(s); // its form, when its score is high enough
    return { data: { ...data, clientId: item.clientId, cached: false, ...(old && { apart: item.page.url }) }, unsaved };
  } catch (e) {
    item.durationMs = Date.now() - started;
    item.raw ??= (e as { raw?: unknown }).raw; // paid for, but not readable: for the log and the cost
    const useCompanion = refusal(e);
    if (useCompanion) {
      void logProblem('the API refused the browser: analysis', e);
      return { useCompanion };
    }
    return failed(messageOf(e), e);
  }
}

/** The panel may be reopened while the answer is on its way. */
const analyzeOnce = (s: Settings, page: PageCapture, sourceOf?: string, ahead?: boolean) =>
  once(['analyze', ...pageKey(page), sourceOf, s.model, s.effort, getLang()], () => analyze(s, page, sourceOf, ahead));

/** An analysis the user sees now: one made ahead comes to the dashboard. Never in the way of showing it. */
async function shown<T extends { clientId?: string; sessionId: string } | null | undefined>(a: T): Promise<T> {
  if (a) await store.shownNow(a.sessionId).catch((e) => logProblem('analysis not marked shown', e, { sessionId: a.sessionId }));
  return a;
}

// ---- A LinkedIn job search analysed ahead (lib/linkedin-list.ts)

/** The scores of the vacancies at these addresses analysed before, by address; the newest analysis of each. */
async function scores(urls: string[]): Promise<Record<string, CardScore>> {
  const rows = (await store.listVacancies()).filter(matchAddress).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const newest = new Map(rows.map((r) => [canonicalUrl(matchAddress(r)), r])); // the last one wins
  const out: Record<string, CardScore> = {};
  for (const url of urls) {
    const row = newest.get(canonicalUrl(url));
    const a = row && (await store.getAnswer(row.id));
    if (a) out[url] = { score: a.result.score?.value };
  }
  return out;
}

/** One card's vacancy: known by its address or text, else analysed without being shown. */
async function analyzeAhead(s: Settings, page: PageCapture): Promise<AheadReply> {
  const known = await recall(page);
  if (known) return { score: known.result.score?.value };
  if (s.provider !== 'api' || !s.apiKey) return { useCompanion: '' };
  const r = await analyzeOnce(s, page, undefined, true);
  if (!('data' in r)) return r;
  flushLater();
  return { score: r.data.result.score?.value };
}

/** By the stable id: the analysis may get its session id while the search is on its way. */
async function searchWebOnce(s: Settings, id: string, v: WebVacancy): Promise<WebSearch | Refused> {
  const row = await store.findRow(id).catch(() => undefined); // a broken memory must not stop the search
  return once(['web', row ? store.stableId(row) : id], () => searchWeb(s, id, v, row?.id ?? id));
}

// One at a time: what one flush is sending, another must not send too.
const oneAtATime = oneByOne((ms) => ms >= 100 && logTiming('queue', 'background', ms));

/**
 * Those whose analysis is not in the queue. The queue is read last: an analysis is there before anything that
 * belongs to it, and the companion takes an id it does not know for a deleted analysis.
 */
async function notQueued<T extends { id: string }>(list: Promise<T[]>): Promise<T[]> {
  const items = await list;
  const queued = new Set(await store.listOutboxIds());
  return items.filter((x) => !queued.has(x.id));
}

/** Whether all of them are settled. */
async function sendMarks(s: Settings, which: (m: Mark) => boolean = () => true): Promise<boolean> {
  const marks = inOrder(await notQueued(store.listMarks())).filter(which);
  if (!marks.length) return true;
  try {
    const r = await companion<{ settled: Mark[]; applications: Application[] }>(s, '/marks', { marks, settings: folders(s) });
    if (!r) return false;
    await store.putApplications(r.applications, r.settled);
    if (r.settled.length === marks.length) return true;
    // Without their number: one lasting failure is one entry.
    void logProblem('marks not applied by the companion', new Error('some wait, see its journal'));
  } catch (e) {
    void logProblem('marks not saved by the companion', e);
  }
  return false;
}

/** Marks, forms, chat turns and searches, after the analyses they belong to. One failed sending must not stop another. */
async function flushRest(s: Settings): Promise<void> {
  await sendMarks(s);
  await sendForms(s);
  for (const chat of (await notQueued(store.listChats())).filter((c) => c.turns.length > c.saved))
    try {
      const turns = chat.turns.map(savedTurn);
      if (!(await companion(s, '/chat', { id: chat.id, turns, settings: folders(s) }))) return;
      await store.chatSaved(chat.id, turns.length);
    } catch (e) {
      void logProblem('chat not saved by the companion', e, { sessionId: chat.id });
    }
  for (const search of await notQueued(store.listSearches()))
    try {
      const { source: result, web } = search.parts;
      if (!(await companion(s, `/sessions/${encodeURIComponent(search.id)}/source`, { ...folders(s), result, web }))) return;
      await store.dropSearch(search);
    } catch (e) {
      void logProblem('search not saved by the companion', e, { sessionId: search.id });
    }
}

/** The forms the user filled in, after the analyses they belong to (the companion then knows their sessions). */
async function sendForms(s: Settings): Promise<void> {
  const forms = (await store.listForms()).map((form) => ({ id: form.owner?.id ?? '', form }));
  for (const { form } of await notQueued(Promise.resolve(forms)))
    try {
      const { id, rev, ...saved } = form;
      if (!(await companion(s, '/forms', { form: saved, settings: folders(s) }))) return;
      await store.dropForm(form);
    } catch (e) {
      void logProblem('form not saved by the companion', e, { sessionId: form.owner?.id, site: hostOf(form.record.url) });
    }
}

/** A form changes with every answer: one sending waits in the queue, and takes what is there when its turn comes. */
let formsWait = false;
function flushForms(): void {
  if (formsWait) return;
  formsWait = true;
  void keepAwake(() =>
    oneAtATime(async () => {
      formsWait = false;
      await sendForms(await loadSettings());
    }),
  ).catch((e) => logProblem('forms not sent', e));
}

/** The problems and the times. Its own failure is not a problem to log: that would start it again. */
const postProblems = async (s: Settings) => {
  await sendProblems(async (problems) => !!(await companion(s, '/problems', { problems, settings: folders(s) }))).catch(() => {});
  await sendTimings(async (timings) => !!(await companion(s, '/perf', { timings, settings: folders(s) }))).catch(() => {});
};

async function fetchHistory(s: Settings): Promise<boolean> {
  const h = await companion<HistoryData>(s, '/history', folders(s));
  if (h) await store.putHistory(h);
  return !!h;
}

/** Sends the queued analyses to the companion, oldest first, then the rest. Returns the answers it gave, by clientId. */
const flush = () =>
  oneAtATime(async () => {
    const s = await loadSettings();
    const answers = new Map<string, AnalyzeResponse>();
    const items = (await store.listOutbox()).sort((a, b) => a.at.localeCompare(b.at));
    const waiting = new Set<string | undefined>(items.map((i) => i.clientId));
    let marksGo = true;
    for (const item of items) {
      // The companion can name the session of the aggregator's analysis only when it has it.
      if (waiting.has(item.sourceOf) || settling.has(item.clientId)) continue;
      // Its answer names the applications already sent. Only what was sent: the other marks may follow a sent mark of
      // an analysis still in the queue. After a failure not again: the analyses must not wait for the marks.
      marksGo &&= await sendMarks(s, (m) => m.kind === 'applied' && m.value);
      try {
        const r = await companion<{ sessionId: string; answer?: AnalyzeResponse }>(s, '/handoff', { item, settings: folders(s) }, item.lang);
        if (!r) break; // not running: the rest waits too
        if (!r.sessionId) throw new Error('no session id in the answer');
        if (r.answer) answers.set(item.clientId, r.answer);
        // Kept apart by the companion too (it may know an analysis the browser does not).
        await store.handedOff(item.clientId, r.answer && entryOf({ ...item, apart: item.apart ?? (r.answer.apart ? { costUsd: null } : undefined) }, pick(r.answer)));
        waiting.delete(item.clientId);
      } catch (e) {
        // Stays in the queue; the others must not wait for it.
        void logProblem('analysis not saved by the companion', e, { sessionId: item.clientId });
      }
    }
    await flushRest(s);
    void oneAtATime(() => postProblems(s)); // after this one: the panel's answer does not wait for the logs
    return answers;
  });

const pick = ({ sessionId, sessionPath, model, result, template, warnings, report, source }: AnalyzeResponse): MemoryEntry['data'] =>
  ({ sessionId, sessionPath, model, result, template, warnings, report, source });

/** A search the companion has not got yet is only here. */
const withSource = async (a: AnalyzeResponse): Promise<AnalyzeResponse> => ({ ...a, source: a.source ?? (await store.getAnswer(a.sessionId))?.source ?? null });

/** The companion's version of an analysis just made here (its session id, folder, status). */
async function save(clientId: string): Promise<Saved> {
  // Marked while it waited for the companion: the marks go after it, so its answer does not have them, the browser's copy does.
  const marked = (await store.listMarks()).some((m) => m.id === clientId);
  const answer = (await flush()).get(clientId);
  if (answer) {
    const application = (marked && (await status(answer.sessionId)).application) || answer.previous.application;
    return { answer: await withSource({ ...answer, previous: { ...answer.previous, application } }) };
  }
  // Another flush may have sent it already: then the companion finds it as any other repeat.
  const waiting = (await store.listOutboxIds()).includes(clientId);
  return waiting ? { offline: true } : { sent: true };
}

/** What the companion knows about a repeat found here. */
async function check(s: Settings, page: PageCapture, since = ''): Promise<Checked> {
  await flush();
  const r = await companion<{ missing?: boolean; answer?: AnalyzeResponse }>(s, '/repeat', { page, settings: folders(s), since });
  if (!r) return { offline: true };
  if (r.answer) return { answer: await withSource(await shown(r.answer)) };
  // Deleted from the log. An analysis still in the queue was never there: it is kept.
  // Never one found by its address alone (the companion does not answer it as a repeat): it is not deleted.
  const rows = await notQueued(store.listVacancies());
  const gone = matchAnalysed(rows, page).filter((m) => m.same && m.createdAt >= since && !addressOnly(m, page.url)).map((m) => m.sessionId);
  await store.forget(gone);
  return gone.length ? { missing: true } : { offline: true };
}

/** Queued as soon as the model answers: the panel may be closed, the search is paid for. Then it is used again. */
async function searchWeb(s: Settings, id: string, v: WebVacancy, answerId: string): Promise<WebSearch | Refused> {
  // Read also when there is none: one asked for at the same time joins this search before it can end. A broken
  // memory must not stop it here either.
  const saved = await store.getAnswer(answerId).catch(() => undefined);
  if (saved?.web) return saved.web;
  try {
    const web = webSearch(
      await callApi<WebAnswer>(sender(s), {
        model: s.sourceModel || s.model, effort: 'low', system: WEB_SYSTEM, user: webPrompt(v), schema: WEB_SCHEMA, web: true,
      }),
    );
    await store.addSearch(id, { web }).catch((e) => logProblem('web search not stored', e, { sessionId: id }));
    flushLater();
    return web;
  } catch (e) {
    const useCompanion = refusal(e);
    if (!useCompanion) throw e;
    void logProblem('the API refused the browser: web search', e);
    return { useCompanion };
  }
}

const searchBoards = (s: Settings, company: string, title: string) =>
  boardCandidates(company, title, async (boards, t) => (await companion<{ jobs: { title: string; url: string }[] }>(s, '/source/workday', { boards, title: t }))?.jobs ?? []);

/** The user's configuration: the browser's copy goes, the newer of the two comes back (an older companion has no such route). */
async function syncConfig(s: Settings): Promise<void> {
  const mine = await storedConfig();
  await keepConfig(await companion<unknown>(s, '/config', { settings: folders(s), ...(mine && { config: mine }) }).catch((e) => void logProblem('configuration not synced', e)));
}

/**
 * Brings the copies up to date: sends the queue, takes the rules and the analyses made elsewhere. False: the
 * companion did not answer.
 */
async function sync(s: Settings): Promise<boolean> {
  // The configuration before the queue: a rule added meanwhile (a collision of ids) must be there before an analysis joins a folder.
  await syncConfig(s);
  await flush();
  return oneAtATime(async () => {
    const rules = await companion<Rules>(s, '/rules', { settings: folders(s) });
    if (!rules) return false;
    // Kept by the companion for the work it does by itself (the Hirify queue prepared ahead); an older one has no such route.
    void pushSettings(s).catch((e) => logProblem('settings not sent to the companion', e));
    if (isRules(rules)) await store.putRules(rules);
    if (!(await pullMemory(s))) return false;
    if (!(await fetchHistory(s))) return false;
    if (!(await syncUserData(s))) return false;
    await syncPreps(s).catch((e) => logProblem('prepared forms not synced', e));
    // For chats without the companion: the prompt and Claude's answer of every saved analysis.
    const have = new Set(await store.listContextIds());
    const missing = (await store.listVacancies()).filter((v) => v.id !== v.clientId && !have.has(store.stableId(v)));
    for (let i = 0; i < missing.length; i += 25) if (!(await fetchContexts(s, missing.slice(i, i + 25)))) return false;
    return true;
  }).finally(() => prepLater(s));
}

/**
 * The forms prepared ahead (docs/forms.md) are made by the laptop's browser; its ready ones go to the companion, and the
 * phone, which cannot prepare them, takes them from there to show their answers to copy (docs/mobile.md).
 */
async function syncPreps(s: Settings): Promise<void> {
  if (ON_PHONE) {
    const r = await companion<{ preps: PreparedForm[] }>(s, '/form-preps/list', {});
    for (const p of r?.preps ?? []) await store.putPrep(p);
    return;
  }
  const ready = (await store.listPreps()).filter((p) => p.status === 'ready');
  if (ready.length) await companion(s, '/form-preps', { preps: ready });
}

/** The analyses made elsewhere (the Hirify queue prepared ahead, another browser), and those deleted from the log. */
async function pullMemory(s: Settings): Promise<boolean> {
  for (;;) {
    const known = await store.listVacancyIds();
    const r = await companion<{ ids: string[]; entries: MemoryEntry[]; more: boolean; shown?: Record<string, string> }>(s, '/memory', { settings: folders(s), known });
    if (!r) return false;
    await store.remember(r.entries);
    if (r.shown) await store.putShown(r.shown);
    // Deleted from the log. Read after the answer, so that analyses made meanwhile (queued) are kept.
    const keep = new Set([...r.ids, ...(await store.listOutboxIds())]);
    await store.forget(known.filter((id) => !keep.has(id)));
    if (!r.more) return true;
  }
}

// ---- «Неверно» beside the vacancy's id (shared/url-id.ts)

/** As the forms: from the browser with the API key, else (the subscription, or the API refuses the browser) through the companion. */
async function askUrlId(s: Settings, url: string, text: string, disputed = true): Promise<UrlIdReply> {
  const { system, user } = urlIdPrompt(url, text, getLang(), disputed);
  if (s.provider === 'api' && s.apiKey)
    try {
      const r = await callApi<UrlIdAnswer>(sender(s), { model: s.model, effort: s.effort, system, user, schema: URL_ID_SCHEMA });
      return { ...r.result, costUsd: r.costUsd };
    } catch (e) {
      if (!refusal(e)) throw e;
    }
  return askUrlIdThere(s, system, user);
}

// ---- Forms prepared ahead (lib/form-prep.ts)

function prepDeps(s: Settings): PrepDeps {
  const isDecided = (a: { appliedAt?: string; outcome?: unknown }) => !!a.appliedAt || !!a.outcome;
  return {
    decided: async (id) => {
      const a = (await status(id)).application;
      return !!a && isDecided(a);
    },
    applications: async () => {
      const apps = (await store.getHistory())?.applications ?? [];
      return apps.map((a) => ({ ids: a.sessionIds, accepted: !!a.readyAt && !isDecided(a), decided: isDecided(a) }));
    },
    answer: async (system, user) => {
      // As with the analysis: what the API refuses to the browser is left to the companion.
      if (s.provider === 'api' && s.apiKey)
        try {
          const r = await callApi<ModelFormReply>(sender(s), { model: s.model, effort: 'low', system, user, schema: formSchema() });
          return { ...r.result, costUsd: r.costUsd };
        } catch (e) {
          if (!refusal(e)) throw e;
          void logProblem('the API refused the browser: form answers', e);
        }
      return answerFormThere(s, system, user);
    },
  };
}

/**
 * The page's own form first; when it has none, the one of the analysis the tab was opened for, then of the vacancy's other
 * analyses (its application's: one form a vacancy, docs/forms.md).
 */
async function formPrep(url: string, analysis?: string, openedFor?: string): Promise<PreparedForm | null> {
  const all = await store.listPreps();
  if (!analysis) return prepForUrl(all, url) ?? null;
  const same = (await status(analysis)).application?.sessionIds ?? [];
  for (const id of [analysis, openedFor, ...same]) {
    const p = id && prepForUrl(all, url, id);
    if (p) return p;
  }
  return null;
}

/** In the background, Chrome kept awake meanwhile. */
function prepLater(s: Settings): void {
  void keepAwake(() => prepareForms(s, prepDeps(s))).catch((e) => logProblem('forms not prepared', e));
}

/** The timer and the Hirify window: the analyses made ahead by the companion first, then their forms. */
async function prepNow(s: Settings): Promise<void> {
  await oneAtATime(() => pullMemory(s)).catch((e) => logProblem('memory not synced', e));
  prepLater(s);
}

async function fetchContexts(s: Settings, rows: Analysed[]): Promise<boolean> {
  const r = await companion<{ contexts: Record<string, ChatContext | null> }>(s, '/contexts', { ids: rows.map((v) => v.id), settings: folders(s) });
  if (r) await store.putContexts(rows.map((v) => [store.stableId(v), r.contexts[v.id] ?? null]));
  return !!r;
}

// ---- History and marks

/** A queued analysis, with its web search, as a history row. */
function queuedRow(i: Handoff, web?: WebSearch): SessionMeta {
  let done: ReturnType<typeof processRaw> | undefined;
  if (!i.error)
    try {
      done = processRaw(i.raw, i.config);
    } catch {}
  return {
    id: i.clientId, clientId: i.clientId, queued: true, createdAt: i.at, url: i.page.url,
    title: done?.result.vacancy.title || i.page.title || i.page.pageTitle,
    company: done?.result.vacancy.company || i.page.company,
    status: done ? 'ok' : 'error', template: done?.template, provider: 'api',
    application: null, applicationStatus: null, interviewAt: null, rejectedAt: null, applicationCostUsd: null,
    costUsd: sumCosts([rawCost(i.raw), web ? web.costUsd : 0]),
  };
}

async function readHistory(s: Settings, refresh: boolean): Promise<History> {
  let link: History['link'] = 'waiting';
  if (refresh) {
    await flush();
    link = (await oneAtATime(() => fetchHistory(s))) ? 'ok' : 'offline';
  }
  // Without the analyses made ahead and not shown yet (below the queued ones too): the companion's /history leaves them out (listSessions).
  const [saved, outbox, marks, searches] = await Promise.all([store.getHistory(), store.listOutbox(), store.listMarks(), store.listSearches()]);
  const webOf = new Map(searches.map((x) => [x.id, x.parts.web]));
  const known = new Set((saved?.rows ?? []).map((r) => r.clientId));
  const rows = [...(saved?.rows ?? []).map((r) => ({ ...r })), ...outbox.filter((i) => !known.has(i.clientId) && !i.ahead).map((i) => queuedRow(i, webOf.get(i.clientId)))].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const row of rows) {
    // Always: the applications can be newer than the rows (putApplications).
    const app = vacancyState(saved, rows, marks, row.id);
    if (!app) continue;
    if (!row.application) {
      // One without a folder gets a name of its own until it has one.
      row.application = `\0${row.id}`;
      row.applicationCostUsd = row.costUsd;
    }
    row.applicationStatus = app.status;
    row.noFolder = app.noFolder;
    row.interviewAt = app.interviewAt ?? null;
    row.rejectedAt = app.rejectedAt ?? null;
    row.mail = app.mail;
  }
  return { rows, at: saved?.at ?? '', link, waiting: marks.length };
}

/** The analyses as the dashboard has them, and every id: read and worked out again only when they changed (`Revision`). */
let analysed: { rev: string; data: Promise<{ rows: Pick<Analysed, 'id' | 'clientId'>[]; analyses: Dashboard['analyses'] }> } | undefined;

function readAnalyses(rev: string) {
  if (rev && analysed?.rev === rev) return analysed.data;
  const data = (async () => {
    const [rows, answers] = await Promise.all([store.listVacancies(), store.listAnswers()]);
    const answerOf = new Map(answers.map((a) => [a.sessionId, a]));
    // One made ahead for the Hirify queue and not shown to the user yet is no vacancy of the dashboard yet (the user's decision, 2026-12-09).
    const analyses = (rows as MemoryEntry[]).flatMap(({ id, clientId, url, apart, createdAt, ahead, shownAt, description }) => {
      if (ahead && !shownAt) return [];
      const a = answerOf.get(id);
      const telegram = telegramToApply(a?.result.contacts);
      return a ? [{ id, clientId, url, ...(apart && { apart }), createdAt, result: verdictsOf(a.result), template: a.template, sourceUrl: a.source?.status === 'found' ? a.source.url : undefined, emails: emailsIn(unmasked(description)), ...(telegram.length && { telegram }) }] : [];
    });
    return { rows: rows.map(({ id, clientId }) => ({ id, clientId })), analyses };
  })();
  const mine = (analysed = { rev, data });
  data.catch(() => analysed === mine && (analysed = undefined)); // the next one reads again
  return data;
}

/** `have`: what the page has already (lib/engine-client.ts); the parts that are the same are left out. */
async function readDashboard(s: Settings, refresh: boolean, have?: Revision): Promise<DashboardReply> {
  const link = !refresh ? 'waiting' : (await sync(s)) ? 'ok' : 'offline';
  // Read first: a change made meanwhile has another one, and is read the next time.
  const rev = (await store.getRevision()) ?? { id: '', analyses: '', at: '' };
  if (rev.id && have?.id === rev.id) return { rev, link, ...(rev.at && { at: rev.at }) };
  const [saved, { rows, analyses }, marks] = await Promise.all([store.getHistory(), readAnalyses(rev.analyses), store.listMarks()]);
  const applications = (saved?.applications ?? []).map((a) => vacancyState({ rows: [], applications: [a] }, rows, marks, a.sessionIds[0] ?? '') ?? a);
  // Sent, but without a folder until the companion makes it.
  // One for each vacancy, though its marks wait under several ids, and only while the latest says "sent".
  const added = new Set<string>();
  for (const m of marks.filter((m) => m.kind === 'applied' && m.value)) {
    const row = rows.find((r) => r.id === m.id || r.clientId === m.id);
    const key = row ? store.stableId(row) : m.id;
    const app = vacancyState(saved, rows, marks, m.id);
    if (!app || app.folder || app.status !== 'applied' || added.has(key)) continue;
    added.add(key);
    applications.push({ ...app, sessionIds: [m.id] });
  }
  const costs = saved?.costs ?? [];
  const same = !!rev.analyses && have?.analyses === rev.analyses;
  return { rev, applications, ...(!same && { analyses }), notes: saved?.notes ?? {}, costs, at: saved?.at ?? '', link, waiting: marks.length };
}

type AnalysisIds = Pick<Analysed, 'id' | 'clientId'>;
const indexes = new WeakMap<AnalysisIds[], Map<string, AnalysisIds[]>>();
/** The analyses by either of their ids, made once a list: `vacancyState` is asked for every application of it. */
function rowsById(list: AnalysisIds[]): Map<string, AnalysisIds[]> {
  let index = indexes.get(list);
  if (!index) {
    indexes.set(list, (index = new Map()));
    for (const a of list) for (const x of new Set(analysisIds(a))) index.set(x, [...(index.get(x) ?? []), a]);
  }
  return index;
}

/**
 * An analysis's application with the marks waiting for it: each can wait under any id (a session's, a clientId)
 * of this analysis or of the application's others.
 */
function vacancyState(h: HistoryData | undefined, analyses: AnalysisIds[], marks: Mark[], id: string) {
  const byId = rowsById(analyses);
  const idsOf = (known: string[]) => [...known, ...known.flatMap((x) => byId.get(x) ?? []).flatMap(analysisIds)];
  const own = idsOf([id]);
  const saved = h?.applications.find((a) => a.sessionIds.some((x) => own.includes(x)));
  const all = [...own, ...idsOf(saved?.sessionIds ?? [])];
  const waiting = marks.filter((m) => all.includes(m.id));
  return withMarks(saved, waiting);
}

/**
 * The application with the waiting marks on it. Without one, as it will be once the companion makes its folder:
 * only "Application sent" makes it, otherwise there is none (null).
 */
function withMarks(app: Application | undefined, marks: Mark[]): Application | null {
  if (!app && !marks.some((m) => m.kind === 'applied' && m.value)) return null;
  const out: Application = app ? { ...app } : { folder: '', createdAt: '', company: '', title: '', cvFile: '', sessionIds: [], status: 'prepared' };
  for (const m of inOrder(marks)) applyMark(out, m);
  if (marks.length) sentByProof(out); // as the companion will: a refusal or an interview clicked here means it was sent
  return out;
}

async function status(id: string): Promise<Omit<KnownStatus, 'sent'>> {
  const [saved, analyses, marks] = await Promise.all([store.getHistory(), store.listVacancies(), store.listMarks()]);
  return { application: vacancyState(saved, analyses, marks, id), at: saved?.at ?? '' };
}

/**
 * What the companion says in `previous.sent`, from the last copy of the applications and the marks waiting;
 * the resumes themselves are only there. A vacancy marked as sent that has no folder yet counts too.
 * The user's decision: left out is only the application `status` shows (found by the same ids). Any other stays,
 * even if it may be for this same vacancy (analysed again, its original posting) or be there twice: a line too many
 * is fine, a sent application shown nowhere is not (the user could apply twice). So no matching by URL or text here.
 */
async function sentBefore(id: string): Promise<SentBefore[]> {
  const [saved, analyses, marks] = await Promise.all([store.getHistory(), store.listVacancies(), store.listMarks()]);
  const vacancyOf = async (x: string) => {
    const row = analyses.find((a) => a.id === x || a.clientId === x);
    return { row, vacancy: row && (await store.getAnswer(row.id))?.result?.vacancy };
  };
  const { row: own, vacancy } = await vacancyOf(id);
  if (!vacancy) return [];
  const ownApp = vacancyState(saved, analyses, marks, id);
  const apps = (saved?.applications ?? [])
    .filter((a) => a.folder !== ownApp?.folder)
    .flatMap((a) => vacancyState({ rows: [], applications: [a] }, analyses, marks, a.sessionIds[0] ?? '') ?? []);
  for (const m of marks.filter((m) => m.kind === 'applied' && m.value)) {
    const app = vacancyState(saved, analyses, marks, m.id);
    const other = await vacancyOf(m.id);
    if (app && !app.folder && other.row !== own && other.vacancy) apps.push({ ...app, sessionIds: [m.id], company: other.vacancy.company, title: other.vacancy.title });
  }
  return sentTo(apps, { company: vacancy.company, companies: namesGiven(ownApp ?? {}) }).map(({ sessionIds, folder, noFolder, company, title, appliedAt, interviewAt, rejectedAt }) => ({
    // One that is in the memory: its page opens without the companion.
    id: sessionIds.find((x) => analyses.some((a) => a.id === x || a.clientId === x)) ?? sessionIds[0] ?? '', folder: noFolder ? '' : folder, company, title, appliedAt, interviewAt, rejectedAt }));
}

async function mark(m: Mark): Promise<Application | null> {
  await store.putMark(m);
  const app = (await status(m.id)).application; // before the sending: between that and the new history it is the old one
  void flush().catch(() => {});
  return app && { ...app, sessionIds: [...new Set([...app.sessionIds, m.id])] };
}

/** The vacancy from the memory, for its page. */
async function vacancy(id: string): Promise<SavedVacancy | null> {
  const { application, at } = await status(id); // first: the others then have what it read (`kept`)
  const [row, saved] = await Promise.all([store.findRow(id), store.getHistory()]);
  const data = row && (await store.getAnswer(row.id));
  const loose = saved?.notes ?? {};
  const notes = mergeNotes(...[id, row?.id ?? '', ...(application?.sessionIds ?? [])].map((x) => (Object.hasOwn(loose, x) ? loose[x] : [])), application?.notes);
  // Added by hand, without an analysis.
  if (!row || !data) return !application?.folder ? null : { company: application.company, title: application.title, url: application.urls?.[0] ?? '', header: '', description: '', analyses: [], notes, application, statusAt: at };
  const { company, title } = data.result.vacancy;
  // As changed by hand, the companion's way (an application made of a waiting mark names nothing).
  return { company: application?.company || company, title: application?.title || title, url: row.url, header: '', description: row.description, analyses: [{ id: row.id, clientId: row.clientId, createdAt: row.createdAt, url: row.url, ...(row.apart && { apart: apartAddress(row) }), sourceFound: data.source?.status === 'found', report: renderReport(data), result: data.result, template: data.template }], notes, application, statusAt: at };
}

// ---- Chat

/** Chats with an answer on its way. */
const chatting = new Set<string>();

async function openChat(s: Settings, id: string) {
  let row = await store.findRow(id);
  let offline = false;
  let error: string | undefined;
  // Its error must not hide the turns that are here already.
  const ask = async (call: Promise<boolean>) => {
    error = undefined; // of the step before
    try {
      offline = !(await call);
    } catch (e) {
      await logProblem('chat: not read from the companion', e, { sessionId: id });
      error = messageOf(e);
    }
  };
  if (!row) {
    // Not got from the companion yet. All of it, not the context alone: only the row has the id that never
    // changes, and a chat kept under another would be lost.
    await ask(sync(s));
    row = await store.findRow(id);
  }
  const key = row ? store.stableId(row) : id;
  let context = await store.getContext(key);
  if (!context && row && row.id !== row.clientId) {
    await ask(fetchContexts(s, [row]));
    context = await store.getContext(key);
  }
  return { row, key, context: context ?? undefined, offline, error };
}

async function chatState(s: Settings, id: string): Promise<ChatState> {
  const { row, key, context, offline, error } = await openChat(s, id);
  const data = row && (await store.getAnswer(row.id));
  return {
    title: data?.result.vacancy.title ?? '',
    company: data?.result.vacancy.company ?? '',
    turns: (await store.getChat(key))?.turns ?? [],
    ready: !!context,
    offline,
    error,
    continues: !!context?.answer,
    hasKey: !!s.apiKey,
    busy: chatting.has(key),
  };
}

async function askChat(s: Settings, id: string, question: string, onText: (t: string) => void): Promise<ChatTurn> {
  if (!s.apiKey) throw withDetails(new Error(tr('Для чата в браузере нужен API-ключ: укажите его в настройках.', 'The chat in the browser needs an API key: set it in the settings.')), { expected: true });
  const { key, context } = await openChat(s, id);
  if (!context) throw withDetails(new Error(tr('Нет данных этого анализа для чата.', 'There is no data of this analysis to chat about.')), { expected: true });
  if (chatting.has(key)) throw withDetails(new Error(tr('Ответ на прошлый вопрос ещё идёт.', 'The previous question is still being answered.')), { expected: true });
  chatting.add(key);
  try {
    const chat: Chat = (await store.getChat(key)) ?? { id: key, effort: context.effort ?? s.effort, thinking: true, turns: [], saved: 0 };
    const intro = chat.turns.length ? undefined : chatIntro(getLang());
    const call = sender(s, onText);
    const send = (thinking: boolean) =>
      call(
        chatParams({
          model: context.model, effort: chat.effort, system: context.system,
          messages: chatMessages(context, [...chat.turns, { intro, question, answer: [] }], thinking),
        }),
      );
    let { thinking } = chat;
    const msg = await send(thinking).catch(async (e) => {
      // The thinking blocks are valid only in the conversation they came from. A refusal comes before any
      // output and is not charged; without them Claude still sees its whole answer.
      if (!(e instanceof Anthropic.BadRequestError) || !thinking || !hasThinking(context, chat.turns)) throw e;
      const again = await send(false).catch(() => {
        throw e; // not because of them
      });
      thinking = false;
      return again;
    });
    checkRefusal(msg);
    const answer = msg.content as unknown as Block[];
    const text = answer.flatMap((b) => (b.type === 'text' ? [b.text ?? ''] : [])).join('');
    if (!text.trim()) throw new Error(tr('Модель не дала ответа. Спросите ещё раз.', 'The model gave no answer. Ask again.'));
    const turn: ChatTurn = { at: new Date().toISOString(), intro, question, answer, text, model: msg.model, costUsd: rawCost(msg), cut: msg.stop_reason === 'max_tokens' || undefined };
    // `saved` may have changed while the answer was on its way.
    await store.putChat({ ...chat, thinking, saved: (await store.getChat(key))?.saved ?? 0, turns: [...chat.turns, turn] });
    return turn;
  } finally {
    chatting.delete(key);
  }
}

/** The chat page's connection. The answer is finished and kept even when the page is closed. */
export function serveChat(port: { postMessage: (m: ChatReply) => void; onMessage: { addListener: (f: (m: ChatQuestion) => void) => void } }): void {
  const reply = (m: ChatReply) => {
    try {
      port.postMessage(m);
    } catch {} // the page was closed
  };
  port.onMessage.addListener(async (m) => {
    if (m.build !== CODE) return reply({ old: true, build: CODE });
    try {
      const s = await loadSettings();
      setLang(s.uiLanguage);
      reply({ turn: await keepAwake(() => noted('chat answer', () => askChat(s, m.id, m.question, (delta) => reply({ delta })))) });
      flushLater();
    } catch (e) {
      await logProblem('chat', e, { sessionId: m.id });
      reply({ error: messageOf(e) });
    }
  });
}

/** The queue sent in the background, Chrome kept awake meanwhile; its errors are the queue's own. */
function flushLater(): void {
  void keepAwake(flush).catch(() => {});
}

/** Chrome stops an idle background worker after 30 s; any extension API call starts the count again. */
async function keepAwake<T>(job: () => Promise<T>): Promise<T> {
  const t = setInterval(() => browser.runtime.getPlatformInfo(), 20_000);
  try {
    return await job();
  } finally {
    clearInterval(t);
  }
}

/** What the log may take from a request: which analysis, and the site of its page. */
export function aboutRequest(m: EngineRequest): { sessionId?: string; site?: string } {
  if (m.op === 'urlId') return { site: hostOf(m.url) };
  if (m.op === 'form') return { ...(m.form.owner && { sessionId: m.form.owner.id }), site: hostOf(m.form.record.url) };
  const sessionId = 'id' in m ? m.id : 'clientId' in m ? m.clientId : 'mark' in m ? m.mark.id : undefined;
  return { ...(sessionId && { sessionId }), ...('page' in m && { site: hostOf(m.page.url) }) };
}

export const handle = (m: EngineRequest): Promise<unknown> =>
  m.op === 'ping' || m.op === 'problems' ? work(m) : timed('op', opName(m), () => noted(m.op, () => work(m)));

async function work(m: EngineRequest): Promise<unknown> {
  const s = await loadSettings();
  await loadUserConfig();
  setLang(s.uiLanguage);
  return keepAwake<unknown>(() => {
    switch (m.op) {
      case 'recall': return recall(m.page, m.since).then(shown);
      // Joined to one on its way for its card: shown now.
      case 'analyze': return analyzeOnce(s, m.page, m.sourceOf).then(async (r) => ('data' in r && (await shown(r.data)), r));
      case 'ahead': return analyzeAhead(s, m.page);
      case 'scores': return scores(m.urls);
      case 'save': return save(m.clientId);
      case 'check': return check(s, m.page, m.since);
      case 'problems': return oneAtATime(() => postProblems(s));
      case 'history': return readHistory(s, m.refresh);
      case 'dashboard': return readDashboard(s, m.refresh, m.have);
      case 'status': return Promise.all([status(m.id), sentBefore(m.id)]).then(([known, sent]): KnownStatus => ({ ...known, sent }));
      case 'mark': return mark(m.mark);
      // In the queue: a history asked for before the click must not replace it.
      case 'application': return oneAtATime(() => store.putApplications([m.application]));
      case 'vacancy': return vacancy(m.id);
      case 'chat': return chatState(s, m.id);
      case 'ping': return Promise.resolve();
      case 'sync': return sync(s);
      case 'boards': return searchBoards(s, m.company, m.title);
      case 'web': return searchWebOnce(s, m.id, m.vacancy);
      case 'form': return store.putForm(m.form).then(flushForms);
      case 'prepForms': return prepNow(s);
      case 'formsStatus': return formsStatus(s, prepDeps(s));
      // The analysis may have come from the companion just now (made ahead): memory first, as the timer does.
      case 'prepFor': return wantPrep(m.id).then(() => prepNow(s));
      case 'prepIn': return keepAwake(() => prepareInTab(m.tabId, m.url, m.id, prepDeps(s))).then(() => undefined, (err) => logProblem('form not prepared in its tab', err instanceof CompanionOffline ? withDetails(err, { expected: true }) : err, { sessionId: m.id }));
      case 'answerIn': return keepAwake(() => answerHere(m.tabId, m.url, m.id, m.others, prepDeps(s)));
      case 'formPrep': return formPrep(m.url, m.analysis, m.openedFor);
      case 'urlId': return askUrlId(s, m.url, m.text);
      // Stored, then sent in the background: the panel need not wait for the whole queue.
      case 'source': return store.addSearch(m.id, { source: m.result }).then(flushLater);
    }
  });
}
