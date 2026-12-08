import { AsyncLocalStorage } from 'node:async_hooks';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { type Context, Hono } from 'hono';
import { cors } from 'hono/cors';
import { routePath } from 'hono/route';
import { LANG_HEADER, type Lang, getLang, isLang, setLangSource, tr } from '../../shared/i18n.ts';
import { type CvTemplate, cvTemplate, type PostProcessed, postProcess, renderReport } from '../../shared/analysis.ts';
import { type Application, type ApplicationRef, findApplication, listApplications, readApplication, scanApplications, setMark, setReady, shownSession, updateApplication } from './applications.ts';
import { sessionCost } from './cost.ts';
import { findMatches, findSession, mustBeComplete, parseVacancyMd, savedSessions, scanSessions, vacancyGroup } from './vacancy-match.ts';
import { once } from '../../shared/once.ts';
import { canonicalUrl, namesOneJob, withRole } from '../../shared/urls.ts';
import { type SentBefore, isNamed, sameCompany, sentTo } from '../../shared/company.ts';
import { type ChatContext, type SavedTurn, isSavedTurn, mergeTurns, savedTurn } from '../../shared/chat.ts';
import { isSavedForm } from '../../shared/forms.ts';
import { type ManualChoice, isManual } from '../../shared/manual.ts';
import { syncUserMarks } from './user-marks.ts';
import { type Mark, inOrder, isMark, isHandMeetings, isOutcome, isTurn, isUserMarks } from '../../shared/marks.ts';
import { isNoteChange } from '../../shared/notes.ts';
import type { BoardRef, SourceResult, WebSearch, WebVacancy } from '../../shared/source.ts';
import { isHandoff, type MemoryEntry, processRaw } from '../../shared/handoff.ts';
import { MIN_TEXT, type Match, type SeenMatch, matchAnalysed, repeatByOf, repeatOf, tooShort } from '../../shared/match.ts';
import { rawCost, sumCosts } from '../../shared/price.ts';
import { type PageCapture, buildPromptFrom } from '../../shared/prompt.ts';
import { type Problem, errorStack, errorText, isProblem, mergeProblems } from '../../shared/problems.ts';
import { moveForms, saveForm } from './forms.ts';
import { refreshMainUrl } from './main-url.ts';
import { answerMail, checkMail, decideOffer, mailDeps, mailOffers, mailProgress, mailQuestions, offerAt, readLetter } from './mail.ts';
import { mailAudit } from './mail-audit.ts';
import { audit } from './audit.ts';
import type { AuditEntry, LetterMeeting, MailOffer } from '../../shared/mail.ts';
import { type HirifyApplication, type TelegramLogin, isHirifyApplication, telegramUsername } from '../../shared/telegram.ts';
import { TelegramError, HIRIFY_BOT, hirifyNotices, hirifyQueue, markHirifyRead, telegramChats, telegramLogin, telegramThreads, telegramLogout, telegramSender, telegramStatus } from './telegram.ts';
import { HIRIFY_FILE, autoTelegram, caption, sendApplication, telegramContacts, vacancyFileText, vacancyLink } from './telegram-send.ts';
import { draftLetter, makeDraft, replyLetter, vacancyEmails } from './mail-draft.ts';
import { type VacancyEdit, editVacancy } from './edit.ts';
import { addAddress, bothHaveFolders, joinVacancy, listingFolder, neitherHasFolder } from './join.ts';
import { gmail } from './gmail.ts';
import { removeVacancy } from './remove.ts';
import { linkThread, searchMail, unlinkThread } from './mail-link.ts';
import { addManual } from './manual.ts';
import { looseNotes, notesOf, saveNote } from './notes.ts';
import { readSource, saveSource, saveWeb, searchOnce, webCandidates, workdayJobs } from './source.ts';
import { DEFAULT_ROOT_DIR, DEFAULT_SESSIONS_DIR, PORT, REPO_ROOT, toLinuxPath, toWindowsPath } from './config.ts';
import { applicationOf, copyName, ensureApplication, findMasterCv, locateCv, prepareCv } from './cv.ts';
import { sentCvDiff } from './cv-diff.ts';
import { acceptAll, closeDocument, closeFolderWindows, openFile, openForReview, openInExplorer, showInFolder } from './word.ts';
import { continueSession } from './launch.ts';
import { type LlmSettings, runLlm } from './llm.ts';
import type { OpenTarget } from '../../shared/open.ts';
import { openPath } from './open.ts';
import { readRules } from './prompt.ts';
import { type SessionMeta, listSessions, saveSession, saveTimings, sessionDir, isSessionId } from './sessions.ts';

interface Folders {
  sessionsDir?: string;
  rootDir?: string;
  masterCvDir?: string;
  positionMinKeywords?: number;
}

interface Settings extends LlmSettings, Folders {
  /** Model for the web search step (falls back to `model`). */
  sourceModel?: string;
}

/** Position threshold from the settings; 0 is a valid value (always add), only a missing one falls back to 15. */
const minKeywordsOf = (s?: Folders) => {
  const n = Number(s?.positionMinKeywords);
  return s?.positionMinKeywords !== undefined && s.positionMinKeywords !== null && Number.isFinite(n) ? n : 15;
};

const rootDirOf = (s?: Folders) => (s?.rootDir?.trim() ? toLinuxPath(s.rootDir) : DEFAULT_ROOT_DIR);
const masterCvDirOf = (s?: Folders) =>
  s?.masterCvDir?.trim() ? toLinuxPath(s.masterCvDir) : path.join(rootDirOf(s), 'masterCV');

/** Name the tailored copy will get (master name, "_" at the end with Position); empty if no masterCV folder. */
function cvFileName(s: Folders, template: 'standard' | 'pmo', keywords = 0): string {
  try {
    return copyName(path.basename(findMasterCv(masterCvDirOf(s), template)), keywords >= minKeywordsOf(s));
  } catch {
    return '';
  }
}

const app = new Hono();

/** Their error texts can quote the model: of an error nobody caught only its kind is logged (Error EACCES mkdir). */
const QUOTING_ROUTES = ['/analyze', '/sessions/:id/edit', '/sessions/:id/telegram/messages', '/source/candidates', '/history', '/sessions/:id/vacancy', '/sessions/:id/notes', '/audit', '/mail/questions', '/mail/progress', '/mail/check', '/mail/answer', '/mail/search', '/mail/link', '/mail/unlink', '/mail/offers', '/mail/offers/decide'];
const kindOf = (e?: Error & { code?: unknown; syscall?: unknown }) => (e ? [e.name, e.code, e.syscall].filter((x) => typeof x === 'string').join(' ') : '');

// Every error answer goes to the journal with its cause; the extension's log has only the route and the status.
app.use('*', async (c, next) => {
  await next();
  if (c.res.status < 400) return;
  const route = routePath(c, -1);
  const body: { error?: string; sessionId?: string } | null = await c.res.clone().json().catch(() => null);
  const cause = QUOTING_ROUTES.includes(route) ? kindOf(c.error) : errorText(c.error ?? body?.error ?? '');
  console.error([`${c.req.method} ${route} ${c.res.status}`, body?.sessionId && `session ${body.sessionId}`, cause].filter(Boolean).join(': '));
  const stack = errorStack(c.error);
  if (stack) console.error(stack);
});
// One that nobody caught. Hono's own handler would print its text, which can quote the request.
app.onError((e, c) => c.json({ error: e.message }, 500));

// Only our extension (and local tools without an Origin header, e.g. curl) may call the companion.
// The first chrome-extension:// origin that calls is pinned in ORIGINS_FILE; any other extension is
// refused afterwards. JOBPANIC_EXTENSION_IDS (comma-separated) pins explicitly. Delete the file to re-pin.
const ORIGINS_FILE = path.join(os.homedir(), '.config', 'jobpanic', 'allowed-origins.json');
function allowedOrigins(): Set<string> {
  const env = (process.env.JOBPANIC_EXTENSION_IDS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  if (env.length) return new Set(env.map((id) => `chrome-extension://${id}`));
  try {
    return new Set(JSON.parse(fs.readFileSync(ORIGINS_FILE, 'utf8')) as string[]);
  } catch {
    return new Set();
  }
}
function originAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  if (!origin.startsWith('chrome-extension://')) return false;
  const pinned = allowedOrigins();
  if (pinned.has(origin)) return true;
  if (pinned.size) return false;
  fs.mkdirSync(path.dirname(ORIGINS_FILE), { recursive: true });
  fs.writeFileSync(ORIGINS_FILE, JSON.stringify([origin], null, 2) + '\n');
  console.log(`Pinned extension origin ${origin} in ${ORIGINS_FILE}`);
  return true;
}
const allowed = originAllowed;
app.use('*', cors({ origin: (o) => (originAllowed(o) ? o : null) }));
app.use('*', async (c, next) => {
  if (!allowed(c.req.header('origin'))) return c.json({ error: 'forbidden origin' }, 403);
  await next();
});
// Messages, the report and the model's justifications in the extension's interface language (default Russian).
const requestLang = new AsyncLocalStorage<Lang>();
setLangSource(() => requestLang.getStore() ?? 'ru');
app.use('*', async (c, next) => {
  const h = c.req.header(LANG_HEADER);
  await requestLang.run(isLang(h) ? h : 'ru', () => next());
});

