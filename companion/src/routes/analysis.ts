/** The analysis: /analyze, its repeats and handoffs, the memory and rules the extension syncs, the chat's contexts and turns, "Continue in Claude", the review of the disagreements with the model. */
import fs from 'node:fs';
import path from 'node:path';
import type { Hono } from 'hono';
import { getLang, tr } from '../../../shared/i18n.ts';
import { cvTemplate, type PostProcessed, postProcess, renderReport, appTemplate } from '../../../shared/analysis.ts';
import { type Application, type ApplicationRef, hasAddress, listApplications, shownSession } from '../applications.ts';
import { findMatches, findSession, savedSessions, vacancyGroup } from '../vacancy-match.ts';
import { once } from '../../../shared/once.ts';
import { type UrlRule, canonicalUrl, withRole } from '../../../shared/urls.ts';
import { namesGiven, type SentBefore, sentTo } from '../../../shared/company.ts';
import { type ChatContext, type SavedTurn, isSavedTurn, mergeTurns, savedTurn } from '../../../shared/chat.ts';
import { type Handoff, isHandoff, type MemoryEntry, processRaw } from '../../../shared/handoff.ts';
import { type Match, type SeenMatch, matchAnalysed, ownLinks, repeatByOf, tooShort } from '../../../shared/match.ts';
import { rawCost } from '../../../shared/price.ts';
import { type PageCapture, buildPromptFrom } from '../../../shared/prompt.ts';
import { errorText, messageOf } from '../../../shared/problems.ts';
import { toWindowsPath } from '../config.ts';
import { applicationOf, copyName, ensureApplication, findMasterCv, positionWanted } from '../cv.ts';
import { sentCvDiff } from '../cv-diff.ts';
import { type ContinueTarget, openClaude } from '../launch.ts';
import { reviewInstructions, writeReview } from '../feedback.ts';
import { type LlmSettings, runLlm, runStructured } from '../llm.ts';
import { URL_ID_SCHEMA, type UrlIdAnswer, urlIdPrompt } from '../../../shared/url-id.ts';
import { addressOnly, collides, findRepeat, collisionRule, listRule, withCollision } from '../../../shared/collision.ts';
import { readRules } from '../prompt.ts';
import { offerUserConfig, useUserConfig, writeUserConfig } from '../user-config.ts';
import { markShown, saveSession, saveTimings, sessionDir, sessionInstructions, shownAt } from '../sessions.ts';
import { promptPrint } from '../prompt-print.ts';
import { VERSION } from '../version.ts';
import { type Folders, type Settings, claudeTarget, minKeywordsOf, rootDirOf, masterCvDirOf, sessionsDirOf, noSessions, shownFolder, savedAnswer, sessionIdOf, takeForms, jsonOr400, withWindowsFolder, bodyOf } from './common.ts';
import { metaOf } from '../session-docs.ts';
import { setChatCost } from '../cost.ts';

/**
 * What we already know about the vacancy of analysis `id`: earlier analyses (`all` matches), its folder with the application
 * status, and the other applications sent to its company, with what was changed in their resumes. Only the folder
 * shown as its own is left out of them: another one of this vacancy (or of the address on the screen) stays, at the
 * user's decision, so that a sent application is always shown somewhere.
 */