/** Session logs: explicit setting, else <root folder>/sessions, else the default under Downloads\\JobPanic. */
const sessionsDirOf = (s?: Folders) => {
  if (s?.sessionsDir?.trim()) return toLinuxPath(s.sessionsDir);
  if (s?.rootDir?.trim()) return path.join(toLinuxPath(s.rootDir), 'sessions');
  return DEFAULT_SESSIONS_DIR;
};

/** Build id of the newest extension build in the folder Chrome loads it from (written by build:win). */
function latestExtensionBuild(): string | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(DEFAULT_ROOT_DIR, 'extension', 'build.json'), 'utf8')).buildId ?? null;
  } catch {
    return null;
  }
}

/** The code this process runs, read at its start: a forgotten restart shows. */
const VERSION = (() => {
  const git = (...args: string[]) => execFileSync('git', ['-C', REPO_ROOT, ...args], { encoding: 'utf8' }).trim();
  const startedAt = new Date().toISOString();
  try {
    return { commit: git('rev-parse', '--short', 'HEAD'), dirty: !!git('status', '--porcelain', '--', 'companion', 'shared'), startedAt };
  } catch {
    return { commit: 'unknown', dirty: false, startedAt };
  }
})();

app.get('/health', (c) =>
  c.json({ ok: true, version: VERSION, sessionsDir: toWindowsPath(DEFAULT_SESSIONS_DIR), extensionBuild: latestExtensionBuild() }),
);

/** A missing folder (e.g. the Windows disk is not there) is an error: nothing in it counts as deleted. */
const noSessions = (c: Context) => c.json({ error: tr('Папка сессий не найдена.', 'The sessions folder was not found.') }, 503);

/** Only for showing: damaged files of an analysis must not fail an answer, which may be paid for already. */
function shownFolder(...args: Parameters<typeof applicationOf>): ApplicationRef | null {
  try {
    return applicationOf(...args);
  } catch (e) {
    console.warn(`the folder of session ${path.basename(args[0])} not found: ${errorText(e)}`);
    return null;
  }
}

/**
 * What we already know about the vacancy of analysis `id`: earlier analyses (`all` matches), its folder with the application
 * status, and the other applications sent to its company, with what was changed in their resumes. Only the folder
 * shown as its own is left out of them: another one of this vacancy (or of the address on the screen) stays, at the
 * user's decision, so that a sent application is always shown somewhere.
 */
async function previousInfo(id: string, all: Match[], settings: Folders, page: PageCapture, company: string, apps = listApplications(rootDirOf(settings))) {
  const rootDir = rootDirOf(settings);
  const sessionsDir = sessionsDirOf(settings);
  const ref = shownFolder(path.join(sessionsDir, id), rootDir, apps);
  // Only the same vacancy (not merely similar ones); linked pages are the same.
  const sameIds = all.filter((m) => m.same).map((m) => m.sessionId);
  const { ids } = vacancyGroup(sessionsDir, [id, ...sameIds]);
  const here = canonicalUrl(page.url);
  if (here) ids.push(...apps.filter((a) => a.app.urls.some((u) => canonicalUrl(u) === here)).flatMap((a) => a.app.sessionIds));
  const others = apps.filter((a) => a.folder !== ref?.folder).map((other) => ({ ...other.app, other }));
  const sent = await Promise.all(
    // This analysis may not name the company its folder has (an aggregator, see ensureApplication).
    sentTo(others, isNamed(company) ? company : (ref?.app.company ?? ''), ids).map(async ({ other, company, title, appliedAt, interviewAt, rejectedAt }): Promise<SentBefore> => ({
      id: shownSession(other.app),
      folder: toWindowsPath(other.folder), company, title, appliedAt, interviewAt, rejectedAt, resume: await sentCvDiff(other, masterCvDirOf(settings)),
    })),
  );
  const known = savedSessions(sessionsDir);
  // Linked pages and the folder's other analyses are not other vacancies, however similar their texts. (One sent from
  // another folder is in `sent`.)
  const own = [...ids, ...(ref?.app.sessionIds ?? [])];
  const seen = (m: Match, app?: Application): SeenMatch => {
    const { title = '', company = '' } = known.find((s) => s.id === m.sessionId) ?? {};
    return { ...m, similarity: Math.round(m.similarity * 100), title, company, status: app?.status, appliedAt: app?.appliedAt };
  };
  return {
    sent,
    sameCount: sameIds.length,
    // Of the same vacancy only the best one is shown. The others' folders: not one that this vacancy has.
    matches: [
      ...all.filter((m) => m.same).slice(0, 1).map((m) => seen(m)),
      ...all.flatMap((m) => {
        if (m.same || own.includes(m.sessionId)) return [];
        const its = shownFolder(path.join(sessionsDir, m.sessionId), rootDir, apps);
        return its && its === ref ? [] : [seen(m, its?.app)];
      }).slice(0, 5),
    ],
    application: ref ? { ...ref.app, folder: toWindowsPath(ref.folder) } : null,
  };
}

/** The q8 file name: an existing vacancy folder decides (its copy, or its recorded master). */
function cvFileFor(settings: Folders, r: PostProcessed['result'], app: Application | null | undefined): string {
  if (app?.cvFile) return app.cvFile;
  if (app?.masterFile) return copyName(app.masterFile, r.keywords.length >= minKeywordsOf(settings));
  return cvFileName(settings, cvTemplate(r), r.keywords.length);
}

/** The answer of an earlier session, as its log has it. */
function savedAnswer(sessionsDir: string, id: string) {
  const dir = path.join(sessionsDir, id);
  const processed = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8')) as PostProcessed;
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
  return {
    createdAt: meta.createdAt as string,
    url: meta.url as string,
    data: {
      sessionId: id,
      sessionPath: toWindowsPath(dir),
      clientId: meta.clientId as string | undefined,
      model: meta.model as string,
      ...processed,
      report: fs.readFileSync(path.join(dir, 'report.md'), 'utf8').trimEnd(),
      source: readSource(dir),
    },
  };
}

/** A saved analysis as the panel shows it: instead of a new model call when the vacancy is the same, and after a handoff. */
async function savedResponse(sessionsDir: string, id: string, settings: Folders, page: PageCapture, matches: Match[], apps?: ApplicationRef[]) {
  const { createdAt, data } = savedAnswer(sessionsDir, id);
  const previous = await previousInfo(id, matches, settings, page, data.result.vacancy.company, apps);
  const m = matches.find((x) => x.sessionId === id);
  const cachedBy = m && repeatByOf(m);
  return { ...data, cvFile: cvFileFor(settings, data.result, previous.application), cached: true, cachedAt: createdAt, cachedBy, previous };
}

/** A source tab can name the aggregator's analysis by the extension's id: here it has the session's. */
const sessionIdOf = (sessionsDir: string, id?: string) => (id ? (savedSessions(sessionsDir).find((s) => s.clientId === id)?.id ?? id) : undefined);

/** The vacancy folder of an analysis, for its forms; read once for all that are asked about. */
function folderOfForms(settings: Folders, apps?: ApplicationRef[]) {
  const rootDir = rootDirOf(settings);
  return (id: string): string | null => {
    apps ??= listApplications(rootDir);
    const dir = path.join(sessionsDirOf(settings), id);
    const ref = listedIn(apps, id) ?? (isSessionId(id) && fs.existsSync(dir) ? shownFolder(dir, rootDir, apps) : null);
    return ref?.folder ?? null;
  };
}

/** A form's page may be the vacancy's main link. */
const formPlaced = (settings: Folders) => (folder: string) => refreshMainUrl(folder, sessionsDirOf(settings));

/** After a vacancy folder was made, or got another analysis: the forms filled in before that. */
const takeForms = (settings: Folders, apps?: ApplicationRef[]) => moveForms(rootDirOf(settings), folderOfForms(settings, apps), formPlaced(settings));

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
    if (found) ensureApplication({ sessionDir: saved.dir, rootDir, masterCvDir: masterCvDirOf(settings), apps, found });
    if (found) takeForms(settings, apps);
    return apps;
  } catch (e) {
    console.warn(`session ${saved.id} not joined to its vacancy folder: ${errorText(e)}`);
  }
}

app.post('/analyze', async (c) => {
  const { page, settings, force, sourceOf, since } = await c.req.json<{
    page: PageCapture;
    settings: Settings;
    force?: boolean;
    /** Session of the aggregator page this original posting was found from. */
    sourceOf?: string;
    /** When that page's tab was opened: an analysis made before it is no repeat. */
    since?: string;
  }>();
  if (!page) return c.json({ error: tr('Нет данных страницы.', 'No page data.') }, 400);
  if (!settings?.provider) return c.json({ error: tr('Нет настроек (settings.provider).', 'No settings (settings.provider).') }, 400);
  const sessionsDir = sessionsDirOf(settings);

  // A text too short is saved anyway (page.html shows what the page held), as an error, so it is never a repeat.
  const error = tooShort(page);
  if (error) {
    const saved = saveSession({ sessionsDir, page, system: '', user: '', provider: settings.provider, model: settings.model, durationMs: 0, error });
    return c.json({ error, sessionId: saved.id }, 400);
  }

  // Same vacancy analysed before (same URL or near-identical text): answer from the log, no tokens.
  const received = Date.now();
  // Only the sessions (in memory) are searched before the model call; the vacancy folder (read from the
  // slow disk) is needed only to answer a repeat, or after the model's answer.
  const matches = force ? [] : findMatches(sessionsDir, page);
  const matchBeforeMs = Date.now() - received;
  const repeat = repeatOf(matches, since);
  if (repeat) {
    try {
      return c.json(await savedResponse(sessionsDir, repeat.sessionId, settings, page, matches));
    } catch {}
  }

  // The panel may be closed and opened again while the answer is on its way.
  const { provider, model, effort } = settings;
  const { body, status } = await once(['analyze', page.url, page.description, sourceOf, provider, model, effort, getLang(), sessionsDir], async (): Promise<{ body: object; status: 200 | 500 }> => {
    const { system, user } = buildPromptFrom(readRules(), page, getLang());
    const started = Date.now();
    try {
      const out = await runLlm(settings, system, user);
      const answered = Date.now();
      const processed = postProcess(out.result, out.warnings);
      const report = renderReport(processed);
      const answeredPage = { ...page, url: withRole(page.url, processed.result.vacancy) };
      const saved = saveSession({
        sessionsDir, page: answeredPage, system, user, provider: settings.provider, model: out.model, effort: settings.effort,
        durationMs: answered - started, raw: out.raw, processed, report, sourceOf: sessionIdOf(sessionsDir, sourceOf), costUsd: out.costUsd,
      });
      const apps = joinFolder(saved, settings);
      const stored = Date.now();
      const previous = await previousInfo(saved.id, findMatches(sessionsDir, answeredPage, saved.id), settings, answeredPage, processed.result.vacancy.company, apps);
      const cvFile = cvFileFor(settings, processed.result, previous.application);
      const done = Date.now();
      saveTimings(saved.dir, { matchBeforeMs, modelMs: answered - started, saveMs: stored - answered, matchAfterMs: done - stored, totalMs: done - received });
      return { status: 200, body: { sessionId: saved.id, sessionPath: toWindowsPath(saved.dir), model: out.model, cvFile, ...processed, report, cached: false, previous, source: null } };
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      const saved = saveSession({
        sessionsDir, page, system, user, provider: settings.provider, model: settings.model, effort: settings.effort,
        durationMs: Date.now() - started, error, raw: (e as { raw?: unknown })?.raw,
      });
      return { status: 500, body: { error, sessionId: saved.id } };
    }
  });
  return c.json(body, status);
});

/** The rules, for the extension's own copy of them. */
app.get('/rules', (c) => c.json(readRules()));

/**
 * The analyses the extension does not have yet (newest first, in parts), and the ids of all of them (those that
 * cannot be read now too), so that it forgets the deleted ones. A short text (a selection) is sent too:
 * matchAnalysed never answers a repeat with it.
 */
app.post('/memory', async (c) => {
  const { settings, known } = await c.req.json<{ settings: Folders; known: string[] }>();
  const sessionsDir = sessionsDirOf(settings);
  if (!fs.existsSync(sessionsDir)) return noSessions(c);
  const { saved, unreadable } = scanSessions(sessionsDir);
  const all = saved.filter((s) => s.ok);
  const have = new Set(known);
  const missing = all.filter((s) => !have.has(s.id)).sort((a, b) => b.id.localeCompare(a.id));
  const entries = missing.slice(0, 50).flatMap((s): MemoryEntry[] => {
    try {
      return [{ id: s.id, clientId: s.clientId, url: s.url, createdAt: s.createdAt, description: s.description, data: savedAnswer(sessionsDir, s.id).data }];
    } catch {
      return [];
    }
  });
  return c.json({ ids: [...all.map((s) => s.id), ...unreadable], entries, more: missing.length > 50 && entries.length > 0 });
});

/** A repeat as /analyze answers it (status, folder, original posting), but never a model call. */
app.post('/repeat', async (c) => {
  const { page, settings, since } = await c.req.json<{ page: PageCapture; settings: Settings; since?: string }>();
  const sessionsDir = sessionsDirOf(settings);
  if (!fs.existsSync(sessionsDir)) return noSessions(c);
  const { saved, unreadable } = scanSessions(sessionsDir);
  const matches = matchAnalysed(saved.filter((s) => s.ok), page);
  const repeat = repeatOf(matches, since);
  if (!repeat) {
    mustBeComplete(unreadable);
    return c.json({ missing: true });
  }
  return c.json({ answer: await savedResponse(sessionsDir, repeat.sessionId, settings, page, matches) });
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
        processed = processRaw(item.raw);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
    const { page, system, user, rules, effort, durationMs, clientId, raw } = item;
    const saved = saveSession({
      sessionsDir, page, system, user, rules, effort, durationMs, clientId, sourceOf: sessionIdOf(sessionsDir, item.sourceOf), raw, processed, error, provider: 'api',
      model: (raw as { model?: string } | undefined)?.model ?? item.model,
      report: processed && renderReport(processed),
      costUsd: rawCost(raw),
      at: new Date(Math.min(Date.parse(item.at), started)),
    });
    id = saved.id;
    ok = !error;
    if (ok) apps = joinFolder(saved, settings);
  }
  if (!ok) return c.json({ sessionId: id });
  const { cachedAt, cachedBy, ...answer } = await savedResponse(sessionsDir, id, settings, item.page, findMatches(sessionsDir, item.page, id), apps);
  return c.json({ sessionId: id, answer: { ...answer, cached: false } });
});

/**
 * Marks made in the extension while the companion was off, with the time of each click: a later change made
 * here wins. Unlike a click now, nothing is closed in Word or Explorer: hours later that could be other work.
 * Returns the applications they went to, and which ones are settled: applied, older than what is here, or never applicable (a deleted vacancy; an
 * interview of one without a folder). The others stay in the extension, also those whose
 * session or folder was not found while one of them cannot be read: it may be that one.
 */
app.post('/marks', async (c) => {
  const { marks, settings } = await c.req.json<{ marks: unknown[]; settings: Folders }>();
  if (!Array.isArray(marks) || !marks.every(isMark)) return c.json({ error: 'bad marks' }, 400);
  if (!fs.existsSync(sessionsDirOf(settings))) return noSessions(c);
  return c.json(applyMarks(marks, settings));
});

function applyMarks(marks: Mark[], settings: Folders): { settled: Mark[]; applications: (Application & { folder: string })[] } {
  const sessionsDir = sessionsDirOf(settings);
  const now = Date.now();
  const settled: Mark[] = [];
  const marked = new Set<ApplicationRef>();
  let sentFailed = false;
  // Read once for all of them (the disk is slow), when the first one needs it; kept as the marks change it.
  let scan: ReturnType<typeof scanApplications> | undefined;
  for (const m of inOrder(marks)) {
    try {
      const rootDir = rootDirOf(settings);
      const dir = findSession(sessionsDir, m.id);
      const { apps, unreadable } = (scan ??= scanApplications(rootDir));
      let ref = dir ? applicationOf(dir, rootDir, apps) : listedIn(apps, m.id);
      if (!ref) {
        mustBeComplete(unreadable); // or a second folder would be made
      }
      // As a direct click does: the analysis joins its folder, or the browser would not find the mark by it.
      if (dir && (ref || (m.kind === 'applied' && m.value))) ref = ensureApplication({ sessionDir: dir, rootDir, masterCvDir: masterCvDirOf(settings), apps, found: ref ?? null });
      if (ref) {
        ref.app = setMark(ref.folder, { kind: m.kind, value: m.value, at: new Date(Math.min(Date.parse(m.at), now)).toISOString() }, true);
        marked.add(ref);
      }
      // The folder may still come with the sent mark.
      else if (dir && m.kind !== 'applied' && sentFailed) throw new Error('no application folder yet');
      else if (m.value) console.warn(`mark ${m.kind} of ${m.id} dropped: ${dir ? 'no application folder' : 'the session was deleted'}`);
      settled.push(m);
    } catch (e) {
      sentFailed ||= m.kind === 'applied' && m.value;
      console.warn(`mark ${m.kind} of ${m.id} not applied: ${errorText(e)}`);
    }
  }
  if (marked.size) takeForms(settings, scan?.apps);
  return { settled, applications: [...marked].map(({ folder, app }) => ({ ...app, folder: toWindowsPath(folder) })) };
}

/**
 * The applications sent through Hirify as marks dated by Hirify, for the vacancies analysed here (by their page on
 * Hirify; the user's decision, 2026-12-03: others are not added). As waiting marks: a later change wins; one set already,
 * or older than the mark's last change (a click, a letter, an earlier one of Hirify), is not sent (nothing to change).
 */