async function previousInfo(id: string, all: Match[], settings: Folders, page: PageCapture, company: string, apps = listApplications(rootDirOf(settings)), apart?: string) {
  const rootDir = rootDirOf(settings);
  const sessionsDir = sessionsDirOf(settings);
  const ref = shownFolder(path.join(sessionsDir, id), rootDir, apps);
  // Only the same vacancy (not merely similar ones); linked pages are the same.
  const sameIds = all.filter((m) => m.same).map((m) => m.sessionId);
  const { ids } = vacancyGroup(sessionsDir, [id, ...sameIds]);
  // Kept apart (a collision of ids, or a repeat on another vacancy's address): that address finds no folder (another page of
  // it, shown as its repeat, does).
  const here = ownLinks([page.url], apart).map(canonicalUrl)[0] ?? '';
  ids.push(...apps.filter((a) => hasAddress(a, here)).flatMap((a) => a.app.sessionIds));
  const others = apps.filter((a) => a.folder !== ref?.folder).map((other) => ({ ...other.app, other }));
  const sent = await Promise.all(
    // This analysis may not name the company its folder has (an aggregator, see ensureApplication).
    sentTo(others, { company, companies: namesGiven(ref?.app ?? {}) }, ids).map(async ({ other, company, title, appliedAt, interviewAt, rejectedAt }): Promise<SentBefore> => ({
      id: shownSession(other.app),
      folder: other.app.noFolder ? '' : toWindowsPath(other.folder), company, title, appliedAt, interviewAt, rejectedAt, resume: await sentCvDiff(other, masterCvDirOf(settings)),
    })),
  );
  const known = savedSessions(sessionsDir);
  // Linked pages and the folder's other analyses are not other vacancies, however similar their texts. (One sent from
  // another folder is in `sent`.)
  const own = [...ids, ...(ref?.app.sessionIds ?? [])];
  const seen = (m: Match, app?: Application): SeenMatch => {
    const { title = '', company = '' } = known.find((s) => s.id === m.sessionId) ?? {};
    return { ...m, similarity: Math.round(m.similarity * 100), title, company, status: app?.status, noFolder: app?.noFolder, appliedAt: app?.appliedAt };
  };
  // Five at most, looked up one by one: the folder of an analysis it does not list is found by reading the analysis.
  const similar: SeenMatch[] = [];
  for (const m of all) {
    if (similar.length === 5) break;
    if (m.same || own.includes(m.sessionId)) continue;
    const its = shownFolder(path.join(sessionsDir, m.sessionId), rootDir, apps);
    if (!its || its !== ref) similar.push(seen(m, its?.app));
  }
  return {
    sent,
    sameCount: sameIds.length,
    // Of the same vacancy only the best one is shown. The others' folders: not one that this vacancy has.
    matches: [...all.filter((m) => m.same).slice(0, 1).map((m) => seen(m)), ...similar],
    application: ref ? withWindowsFolder(ref.folder, ref.app) : null,
  };
}

/**
 * The q8 file name (the master's name, "_" at the end with Position): an existing vacancy folder decides (its copy, or its
 * recorded master); empty without a master resume.
 */
function cvFileFor(settings: Folders, r: PostProcessed['result'], app: Application | null | undefined): string {
  if (app?.cvFile) return app.cvFile;
  const template = appTemplate(app, cvTemplate(r));
  const withPosition = positionWanted(r, minKeywordsOf(settings), template);
  if (app?.masterFile) return copyName(app.masterFile, withPosition);
  try {
    return copyName(path.basename(findMasterCv(masterCvDirOf(settings), template)), withPosition);
  } catch {
    return '';
  }
}

/** A saved analysis as the panel shows it: instead of a new model call when the vacancy is the same, and after a handoff. */
/** `apart`: this page is another vacancy's address too (findRepeat). */
export async function savedResponse(sessionsDir: string, id: string, settings: Folders, page: PageCapture, matches: Match[], opts: { apps?: ApplicationRef[]; apart?: string } = {}) {
  const saved = savedAnswer(sessionsDir, id);
  const { createdAt, data } = saved;
  const apart = saved.apart ?? opts.apart;
  const previous = await previousInfo(id, matches, settings, page, data.result.vacancy.company, opts.apps, apart);
  const m = matches.find((x) => x.sessionId === id);
  const cachedBy = m && repeatByOf(m);
  return { ...data, cvFile: cvFileFor(settings, data.result, previous.application), cached: true, cachedAt: createdAt, cachedBy, previous, ...(apart && { apart }) };
}