function hirifyMarks(list: HirifyApplication[], settings: Folders): Mark[] {
  const { apps } = scanApplications(rootDirOf(settings));
  return list.flatMap((h) => {
    const ids = h.sessionIds ?? [];
    const id = ids.at(-1);
    if (!id) return [];
    // A mark set already stays as it is: its time links the letters ("sent"), and the first date stays.
    const app = (apps.find((a) => ids.some((x) => a.app.sessionIds.includes(x))) ?? apps.find((a) => a.app.urls?.some((u) => canonicalUrl(u) === canonicalUrl(h.url))))?.app;
    const set = (k: Mark['kind'], at: string) => (app?.[`${k}ChangedAt`] ?? '') >= at || (k === 'applied' ? app?.status === 'applied' : !!app?.[`${k}At`]);
    const at = (t?: string) => (t && !Number.isNaN(Date.parse(t)) ? t : '');
    return [
      { id, kind: 'applied' as const, value: true, at: at(h.appliedAt) },
      { id, kind: 'interview' as const, value: true, at: at(h.interviewAt) },
      { id, kind: 'rejected' as const, value: true, at: at(h.rejectedAt) },
    ].filter((m) => m.at && !set(m.kind, m.at));
  });
}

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
          const meta = JSON.parse(read('meta.json'));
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
    fs.writeFileSync(
      path.join(dir, 'chat.md'),
      '# Чат в браузере об этом анализе\n' + all.map((t) => `\n## ${t.at} — вопрос\n\n${t.question}\n\n### Ответ (${t.model})\n\n${t.text}\n`).join(''),
    );
    return c.json({ ok: true });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});

/** A form the user is filling in: sent again with every change, the whole record each time (of its markup only what is new). */
app.post('/forms', async (c) => {
  const { form, settings } = await c.req.json<{ form: unknown; settings: Folders }>();
  if (!isSavedForm(form)) return c.json({ error: tr('Форма записана не полностью.', 'The form was not recorded whole.') }, 400);
  const sessionsDir = sessionsDirOf(settings);
  if (!fs.existsSync(sessionsDir)) return noSessions(c); // the same disk
  const rootDir = rootDirOf(settings);
  let apps: ApplicationRef[] | undefined;
  const folderOf = (id: string) => folderOfForms(settings, (apps ??= listApplications(rootDir)))(id);
  saveForm(rootDir, form, sessionIdOf(sessionsDir, form.owner?.id), folderOf, () => (apps ??= listApplications(rootDir)).map((a) => a.folder), formPlaced(settings));
  return c.json({ ok: true });
});

/** The extension's log of problems, into <root>/logs/problems.json for Claude to read. */
app.post('/problems', async (c) => {
  const { problems, settings } = await c.req.json<{ problems: unknown[]; settings: Folders }>();
  if (!Array.isArray(problems) || !problems.every(isProblem)) return c.json({ error: 'bad problems' }, 400);
  const file = path.join(rootDirOf(settings), 'logs', 'problems.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let saved: Problem[] = [];
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8')).problems.filter(isProblem);
  } catch {} // the first one, or a broken file (also JSON of another shape): a log is not worth an error
  fs.writeFileSync(file, JSON.stringify({ companion: VERSION, problems: mergeProblems(saved, problems) }, null, 2));
  return c.json({ ok: true });
});

/** The history list, and every application's status (the list has only the newest analyses). */
app.post('/history', async (c) => {
  const s = await c.req.json<Folders>().catch(() => ({}) as Folders);
  const dir = sessionsDirOf(s);
  if (!fs.existsSync(dir)) return noSessions(c);
  const costs = new Map<string, number | null>();
  const costOf = (id: string, meta?: { costUsd?: number }) => {
    if (!costs.has(id)) costs.set(id, isSessionId(id) ? sessionCost(path.join(dir, id), meta) : null);
    return costs.get(id)!;
  };
  const sessions = listSessions(dir);
  for (const m of sessions) costOf(m.id, m);
  const listed = new Set(sessions.map((m) => m.id));
  // The application's cost: every analysis of the vacancy (repeats, the original posting's tab) and its searches;
  // null when any of them is unknown, so a partial sum never passes for the total.
  const byId = new Map<string, Pick<Application, 'status' | 'mail'> & { folder: string; interviewAt: string | null; rejectedAt: string | null; costUsd: number | null }>();
  const applications = listApplications(rootDirOf(s));
  for (const { folder, app } of applications) {
    if (!app.sessionIds.some((id) => listed.has(id))) continue; // not shown: not priced
    const costUsd = sumCosts(app.sessionIds.filter((id) => id !== app.manual).map((id) => costOf(id)));
    const info = { folder: path.basename(folder), status: app.status, interviewAt: app.interviewAt ?? null, rejectedAt: app.rejectedAt ?? null, mail: app.mail, costUsd };
    for (const id of app.sessionIds) byId.set(id, info);
  }
  return c.json({
    applications: withWindowsFolders(applications),
    notes: looseNotes(rootDirOf(s)),
    rows: sessions.map((m) => {
      const a = byId.get(m.id);
      return { ...m, costUsd: costOf(m.id, m), application: a?.folder ?? null, applicationStatus: a?.status ?? null, interviewAt: a?.interviewAt ?? null, rejectedAt: a?.rejectedAt ?? null, mail: a?.mail, applicationCostUsd: a?.costUsd ?? null };
    }),
  });
});

app.post('/sessions/:id/cv', async (c) => {
  const s = await c.req.json<Folders & { template?: CvTemplate }>().catch(() => ({}) as Folders & { template?: CvTemplate });
  if (s.template !== undefined && s.template !== 'standard' && s.template !== 'pmo') return c.json({ error: tr('Неизвестный шаблон резюме.', 'Unknown resume template.') }, 400);
  try {
    const dir = sessionDir(sessionsDirOf(s), c.req.param('id'));
    const opts = { sessionDir: dir, rootDir: rootDirOf(s), masterCvDir: masterCvDirOf(s), positionMinKeywords: minKeywordsOf(s), template: s.template };
    // In the folder's queue with accept and the closes: two quick clicks must not build one copy twice.
    const folder = ensureApplication(opts).folder;
    takeForms(s);
    const r = await inFolderOrder(folder, () => prepareCv(opts));
    // Word opens as its own queued job: the answer does not wait for Word (up to 90 s with a dialog),
    // and a close queued later by "Отклик отправлен" still comes after the open.
    if (r.open) void inFolderOrder(folder, () => openForReview(r.file));
    return c.json({ ok: true, created: r.created, file: toWindowsPath(r.file), note: r.note, application: { ...r.app, folder: toWindowsPath(r.folder) } });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});

/**
 * Explorer work on a vacancy folder (accept: Word + open the folder; applied: close its windows) runs one
 * job at a time in click order, so a close never misses or shuts the window an accept is opening.
 */
const folderQueue = new Map<string, Promise<unknown>>();
function inFolderOrder<T>(folder: string, job: () => Promise<T>): Promise<T> {
  const run = (folderQueue.get(folder) ?? Promise.resolve()).then(job, job);
  const tail = run.catch(() => {});
  folderQueue.set(folder, tail);
  void tail.then(() => folderQueue.get(folder) === tail && folderQueue.delete(folder));
  return run;
}

app.post('/sessions/:id/cv/accept', async (c) => {
  const s = await c.req.json<Folders>().catch(() => ({}) as Folders);
  try {
    const dir = sessionDir(sessionsDirOf(s), c.req.param('id'));
    const where = () => locateCv({ sessionDir: dir, rootDir: rootDirOf(s) });
    const { folder, file: seen } = where();
    const { accepted, app, shown, file } = await inFolderOrder(folder, async () => {
      // A rebuild queued before may have replaced the copy: never accept one the user has not seen.
      const { file } = where();
      if (file !== seen) throw new Error(tr('Копия резюме пересобрана: проверьте её в Word и нажмите ещё раз.', 'The resume copy was rebuilt: check it in Word and press again.'));
      const accepted = await acceptAll(file);
      const app = setReady(folder);
      // Every click opens it: the click is how the user asks for the file to drag into the form.
      return { accepted, app, shown: await showInFolder(file), file };
    });
    return c.json({ ok: true, accepted, shown, file: toWindowsPath(file), application: { ...app, folder: toWindowsPath(folder) } });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});

/**
 * The web search for the original posting by Claude (slow, costs tokens), when the extension cannot make it
 * itself (claude -p, or the API refused the browser). The extension verifies the candidates in tabs.
 */
app.post('/source/candidates', async (c) => {
  const b = await c.req.json<{
    settings: Settings;
    /** The analysis's stable id: the extension's, else the session's. */
    sessionId: string;
    vacancy: WebVacancy;
  }>();
  try {
    // The web step has its own model (settings: a cheap one is enough to find a company site).
    const llm = { ...b.settings, model: b.settings.sourceModel || b.settings.model };
    const r = await searchOnce(sessionsDirOf(b.settings), b.sessionId, () => webCandidates(llm, b.vacancy));
    return c.json({ candidates: r.candidates, companyWebsite: r.companyWebsite });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : String(e), sessionId: b.sessionId }, 500);
  }
});

/** Workday boards that refused the extension's own request; curl may get through. */
app.post('/source/workday', async (c) => {
  const { boards, title } = await c.req.json<{ boards: BoardRef[]; title: string }>();
  return c.json({ jobs: (await Promise.all(boards.slice(0, 5).map((b) => workdayJobs(b, title).catch(() => [])))).flat() });
});

/**
 * The search for the original posting of a session (by its id or the extension's): its result (shown again on
 * repeats without searching) and the web search made in the browser. Each part comes when it is ready, maybe
 * more than once.
 */
app.post('/sessions/:id/source', async (c) => {
  const b = await c.req.json<Folders & { result?: SourceResult; web?: WebSearch }>();
  const sessionsDir = sessionsDirOf(b);
  if (!fs.existsSync(sessionsDir)) return noSessions(c);
  const dir = findSession(sessionsDir, c.req.param('id'));
  if (!dir) return c.json({ ok: true }); // deleted
  try {
    if (b.result) saveSource(dir, b.result);
    if (b.web) saveWeb(dir, b.web);
    // A result may change the main link of the vacancy that lists it (written only when it does).
    const ref = b.result ? listedIn(listApplications(rootDirOf(b)), path.basename(dir)) : undefined;
    if (ref) refreshMainUrl(ref.folder, sessionsDir);
    return c.json({ ok: true });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});

/**
 * The resume went out: its folder window (opened by "Принять все правки") and the copy in Word are done.
 * Not awaited: PowerShell takes seconds, the answer must not wait for a best-effort cleanup.
 * Checked again when its turn comes: an un-mark sent meanwhile cancels the close.
 */
function closeSent(folder: string): void {
  void inFolderOrder(folder, async () => {
    const applied = () => {
      const a = readApplication(folder);
      return a?.status === 'applied' ? a : null;
    };
    if (!applied()) return;
    await closeFolderWindows(folder);
    const now = applied(); // again: the Explorer close takes seconds
    if (now?.cvFile) await closeDocument(path.join(folder, now.cvFile));
  });
}

/** A JSON answer, or the error's text with 400 (it goes to the journal: an error here must never quote what the user typed, such as a phone, code or password). */
const jsonOr400 = (run: (c: Context) => Promise<unknown>) => async (c: Context) => {
  try {
    return c.json(await run(c));
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
};

/** Rejects with `error` after `ms`: the panel waits for the answer. */
const brief = <T,>(p: Promise<T>, ms: number, error: string) => {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([p, new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error(error)), ms)))]).finally(() => clearTimeout(timer));
};

/**
 * The vacancy's Telegram contacts that are in its text with the kind of each chat (only a read: searchPublicChat;
 * `telegramError` says why the kinds are not known), and those already sent to (the "Send" button).
 */
app.post('/sessions/:id/telegram', jsonOr400(async (c) => {
  const s = await c.req.json<Folders>().catch(() => ({}) as Folders);
  const { ref, processed, offer } = telegramTarget(s, c.req.param('id')!);
  const text = caption(processed, '', ref.app.title).text; // the link is only in the entities
  const vacancyText = vacancyFileText(ref.folder);
  const contacts = telegramContacts(processed, vacancyText, ref.app, autoTelegram(ref.app, ref.folder, sessionsDirOf(s)));
  // Why the kinds of chat are unknown (not signed in, not built, Telegram unreachable): shown in the panel.
  let telegramError = '';
  if (contacts.length) {
    // Briefly: the panel waits for this list. Only Telegram's "not found" (400) says a name is missing; a timeout, a rate limit or a refusal says nothing.
    const slow = tr('Telegram отвечает слишком долго.', 'Telegram answers too slowly.');
    const sender = await brief(telegramSender(), 30_000, slow).catch((e: unknown) => ((telegramError = e instanceof Error ? e.message : String(e)), null));
    if (sender)
      await Promise.all(contacts.map(async (t) => (t.chat = await brief(sender.resolve(t.username), 8000, slow).then((r) => r.chat, (e) => (e instanceof TelegramError && e.code === 400 ? 'missing' as const : 'unknown' as const)))));
  }
  const letter = offer ? replyLetter(processed, offer) : draftLetter(processed, vacancyLink(ref.app), ref.app.title);
  return {
    contacts, telegramError, sent: ref.app.telegram?.sent ?? [], caption: text,
    emails: vacancyEmails(rootDirOf(s), processed, vacancyText, ref.app, offer), drafts: ref.app.emailDrafts ?? [], letter: `${letter.subject}\n\n${letter.body}`,
  };
}));

/** The ticked recipients of a sending, its folder and the analysis's answer (telegramTarget). */
async function sending(c: Context, none: string): Promise<{ s: Folders; to: string[] } & ReturnType<typeof telegramTarget>> {
  const s = await c.req.json<Folders & { to?: unknown }>().catch(() => ({}) as Folders & { to?: unknown });
  const to = Array.isArray(s.to) ? s.to.filter((t): t is string => typeof t === 'string') : [];
  if (!to.length) throw new Error(none);
  return { s, to, ...telegramTarget(s, c.req.param('id')!) };
}

/** A sending that went out marks the application sent, as its button does; the application as the panel gets it. */
function markSent(ref: ApplicationRef, at: string | undefined) {
  let app = readApplication(ref.folder)!;
  if (at && app.status !== 'applied') {
    app = setMark(ref.folder, { kind: 'applied', value: true, at });
    closeSent(ref.folder);
  }
  return { ...app, folder: toWindowsPath(ref.folder) };
}

/** The resume open in Word is saved and closed before it is sent (the user's decision, 2026-12-04): what goes out is what was saved. */
async function saveAndClose(ref: ApplicationRef): Promise<void> {
  if (ref.app.cvFile) await closeDocument(path.join(ref.folder, ref.app.cvFile));
}

/**
 * The application by e-mail (mail-draft.ts): a Gmail draft to the ticked addresses, which marks nothing, or the letter
 * itself sent at once (the user's decision, 2026-12-04), which marks the application sent, as Telegram's does.
 */
for (const send of [false, true]) {
  app.post(`/sessions/:id/email/${send ? 'send' : 'draft'}`, jsonOr400(async (c) => {
    const { s, to, ref, processed, offer } = await sending(c, tr('Не выбран ни один адрес.', 'No address is ticked.'));
    const draft = await inFolderOrder(ref.folder, () => makeDraft(rootDirOf(s), ref, processed, to, gmail, { send, before: () => saveAndClose(ref), offer }));
    return send ? { draft, application: markSent(ref, draft.at) } : { draft };
  }));
}

/** Sends the application in Telegram to the ticked contacts; one that went out (confirmed) marks it sent, as its button. */
app.post('/sessions/:id/telegram/send', jsonOr400(async (c) => {
  const { s, to, ref, processed } = await sending(c, tr('Не выбран ни один контакт.', 'No contact is ticked.'));
  const r = await inFolderOrder(ref.folder, () => sendApplication(rootDirOf(s), ref, processed, to, telegramSender, undefined, sessionsDirOf(s), () => saveAndClose(ref)));
  return { ...r, application: markSent(ref, r.sent.find((x) => !x.unconfirmed)?.at) };
}));

/**
 * The vacancy folder of an analysis with its resume, that analysis's answer (its contacts, title, language) and the letter offering
 * the job it was made from, if it was (`offerAt` its own address: another vacancy may list that thread's address after Дубль or a join).
 */