/** Adds a new session to its vacancy folder, if there is one. Returns the applications, unless it failed: then they must be read again. */
function joinFolder(saved: { id: string; dir: string }, settings: Folders): ApplicationRef[] | undefined {
  const rootDir = rootDirOf(settings);
  // A re-analysis or the original posting's tab (sourceOf) of a vacancy that has a folder joins it now, not on a
  // q8 click: it belongs to the application and its cost. Best effort: the analysis is paid and saved already.
  // It finds the folder exactly as a q8 click does; one edge case is left (the same text posted for two cities), at
  // the user's decision (2026-11-25): rare, and it costs cents or one extra folder.
  try {
    const apps = listApplications(rootDir);
    const found = applicationOf(saved.dir, rootDir, apps);
    if (found) {
      ensureApplication({ sessionDir: saved.dir, rootDir, masterCvDir: masterCvDirOf(settings), apps, found });
      takeForms(settings, apps);
    }
    return apps;
  } catch (e) {
    console.warn(`session ${saved.id} not joined to its vacancy folder: ${errorText(e)}`);
  }
}

export type Analysed = { status: 200 | 400 | 500; body: { error?: string; sessionId?: string; cached?: boolean } & Record<string, unknown> };

/**
 * The analysis of a page: a repeat from the log (no tokens) unless `force`, else the model's, saved as a session. Also the
 * Hirify queue prepared ahead (hirify-prepare.ts). */
export async function analyzeVacancy(page: PageCapture, settings: Settings, opts: { force?: boolean; sourceOf?: string; since?: string; /** Made for the Hirify queue or LinkedIn's job search (meta.json). */ ahead?: boolean } = {}): Promise<Analysed> {
  const r = await analyzeOrRepeat(page, settings, opts);
  // Asked by the user (a panel): one made ahead for the Hirify queue is shown now, wherever (a repeat, a call joined).
  if (!opts.ahead && r.body.sessionId) shownNow(sessionsDirOf(settings), r.body.sessionId);
  return r;
}

/** After the analysis: a saved one found by its address alone (`addressOnly`, never a repeat) whose role, by the two models'
 * titles, is another one is a collision of ids (shared/collision.ts). */
function collidingWith(sessionsDir: string, page: PageCapture, title: string, matches: Match[]) {
  const all = savedSessions(sessionsDir);
  return matches.map((m) => ({ m, old: all.find((x) => x.id === m.sessionId) })).find(({ m, old }) => old && collides(m, title, old.title, page.url))?.old;
}

/** Another role on a saved analysis's address, at /handoff: as the browser found it (it settled the rule), or as this side
 * finds it among analyses the browser may not know (then no rule: the model is not asked here). Kept apart either way. */
export const keptApart = (sessionsDir: string, item: Pick<Handoff, 'page' | 'apart'>, title?: string) =>
  !!item.apart || (!!title && !!collidingWith(sessionsDir, item.page, title, findMatches(sessionsDir, item.page)));

/** A rule added to the configuration by itself (shared/collision.ts), unless the user's own rule has its scope. */
function addCollisionRule(settings: Settings, rule: UrlRule | null): void {
  const now = useUserConfig(settings);
  const rules = rule && withCollision(now.urlRules ?? [], rule);
  if (rules) writeUserConfig({ ...now, urlRules: rules, changedAt: new Date().toISOString() }, settings);
}

/** The rule the model gives the existing record, added to the configuration by itself (the browser gets it with its sync),
 * for the pages to come; what the call cost, added to the new analysis's. A failure makes the address alone a list: its kind
 * in the journal (the error may quote the page). The new analysis is kept apart whatever happens here (`apart`). */