function telegramTarget(s: Folders, id: string): { ref: ApplicationRef; processed: PostProcessed; offer?: MailOffer } {
  const dir = sessionDir(sessionsDirOf(s), id);
  const ref = applicationOf(dir, rootDirOf(s));
  if (!ref) throw new Error(tr('У вакансии ещё нет папки: сначала подготовьте резюме.', 'The vacancy has no folder yet: prepare the resume first.'));
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')) as SessionMeta;
  return { ref, processed: JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8')) as PostProcessed, offer: offerAt(rootDirOf(s), meta.url ?? '') };
}

/** The date the user gave a mark (the timeline's ✎ and "＋"), else none: the click's time. */
const whenOf = (w: unknown, sent = false): string | undefined => {
  if (w === undefined || w === null || w === '') return undefined;
  if (typeof w !== 'string' || Number.isNaN(Date.parse(w))) throw new Error(tr('Непонятная дата.', 'An unknown date.'));
  // A mark is what happened: never ahead (an interview ahead is added as one; the user's decision, 2026-12-08).
  if (Date.parse(w) > Date.now() + 60_000)
    throw new Error(sent ? tr('Отклик не может быть отправлен в будущем.', 'An application cannot be sent ahead.')
      : tr('Отметка не может быть в будущем: собес впереди добавьте как событие «Собес».', 'A mark cannot be ahead: add an interview ahead as an event “Interview”.'));
  return new Date(w).toISOString();
};

/** The user corrects what the model read in letters (the timeline of the vacancy's page): whether one waits for the user's step, an interview's time (null: none), `checked` takes the flag "unsure" away. */
app.post('/sessions/:id/letters', jsonOr400(async (c) => {
  const s = await c.req.json<Folders & { letters?: unknown; asks?: unknown; meeting?: unknown; checked?: unknown }>().catch(() => ({}) as Folders & { letters?: unknown; asks?: unknown; meeting?: unknown; checked?: unknown });
  const ids = s.letters;
  const m = s.meeting as LetterMeeting | null | undefined;
  if (!Array.isArray(ids) || !ids.length || !ids.every((x) => typeof x === 'string')) throw new Error(tr('Не названы письма.', 'No letters named.'));
  if (s.asks !== undefined && typeof s.asks !== 'boolean') throw new Error(tr('Непонятно, ждёт ли письмо вашего шага.', 'Unknown whether the letter waits for your step.'));
  if (m != null && !(typeof m.at === 'string' && (m.at === '' ? m.held === true : !Number.isNaN(Date.parse(m.at)))))
    throw new Error(tr('Непонятное время собеса.', 'An unknown time of the interview.'));
  const { folder } = pageFolder(s, c.req.param('id')!);
  const app = await inFolderOrder(folder, async () =>
    updateApplication(folder, (a) => {
      const found = (a.mail ?? []).filter((l) => ids.includes(l.id));
      if (found.length !== ids.length) throw new Error(tr('Письма нет у этой вакансии.', 'The letter is not of this vacancy.'));
      for (const l of found) {
        if (typeof s.asks === 'boolean') l.asks = s.asks;
        // Corrected by hand: no more to be checked.
        if (m === null) delete l.meeting;
        else if (m) l.meeting = { at: m.at, ...(m.by && { by: true }), ...(m.held && { held: true }) };
        if (s.checked === true) delete l.meeting?.unsure;
      }
    }));
  return { application: { ...app, folder: toWindowsPath(folder) } };
}));

/** The user marks the application as sent (or takes the mark back). Creates the folder if needed. */
app.post('/sessions/:id/applied', async (c) => {
  const s = await c.req.json<Folders & { applied?: boolean; when?: unknown }>().catch(() => ({}) as Folders & { applied?: boolean; when?: unknown });
  try {
    // Checked before the folder is made: a refused date makes nothing.
    const when = whenOf(s.when, true);
    const id = c.req.param('id');
    const rootDir = rootDirOf(s);
    // Added by hand, or its analysis was deleted: only the folder knows the id.
    // The folder's list first, as vacancyById: a manual id is no session, and an unreadable one must not stop its mark.
    const apps = listApplications(rootDir);
    const listed = listedIn(apps, id);
    const dir = listed ? null : findSession(sessionsDirOf(s), id);
    const ref = listed ?? ensureApplication({ sessionDir: dir ?? sessionDir(sessionsDirOf(s), id), rootDir, masterCvDir: masterCvDirOf(s), apps });
    takeForms(s, apps);
    const app = setMark(ref.folder, { kind: 'applied', value: s.applied !== false, at: new Date().toISOString() }, false, when);
    // Sent now (also "＋" with its default time): Word and Explorer close as on a click; not for a sending of another day.
    if (s.applied !== false && (!when || Math.abs(Date.parse(when) - Date.now()) < 60 * 60_000)) closeSent(ref.folder);
    return c.json({ ok: true, application: { ...app, folder: toWindowsPath(ref.folder) } });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});

/**
 * The user marks that the company invited them to an interview, or refused (or takes the mark back). Only on a
 * vacancy that has its folder: creating one here would claim a resume that was never prepared.
 */
for (const kind of ['interview', 'rejected'] as const)
  app.post(`/sessions/:id/${kind}`, async (c) => {
    const s = await c.req.json<Folders & Partial<Record<typeof kind, boolean>> & { when?: unknown }>().catch(() => ({}) as Folders & Partial<Record<typeof kind, boolean>> & { when?: unknown });
    try {
      // Found as the vacancy's page finds it (it marks from there).
      const ref = pageFolder(s, c.req.param('id')!);
      const app = setMark(ref.folder, { kind, value: s[kind] !== false, at: new Date().toISOString() }, false, whenOf(s.when));
      return c.json({ ok: true, application: { ...app, folder: toWindowsPath(ref.folder) } });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });

const withWindowsFolders = (refs: ApplicationRef[]) => refs.map(({ folder, app }) => ({ ...app, folder: toWindowsPath(folder) }));

/** Reads the new letters in Gmail and links them to the applications (slow: several calls of Claude). */
app.post('/mail/check', async (c) => {
  const { settings, sentOnSite: given } = await c.req.json<{ settings: Settings; sentOnSite?: unknown }>();
  // Each with this companion's analyses of its page (newest last).
  const sessions = Array.isArray(given) && given.length ? savedSessions(sessionsDirOf(settings)).filter((x) => x.ok) : [];
  const hirify = (Array.isArray(given) ? given.filter(isHirifyApplication) : []).map((h) => ({
    ...h, sessionIds: sessions.filter((x) => canonicalUrl(x.url) === canonicalUrl(h.url)).map((x) => x.id).sort(),
    companyHere: sessions.some((x) => sameCompany(x.company, h.company)),
  }));
  try {
    // Hirify's marks first: then its letters find the folders they make.
    const marked = hirify.length ? applyMarks(hirifyMarks(hirify, settings), settings).applications : [];
    const r = await checkMail(rootDirOf(settings), { ...mailDeps(settings, sessionsDirOf(settings)), hirify, telegram: hirifyNotices });
    const applications = withWindowsFolders(r.applications);
    return c.json({ ...r, applications: [...marked.filter((m) => !applications.some((a) => a.folder === m.folder)), ...applications] });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});

/** How far the check on its way is; null without one. */
app.post('/mail/progress', async (c) => {
  const s = await c.req.json<Folders>();
  return c.json({ progress: mailProgress(rootDirOf(s)) });
});

app.post('/mail/answer', async (c) => {
  const { settings, id, yes } = await c.req.json<{ settings: Settings; id: string; yes: boolean }>();
  try {
    const r = await answerMail(rootDirOf(settings), id, yes === true, mailDeps(settings, sessionsDirOf(settings)));
    return c.json({ ...r, applications: withWindowsFolders(r.applications) });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});

/** The questions waiting for an answer: no check, nothing is paid. */
app.post('/mail/questions', async (c) => c.json(mailQuestions(rootDirOf(await c.req.json<Folders>()))));

/** The letters offering a job found by the mail checks, not decided yet: vacancies of the Hirify window's queue (nothing paid, Gmail not asked). */
app.post('/mail/offers', async (c) => c.json({ offers: mailOffers(rootDirOf(await c.req.json<Folders>())) }));
/** One of them decided in the queue: not offered there again. Gmail is not touched. */
app.post('/mail/offers/decide', jsonOr400(async (c) => {
  const b = await c.req.json<Folders & { threadId?: unknown }>();
  if (typeof b.threadId !== 'string' || !b.threadId) throw new Error(tr('Нет письма.', 'No letter.'));
  decideOffer(rootDirOf(b), b.threadId);
  return { decided: true };
}));

/** The dashboard's audit page: what was done in Gmail (later Telegram), and what is linked where (nothing paid, Gmail not asked). */
app.post('/audit', async (c) => c.json(mailAudit(rootDirOf(await c.req.json<Folders>()))));

/** Telegram's login (the settings): its state, one step of it, the end of the session. */
app.post('/telegram/status', jsonOr400(() => telegramStatus()));
app.post('/telegram/login', jsonOr400(async (c) => telegramLogin((await c.req.json<{ login: TelegramLogin }>()).login)));
app.post('/telegram/logout', jsonOr400(() => telegramLogout()));

app.post('/mail/search', async (c) => {
  const { settings, query } = await c.req.json<{ settings: Settings; query: string }>();
  try {
    return c.json(await searchMail(rootDirOf(settings), String(query ?? ''), mailDeps(settings, sessionsDirOf(settings))));
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});

/** The user links a conversation to the vacancy of this analysis, or takes it away. */
for (const [route, change] of [['link', linkThread], ['unlink', unlinkThread]] as const)
  app.post(`/mail/${route}`, async (c) => {
    const { settings, id, threadId } = await c.req.json<{ settings: Settings; id: string; threadId: string }>();
    if (typeof id !== 'string' || typeof threadId !== 'string' || !/^\w{1,64}$/.test(threadId)) return c.json({ error: tr('Неверный запрос.', 'Bad request.') }, 400);
    try {
      const { ref } = vacancyById(settings, id);
      if (!ref) throw new Error(tr('У этой вакансии ещё нет папки отклика.', 'This vacancy has no application folder yet.'));
      const r = await change(rootDirOf(settings), ref.folder, threadId, mailDeps(settings, sessionsDirOf(settings)));
      return c.json({ ...r, applications: withWindowsFolders(r.applications) });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });

/** An application sent without JobPanic, see manual.ts. */
app.post('/manual', async (c) => {
  const { settings, application, choice } = await c.req.json<{ settings: Folders; application: unknown; choice?: ManualChoice }>();
  if (!isManual(application) || (choice !== undefined && choice !== 'existing' && choice !== 'new')) return c.json({ error: tr('Заполните компанию, позицию и дату, а ссылку укажите целиком.', 'Fill in the company, the position and the date; a link must be a whole one.') }, 400);
  try {
    const r = addManual({ rootDir: rootDirOf(settings), sessionsDir: sessionsDirOf(settings), masterCvDir: masterCvDirOf(settings) }, application, choice);
    if ('exists' in r) return c.json({ exists: withWindowsFolders([r.exists])[0] });
    takeForms(settings);
    return c.json({ application: withWindowsFolders([r.application])[0] });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});

/** Writes, changes or (an empty text) deletes a note of the vacancy. */
app.post('/sessions/:id/notes', async (c) => {
  const { note, ...s } = await c.req.json<Folders & { note: unknown }>();
  if (!isNoteChange(note)) return c.json({ error: tr('Заметка не прочитана.', 'The note was not read.') }, 400);
  try {
    const { id, ref } = vacancyById(s, c.req.param('id'));
    if (!ref && !findSession(sessionsDirOf(s), id)) throw new Error(tr('Эта вакансия не найдена.', 'This vacancy was not found.'));
    const ids = idsOfVacancy(s, id, ref);
    saveNote(rootDirOf(s), ref, ids, note);
    return c.json({ notes: notesOf(rootDirOf(s), ref, ids), application: ref && withWindowsFolders([ref])[0] });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});

/** The vacancy folder that lists this session (history rows are joined to folders the same way). */
const listedIn = (apps: ApplicationRef[], id: string) => apps.find((r) => r.app.sessionIds.includes(id));

function folderOfSession(s: Folders, id: string) {
  const ref = listedIn(listApplications(rootDirOf(s)), id);
  if (!ref) throw new Error(tr('У этой вакансии ещё нет папки отклика.', 'This vacancy has no application folder yet.'));
  return ref;
}

/** The vacancy's data changed by hand on its page (edit.ts): only in its folder. */
app.post('/sessions/:id/edit', jsonOr400(async (c) => {
  const s = await c.req.json<Folders & { edit?: VacancyEdit }>().catch(() => ({}) as Folders & { edit?: VacancyEdit });
  const ref = pageFolder(s, c.req.param('id')!);
  const application = await inFolderOrder(ref.folder, async () => editVacancy(ref, sessionsDirOf(s), s.edit ?? {}));
  return { application: { ...application, folder: toWindowsPath(ref.folder) } };
}));

/** "The same vacancy as…": the one without a folder joins the other's (`join.ts`). */
app.post('/sessions/:id/join', jsonOr400(async (c) => {
  const s = await c.req.json<Folders & { other?: string }>().catch(() => ({}) as Folders & { other?: string });
  if (typeof s.other !== 'string' || !s.other) throw new Error(tr('Не выбрана вакансия, к которой присоединить.', 'No vacancy to join is picked.'));
  const sessionsDir = sessionsDirOf(s);
  const a = vacancyById(s, c.req.param('id')!);
  const b = vacancyById(s, s.other, a.apps);
  const [fa, fb] = [a, b].map((x) => listingFolder(a.apps, sessionsDir, x.id));
  if (fa && fb && fa.folder !== fb.folder) throw bothHaveFolders();
  const ref = fa ?? fb;
  if (!ref) throw neitherHasFolder();
  const application = fa && fb ? fa.app : await inFolderOrder(ref.folder, async () => joinVacancy(ref, fa ? b.id : a.id, sessionsDir, a.apps));
  takeForms(s); // a form of the joined page waits for a folder
  return { application: { ...application, folder: toWindowsPath(ref.folder) } };
}));

/** "Дубль" of a repeat in the panel or the Hirify window: the page shown becomes an address of that vacancy's folder. */
app.post('/sessions/:id/address', jsonOr400(async (c) => {
  const s = await c.req.json<Folders & { url?: string }>().catch(() => ({}) as Folders & { url?: string });
  const { ref } = vacancyById(s, c.req.param('id')!);
  if (!ref) return { application: null };
  const application = typeof s.url === 'string' && namesOneJob(s.url) ? await inFolderOrder(ref.folder, async () => addAddress(ref, s.url!, sessionsDirOf(s))) : ref.app;
  return { application: { ...application, folder: toWindowsPath(ref.folder) } };
}));

/** The latest messages of the vacancy's linked chats and contacts, for its page (reading only, nothing saved). */
app.post('/sessions/:id/telegram/messages', jsonOr400(async (c) => {
  const s = await c.req.json<Folders>().catch(() => ({}) as Folders);
  const { app: a, folder } = pageFolder(s, c.req.param('id')!);
  const chats = a.telegram?.chats ?? [];
  // Linked by hand, and those linked by themselves (autoTelegram).
  const usernames = [...new Map([...(a.telegram?.contacts ?? []), ...autoTelegram(a, folder, sessionsDirOf(s)).map((x) => x.username)].map((u) => [u.toLowerCase(), u])).values()];
  if (!chats.length && !usernames.length) return { threads: [] };
  return { threads: await brief(telegramThreads(chats, usernames), 60_000, tr('Telegram отвечает слишком долго.', 'Telegram answers too slowly.')) };
}));

/**
 * What Hirify gave for the analysis (the panel's "Open the original"): its Telegram contacts are linked to the vacancy by
 * themselves (autoTelegram). An analysis the companion does not have yet is skipped: the same reveal again is free.
 */
app.post('/sessions/:id/hirify', jsonOr400(async (c) => {
  const b = await c.req.json<Folders & { contacts?: unknown }>().catch(() => ({}) as Folders & { contacts?: unknown });
  const contacts = Array.isArray(b.contacts) ? b.contacts.filter((x): x is string => typeof x === 'string' && !!telegramUsername(x)) : [];
  const dir = findSession(sessionsDirOf(b), c.req.param('id')!);
  if (!dir || !contacts.length) return { saved: false };
  fs.writeFileSync(path.join(dir, HIRIFY_FILE), JSON.stringify({ at: new Date().toISOString(), contacts }, null, 2));
  return { saved: true };
}));

/** The queue of vacancies: the Hirify bot's messages not read yet (reading only). */
app.post('/hirify/queue', jsonOr400(async () => brief(hirifyQueue(), 60_000, tr('Telegram отвечает слишком долго.', 'Telegram answers too slowly.'))));

/** A vacancy of the queue gone through: its message is marked read in the bot's chat, with those before it; audited. */
app.post('/hirify/read', jsonOr400(async (c) => {
  const b = await c.req.json<Folders & { messageId?: unknown; title?: unknown }>().catch(() => ({}) as Folders & { messageId?: unknown; title?: unknown });
  const messageId = Number(b.messageId);
  if (!Number.isSafeInteger(messageId) || messageId <= 0) throw new Error(tr('Нет сообщения.', 'No message.'));
  const line = (error?: string): AuditEntry => ({ at: new Date().toISOString(), action: 'read', ok: !error, to: `@${HIRIFY_BOT}`, messageId, ...(typeof b.title === 'string' && { chat: b.title.slice(0, 200) }), ...(error && { error }) });
  try {
    await brief(markHirifyRead(messageId), 60_000, tr('Telegram отвечает слишком долго.', 'Telegram answers too slowly.'));
  } catch (e) {
    audit(rootDirOf(b), 'telegram', [line(e instanceof Error ? e.message : String(e))]);
    throw e;
  }
  audit(rootDirOf(b), 'telegram', [line()]);
  return { read: true };
}));

/** The newest Telegram chats, to link one to a vacancy (reading only). */
app.post('/telegram/chats', jsonOr400(async () => ({ chats: await brief(telegramChats(), 60_000, tr('Telegram отвечает слишком долго.', 'Telegram answers too slowly.')) })));

/** The dashboard's 🗑: the vacancy's folder and analyses move to <root>\\deleted (remove.ts). */
app.post('/vacancy/delete', jsonOr400(async (c) => {
  const s = await c.req.json<Folders & { ids?: unknown }>().catch(() => ({}) as Folders & { ids?: unknown });
  const ids = Array.isArray(s.ids) ? s.ids.filter((x): x is string => typeof x === 'string' && !!x) : [];
  if (!ids.length) throw new Error(tr('Не указана вакансия.', 'No vacancy given.'));
  const r = removeVacancy(rootDirOf(s), sessionsDirOf(s), ids);
  return { ...r, to: toWindowsPath(r.to) };
}));

/** The position as the user writes it, by hand on the dashboard: the application's title (the folder's name stays). */
app.post('/sessions/:id/title', jsonOr400(async (c) => {
  const s = await c.req.json<Folders & { title?: unknown }>().catch(() => ({}) as Folders & { title?: unknown });
  const title = typeof s.title === 'string' ? s.title.replace(/\s+/g, ' ').trim() : '';
  if (!title) throw new Error(tr('Позиция не может быть пустой.', 'The position cannot be empty.'));
  const { folder } = folderOfSession(s, c.req.param('id')!);
  const app = await inFolderOrder(folder, async () => updateApplication(folder, (a) => void (a.title = title)));
  return { application: { ...app, folder: toWindowsPath(folder) } };
}));

/** The user's marks of no folder (user-marks.ts): the browser sends its copy, the newer one is kept and given back. */
app.post('/user-marks', jsonOr400(async (c) => {
  const { settings, data } = await c.req.json<{ settings?: Folders; data?: unknown }>();
  if (data !== undefined && !isUserMarks(data)) throw new Error(tr('Непонятные отметки.', 'Unknown marks.'));
  return { data: syncUserMarks(rootDirOf(settings), data) };
}));

/** The user's outcome, rounds, whose move, interviews added by hand (the extension's `lib/outcome.ts`); each field given replaces the old, null takes it away. */
app.post('/sessions/:id/outcome', jsonOr400(async (c) => {
  const s = await c.req.json<Folders & { outcome?: unknown; rounds?: unknown; turn?: unknown; meetings?: unknown }>().catch(() => ({}) as Folders & { outcome?: unknown; rounds?: unknown; turn?: unknown; meetings?: unknown });
  const o = s.outcome;
  if (o !== undefined && o !== null && !isOutcome(o))
    throw new Error(tr('Непонятный исход вакансии.', 'An unknown outcome of the vacancy.'));
  const turn = s.turn;
  if (turn !== undefined && turn !== null && !isTurn(turn)) throw new Error(tr('Непонятно, чей ход.', 'Unknown whose move it is.'));
  const meetings = s.meetings;
  if (meetings !== undefined && !isHandMeetings(meetings)) throw new Error(tr('Непонятные собесы.', 'Unknown interviews.'));
  const rounds = s.rounds;
  if (rounds !== undefined && rounds !== null && !(Number.isInteger(rounds) && (rounds as number) > 0 && (rounds as number) <= 50))
    throw new Error(tr('Число раундов должно быть от 1 до 50.', 'The rounds must be from 1 to 50.'));
  // Found as the vacancy's page finds it (by its address or group too), not only by the analyses it lists.
  const { folder } = pageFolder(s, c.req.param('id')!);
  const app = await inFolderOrder(folder, async () =>
    updateApplication(folder, (a) => {
      if (o === null) delete a.outcome;
      else if (o) a.outcome = { kind: o.kind, at: o.at };
      if (rounds === null) delete a.interviewRounds;
      else if (rounds !== undefined) a.interviewRounds = rounds as number;
      if (turn === null) delete a.turn;
      else if (turn) a.turn = { kind: turn.kind, at: turn.at };
      if (meetings && !meetings.length) delete a.meetings;
      else if (meetings) a.meetings = meetings.map(({ id, at, addedAt }) => ({ id, at, ...(addedAt && { addedAt }) }));
    }));
  return { application: { ...app, folder: toWindowsPath(folder) } };
}));

/** Opens the vacancy folder in Explorer, with the resume selected when it is there. */
app.post('/sessions/:id/open-folder', async (c) => {
  const s = await c.req.json<Folders>().catch(() => ({}) as Folders);
  try {
    const { folder } = folderOfSession(s, c.req.param('id'));
    // In the folder's queue: a close still pending after "Отклик отправлен" must not shut this window.
    await inFolderOrder(folder, () => {
      const cvFile = readApplication(folder)?.cvFile;
      const file = cvFile ? path.join(folder, cvFile) : '';
      return openInExplorer(file && fs.existsSync(file) ? file : folder);
    });
    return c.json({ ok: true });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});

/** The analysis and the application a page is opened by: by the extension's id too. An application can list an analysis that was deleted. */
function vacancyById(s: Folders, given: string, apps = listApplications(rootDirOf(s))): { id: string; ref: ApplicationRef | null; apps: ApplicationRef[] } {
  const sessionsDir = sessionsDirOf(s);
  const dir = listedIn(apps, given) ? null : findSession(sessionsDir, given);
  const id = dir ? path.basename(dir) : given;
  return { id, ref: (dir ? shownFolder(dir, rootDirOf(s), apps) : listedIn(apps, id)) ?? null, apps };
}

/** The folder of the vacancy's page, found as the page finds it (by any analysis of it, not only one it lists). */
function pageFolder(s: Folders, id: string): ApplicationRef {
  const { ref } = vacancyById(s, id);
  if (!ref) throw new Error(tr('У этой вакансии ещё нет папки отклика.', 'This vacancy has no application folder yet.'));
  return ref;
}

/** Every analysis of the vacancy a page is opened by, the one asked for first: its notes can be under any of them. */
const idsOfVacancy = (s: Folders, id: string, ref: ApplicationRef | null) => [
  ...new Set([id, ...(ref?.app.sessionIds ?? []), ...vacancyGroup(sessionsDirOf(s), [id]).sessions.map((x) => x.id)]),
];

/** Opens something of a vacancy on the computer, see open.ts. */
app.post('/sessions/:id/open', async (c) => {
  const s = await c.req.json<Folders & OpenTarget>().catch(() => ({}) as Folders & OpenTarget);
  try {
    const { id, ref } = vacancyById(s, c.req.param('id'));
    const dir = isSessionId(id) ? path.join(sessionsDirOf(s), id) : null;
    const open = async () => {
      const target = openPath(s, ref, dir);
      await (fs.statSync(target).isDirectory() ? openInExplorer(target) : openFile(target));
    };
    // As for the folder: not to be shut by a close that is still pending.
    await (ref ? inFolderOrder(ref.folder, open) : open());
    return c.json({ ok: true });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});

/** The chat in the browser about an analysis, as saved (chat.json); none when it cannot be read: the page goes on without it. */
const chatOf = (dir: string): SavedTurn[] => {
  try {
    const turns: unknown = JSON.parse(fs.readFileSync(path.join(dir, 'chat.json'), 'utf8')).turns;
    return Array.isArray(turns) ? turns.filter(isSavedTurn).map(savedTurn) : [];
  } catch {
    return [];
  }
};

/** A saved vacancy for its page: its text (the original may be gone), the analysis, and its application, if there is one. */
app.post('/sessions/:id/vacancy', async (c) => {
  const s = await c.req.json<Folders>().catch(() => ({}) as Folders);
  try {
    const sessionsDir = sessionsDirOf(s);
    const { id, ref, apps } = vacancyById(s, c.req.param('id'));
    // The folder's text (what the resume was made for); when it is missing or only a scrap (a bad first
    // capture), the newest analysis with a full one. Ids start with the date, so they sort by time.
    const sessions = [...new Set([...(ref?.app.sessionIds ?? []), id])].sort().reverse().filter(isSessionId).map((x) => path.join(sessionsDir, x));
    const saved = [...(ref ? [ref.folder] : []), ...sessions]
      .map((dir) => path.join(dir, 'vacancy.md'))
      .filter((f) => fs.existsSync(f))
      .map((f) => parseVacancyMd(fs.readFileSync(f, 'utf8')));
    const v = saved.find((x) => x.description.length >= MIN_TEXT) ?? saved[0];
    if (!v) throw new Error(tr('Сохранённого описания этой вакансии нет.', 'There is no saved description of this vacancy.'));
    // Those that can be read; the main one first: the one asked for, else the newest.
    const analyses = [...new Set([path.join(sessionsDir, id), ...sessions])].filter((d) => sessions.includes(d)).flatMap((d) => {
      try {
        return [savedAnswer(sessionsDir, path.basename(d))];
      } catch {
        return [];
      }
    });
    const [analysis] = analyses;
    const letters = ref && Object.fromEntries((ref.app.mail ?? []).flatMap((m) => {
      const letter = readLetter(ref.folder, m);
      return letter ? [[m.id, letter]] : [];
    }));
    return c.json({
      company: ref?.app.company ?? analysis?.data.result.vacancy.company ?? '',
      title: ref?.app.title ?? analysis?.data.result.vacancy.title ?? '',
      ...v,
      analyses: analyses.map(({ createdAt, url, data }) => ({ id: data.sessionId, clientId: data.clientId, createdAt, url, sourceFound: data.source?.status === 'found', report: renderReport(data), chat: chatOf(path.join(sessionsDir, data.sessionId)) })), // in the interface language
      letters,
      notes: notesOf(rootDirOf(s), ref, idsOfVacancy(s, id, ref)),
      questions: ref ? mailQuestions(rootDirOf(s), apps).questions.filter((q) => ref.app.sessionIds.includes(q.application)) : [],
      application: ref ? { ...ref.app, folder: toWindowsPath(ref.folder) } : null,
      telegramAuto: ref ? autoTelegram(ref.app, ref.folder, sessionsDir) : [],
      resume: ref && (await sentCvDiff(ref, masterCvDirOf(s))),
    });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});

app.post('/sessions/:id/continue', async (c) => {
  const s = await c.req.json<{ sessionsDir?: string; rootDir?: string; target?: 'desktop' | 'terminal' }>().catch(() => ({}) as any);
  try {
    const dir = sessionDir(sessionsDirOf(s), c.req.param('id'));
    const how = await continueSession(dir, s.target ?? 'desktop');
    return c.json({ ok: true, how, sessionPath: toWindowsPath(dir) });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});

serve({ fetch: app.fetch, port: PORT, hostname: '127.0.0.1' }, (i) => {
  console.log(`JobPanic companion on http://localhost:${i.port}, sessions: ${DEFAULT_SESSIONS_DIR}`);
  // The first search reads every saved session from the slow Windows disk (1.5 s and growing): do it now,
  // not in the first analysis. Best effort; other folders from the settings are read on first use.
  try {
    findMatches(DEFAULT_SESSIONS_DIR, { url: '', description: '' });
    findApplication(DEFAULT_ROOT_DIR, { sessionIds: [], url: '', description: '' });
  } catch (e) {
    console.warn('saved sessions not read at start:', e);
  }
  takeForms({}); // never throws; those that could not be moved before (the default folders; others on their next click)
  try {
    // Folders made before the main link was kept, or whose link is unknown (no address at all): the default root only.
    for (const { folder, app } of listApplications(DEFAULT_ROOT_DIR)) if (!app.mainUrl) refreshMainUrl(folder, DEFAULT_SESSIONS_DIR);
  } catch (e) {
    console.warn('main links not chosen at start:', e);
  }
});