async function settleCollision(settings: Settings, old: { url: string; text: string }, url: string): Promise<number | null> {
  try {
    const { rule, costUsd } = await collisionRule(old, url, async (u, text) => {
      const { system, user } = urlIdPrompt(u, text, getLang(), false);
      const r = await runStructured<UrlIdAnswer>(settings, system, user, URL_ID_SCHEMA);
      return { ...r.result, costUsd: r.costUsd };
    });
    addCollisionRule(settings, rule);
    return costUsd;
  } catch (e) {
    console.warn(`id collision not settled: ${(e as Error)?.name ?? 'error'}`);
    addCollisionRule(settings, listRule(url));
    return null;
  }
}

/** An analysis made ahead for the Hirify queue and shown to the user (outside its window too): shown.json, the first time. */
function shownNow(sessionsDir: string, id: string): void {
  if (!savedSessions(sessionsDir).some((s) => s.id === id && s.ahead)) return;
  const dir = findSession(sessionsDir, id);
  if (dir) markShown(dir);
}

async function analyzeOrRepeat(page: PageCapture, settings: Settings, { force, sourceOf, since, ahead }: { force?: boolean; sourceOf?: string; since?: string; ahead?: boolean }): Promise<Analysed> {
    const sessionsDir = sessionsDirOf(settings);

    // A text too short is saved anyway (page.html shows what the page held), as an error, so it is never a repeat.
    const error = tooShort(page);
    if (error) {
      const saved = saveSession({ sessionsDir, page, system: '', user: '', provider: settings.provider, model: settings.model, durationMs: 0, error });
      return { status: 400, body: { error, sessionId: saved.id } };
    }

    // Same vacancy analysed before (same URL or near-identical text): answer from the log, no tokens.
    const received = Date.now();
    // Only the sessions (in memory) are searched before the model call; the vacancy folder (read from the
    // slow disk) is needed only to answer a repeat, or after the model's answer.
    const found = findMatches(sessionsDir, page);
    // Found by its address alone, its text another: analysed, then the titles tell (a collision of ids, shared/collision.ts);
    // also when forced, which only skips the repeat's answer.
    const byAddress = found.filter((m) => addressOnly(m, page.url));
    const { matches, repeat, apart } = findRepeat(found, page.url, since);
    const matchBeforeMs = Date.now() - received;
    if (repeat && !force) {
      try {
        return { status: 200, body: await savedResponse(sessionsDir, repeat.sessionId, settings, page, matches, { apart }) };
      } catch {}
    }

    // The panel may be closed and opened again while the answer is on its way.
    const { provider, model, effort } = settings;
    return once(['analyze', page.url, page.description, sourceOf, provider, model, effort, getLang(), sessionsDir], async (): Promise<Analysed> => {
      const rules = await readRules(masterCvDirOf(settings));
      const { system, user } = buildPromptFrom(rules, page, getLang());
      const started = Date.now();
      try {
        const out = await runLlm(settings, system, user);
        const answered = Date.now();
        const processed = postProcess(out.result, out.warnings);
        // Another role on a saved analysis's address: saved apart (its address joins nothing), the existing record's rule added.
        const old = collidingWith(sessionsDir, page, processed.result.vacancy.title, byAddress);
        const ruleCost = old ? await settleCollision(settings, { url: old.address || old.url, text: old.description }, page.url) : null;
        const report = renderReport(processed);
        const answeredPage = { ...page, url: withRole(page.url, processed.result.vacancy) };
        const saved = saveSession({
          sessionsDir, page: answeredPage, system, user, rules, provider: settings.provider, model: out.model, effort: settings.effort,
          durationMs: answered - started, raw: out.raw, processed, report, sourceOf: sessionIdOf(sessionsDir, sourceOf),
          costUsd: ruleCost && out.costUsd != null ? out.costUsd + ruleCost : out.costUsd, ahead, apart: !!old, prompt: promptPrint(system), commit: VERSION.commit,
        });
        const apps = joinFolder(saved, settings);
        const stored = Date.now();
        const previous = await previousInfo(saved.id, findMatches(sessionsDir, answeredPage, saved.id), settings, answeredPage, processed.result.vacancy.company, apps, old ? answeredPage.url : undefined);
        const cvFile = cvFileFor(settings, processed.result, previous.application);
        const done = Date.now();
        saveTimings(saved.dir, { matchBeforeMs, modelMs: answered - started, saveMs: stored - answered, matchAfterMs: done - stored, totalMs: done - received });
        return { status: 200, body: { sessionId: saved.id, sessionPath: toWindowsPath(saved.dir), model: out.model, cvFile, ...processed, report, cached: false, previous, source: null, ...(old && { apart: answeredPage.url }) } };
      } catch (e) {
        const error = messageOf(e);
        // Never `ahead`: a failed one stays in History, its folder there to see why (no window marks it shown).
        const saved = saveSession({
          sessionsDir, page, system, user, rules, provider: settings.provider, model: settings.model, effort: settings.effort,
          durationMs: Date.now() - started, error, raw: (e as { raw?: unknown })?.raw,
        });
        return { status: 500, body: { error, sessionId: saved.id } };
      }
    });
}

export function analysisRoutes(app: Hono) {
  app.post('/analyze', async (c) => {
    const { page, settings, force, sourceOf, since, ahead } = await c.req.json<{
      page: PageCapture;
      settings: Settings;
      force?: boolean;
      /** Session of the aggregator page this original posting was found from. */
      sourceOf?: string;
      /** When that page's tab was opened: an analysis made before it is no repeat. */
      since?: string;
      /** For a card of LinkedIn's job search, not shown to the user yet. */
      ahead?: boolean;
    }>();
    if (!page) return c.json({ error: tr('Нет данных страницы.', 'No page data.') }, 400);
    if (!settings?.provider) return c.json({ error: tr('Нет настроек (settings.provider).', 'No settings (settings.provider).') }, 400);
    const { body, status } = await analyzeVacancy(page, settings, { force, sourceOf, since, ahead });
    return c.json(body, status);
  });

  /**
   * The user's configuration (docs/config.md): the browser's copy is kept when it is newer than the disk's; the answer is the
   * one in effect, for the browser's copy.
   */
  app.post('/config', async (c) => {
    const b = await bodyOf<{ settings?: Folders; config?: unknown }>(c);
    return c.json(b.config === undefined ? useUserConfig(b.settings) : offerUserConfig(b.config, b.settings));
  });

  /** The rules, for the extension's own copy of them; with the folders, the master resumes too. */
  app.post('/rules', async (c) => {
    const b = await bodyOf<{ settings?: Folders }>(c);
    return c.json(await readRules(masterCvDirOf(b.settings)));
  });

  /**
   * The analyses the extension does not have yet (newest first, in parts), and the ids of all of them, so that it
   * forgets the deleted ones. A short text (a selection) is sent too:
   * matchAnalysed knows when it may answer a repeat.
   */
  app.post('/memory', async (c) => {
    const { settings, known } = await c.req.json<{ settings: Folders; known: string[] }>();
    const sessionsDir = sessionsDirOf(settings);
    if (!fs.existsSync(sessionsDir)) return noSessions(c);
    const all = savedSessions(sessionsDir).filter((s) => s.ok);
    const have = new Set(known);
    const missing = all.filter((s) => !have.has(s.id)).sort((a, b) => b.id.localeCompare(a.id));
    const entries = missing.slice(0, 50).flatMap((s): MemoryEntry[] => {
      try {
        const shown = s.ahead ? shownAt(path.join(sessionsDir, s.id)) : undefined;
        return [{ id: s.id, clientId: s.clientId, url: s.url, address: s.address, createdAt: s.createdAt, description: s.description, ...(s.apart && { apart: true }), ...(s.ahead && { ahead: true }), ...(shown && { shownAt: shown }), data: savedAnswer(sessionsDir, s.id).data }];
      } catch {
        return [];
      }
    });
    // Of the analyses made ahead, when each was shown: it changes after the browser got the analysis (a few files, small).
    const shown = Object.fromEntries(all.filter((s) => s.ahead).flatMap((s) => { const at = shownAt(path.join(sessionsDir, s.id)); return at ? [[s.id, at]] : []; }));
    return c.json({ ids: all.map((s) => s.id), entries, more: missing.length > 50 && entries.length > 0, shown });
  });

  /** A repeat as /analyze answers it (status, folder, original posting), but never a model call. */
  app.post('/repeat', async (c) => {
    const { page, settings, since } = await c.req.json<{ page: PageCapture; settings: Settings; since?: string }>();
    const sessionsDir = sessionsDirOf(settings);
    if (!fs.existsSync(sessionsDir)) return noSessions(c);
    // Found by its address alone, its text another: no repeat, the page is analysed (shared/collision.ts).
    const { matches, repeat, apart } = findRepeat(matchAnalysed(savedSessions(sessionsDir).filter((s) => s.ok), page), page.url, since);
    if (!repeat) return c.json({ missing: true });
    // The browser's copy shown (a repeat in a panel): one made ahead is shown now.
    shownNow(sessionsDir, repeat.sessionId);
    return c.json({ answer: await savedResponse(sessionsDir, repeat.sessionId, settings, page, matches, { apart }) });
  });

  /** Saves an analysis the extension made by itself. Sent again (the answer was lost), it is saved once. */
  app.post('/handoff', async (c) => {
    const { item, settings } = await c.req.json<{ item: unknown; settings: Settings }>();
    if (!isHandoff(item)) return c.json({ error: 'bad handoff' }, 400);
    const sessionsDir = sessionsDirOf(settings);
    // No await from here to saveSession: two sendings at once must not both find nothing.
    const known = savedSessions(sessionsDir).find((s) => s.clientId === item.clientId);
    let id = known?.id;
    let ok = known?.ok ?? false;
    let apps: ApplicationRef[] | undefined;
    if (!id) {
      const started = Date.now();
      let processed: PostProcessed | undefined;
      let error = item.error;
      if (!error)
        try {
          processed = processRaw(item.raw, item.config);
        } catch (e) {
          error = messageOf(e);
        }
      const { page, system, user, rules, effort, durationMs, clientId, raw } = item;
      const apart = keptApart(sessionsDir, item, processed?.result.vacancy.title);
      const cost = rawCost(raw);
      const saved = saveSession({
        sessionsDir, page, system, user, rules, config: item.config, effort, durationMs, clientId, sourceOf: sessionIdOf(sessionsDir, item.sourceOf), raw, processed, error, provider: 'api',
        model: (raw as { model?: string } | undefined)?.model ?? item.model,
        report: processed && renderReport(processed),
        // With the collision call's cost; an unknown cost stays unknown.
        costUsd: item.apart?.costUsd && cost != null ? cost + item.apart.costUsd : cost, apart,
        ahead: item.ahead && !error, // a failed one stays in History, as of /analyze
        at: new Date(Math.min(Date.parse(item.at), started)),
      });
      id = saved.id;
      ok = !error;
      if (ok) apps = joinFolder(saved, settings);
    }
    if (!ok) return c.json({ sessionId: id });
    const { cachedAt, cachedBy, ...answer } = await savedResponse(sessionsDir, id, settings, item.page, findMatches(sessionsDir, item.page, id), { apps });
    return c.json({ sessionId: id, answer: { ...answer, cached: false } });
  });

  /** What the extension needs to chat about these sessions; null when a session has no prompt or answer. */
  app.post('/contexts', async (c) => {
    const { ids, settings } = await c.req.json<{ ids: string[]; settings: Folders }>();
    const sessionsDir = sessionsDirOf(settings);
    if (!fs.existsSync(sessionsDir)) return noSessions(c);
    return c.json({
      contexts: Object.fromEntries(
        ids.slice(0, 50).map((id): [string, ChatContext | null] => {
          try {
            const dir = sessionDir(sessionsDir, id);
            const read = (f: string) => fs.readFileSync(path.join(dir, f), 'utf8');
            const meta = metaOf(dir);
            const raw = JSON.parse(read('response.json'));
            // claude -p returns its own JSON, not the API's blocks: that chat starts from the report.
            const answer = raw.type === 'message' && Array.isArray(raw.content) ? raw.content : undefined;
            return [id, { system: read('prompt-system.md'), user: read('prompt-user.md'), model: meta.model, effort: meta.effort, answer, report: read('report.md').trimEnd() }];
          } catch {
            return [id, null];
          }
        }),
      ),
    });
  });

  /** The chat from the browser, into the session: chat.json (costs, merging) and chat.md (for improving the prompts). */
  app.post('/chat', async (c) => {
    const { id, turns, settings } = await c.req.json<{ id: string; turns: unknown[]; settings: Folders }>();
    if (typeof id !== 'string' || !Array.isArray(turns) || !turns.every(isSavedTurn)) return c.json({ error: 'bad chat' }, 400);
    const sessionsDir = sessionsDirOf(settings);
    if (!fs.existsSync(sessionsDir)) return noSessions(c);
    const dir = findSession(sessionsDir, id);
    if (!dir) return c.json({ ok: true }); // deleted: the chat stays in the browser
    try {
      const file = path.join(dir, 'chat.json');
      // An unreadable chat.json is an error: it must not be overwritten with a part of the chat.
      const old: SavedTurn[] = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).turns : [];
      const all = mergeTurns(old, turns.map(savedTurn));
      fs.writeFileSync(file, JSON.stringify({ turns: all }, null, 2));
      setChatCost(dir, all);
      fs.writeFileSync(
        path.join(dir, 'chat.md'),
        '# Чат в браузере об этом анализе\n' + all.map((t) => `\n## ${t.at} — вопрос\n\n${t.question}\n\n### Ответ (${t.model})\n\n${t.text}\n`).join(''),
      );
      return c.json({ ok: true });
    } catch (e) {
      return c.json({ error: messageOf(e) }, 400);
    }
  });

  /** «Неверно» beside the vacancy's id when the browser cannot ask the model itself (the subscription, or the API refused it). */
  app.post('/url-id', async (c) => {
    const b = await c.req.json<{ settings: LlmSettings; system: string; user: string }>();
    // An error is thrown to app.onError: the journal gets its kind (QUOTING_ROUTES), never its text, which can quote the page.
    const r = await runStructured<UrlIdAnswer>(b.settings, b.system, b.user, URL_ID_SCHEMA);
    return c.json({ ...r.result, costUsd: r.costUsd });
  });

  app.post('/sessions/:id/continue', jsonOr400(async (c) => {
    const s = await bodyOf<Folders & { target?: ContinueTarget }>(c);
    const dir = sessionDir(sessionsDirOf(s), c.req.param('id')!);
    const how = await openClaude(dir, claudeTarget(s), sessionInstructions(dir));
    return { ok: true, how, sessionPath: toWindowsPath(dir) };
  }));

  /** The disagreements with the model the extension kept: into a folder of their own, and Claude opens there to correct the rules. */
  app.post('/feedback/review', jsonOr400(async (c) => {
    const s = await bodyOf<Folders & { items?: unknown[]; target?: ContinueTarget }>(c);
    const sessionsDir = sessionsDirOf(s);
    const folderOf = (id: string) => {
      try {
        return sessionDir(sessionsDir, sessionIdOf(sessionsDir, id)!);
      } catch {
        return undefined;
      }
    };
    const dir = writeReview(sessionsDir, Array.isArray(s.items) ? s.items : [], folderOf);
    const how = await openClaude(dir, claudeTarget(s), reviewInstructions(dir));
    return { ok: true, how, folder: toWindowsPath(dir) };
  }));
}
