import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { routePath } from 'hono/route';
import { LANG_HEADER, isLang } from '../../shared/i18n.ts';
import { inLang } from './lang.ts';
import { VERSION } from './version.ts';
import { startPreparing } from './hirify-prepare.ts';
import { followPdfs } from './pdf-follow.ts';
import { savedSettings } from './saved-settings.ts';
import { allFolders, findApplication, listApplications } from './applications.ts';
import { FILE, backupOnExit, ownRoot } from './store.ts';
import { findMatches } from './vacancy-match.ts';
import { syncSessions } from './session-docs.ts';
import { readFileCosts } from './cost.ts';
import { type Problem, errorStack, errorText, isProblem, mergeProblems, messageOf } from '../../shared/problems.ts';
import { refreshMainUrl } from './main-url.ts';
import { EXTENSION_ORIGIN, PORT, toWindowsPath } from './config.ts';
import { type Folders, rootPathOf, sessionsDirOf, takeForms } from './routes/common.ts';
import { analysisRoutes } from './routes/analysis.ts';
import { useUserConfig } from './user-config.ts';
import { cvRoutes } from './routes/cv.ts';
import { marksRoutes } from './routes/marks.ts';
import { mailRoutes } from './routes/mail.ts';
import { sendRoutes } from './routes/send.ts';
import { sourceRoutes } from './routes/source.ts';
import { vacancyRoutes } from './routes/vacancy.ts';
import { hirifyRoutes } from './routes/hirify.ts';
import { formsRoutes } from './routes/forms.ts';
import { extensionUpdateRoutes } from './extension-update.ts';
import { transferRoutes } from './transfer.ts';
import { savePage } from './pages.ts';
import { watchCrashes } from './crash.ts';
import { perfMiddleware, savePerf, startPerf, timed } from './perf.ts';
import { MS_HEADER, isTiming } from '../../shared/perf.ts';
import { phoneAllowed, phoneRoutes, viaTailnet } from './phone.ts';

// Node gives each address of a host with several (api.anthropic.com: IPv4 and IPv6) half a second to connect: on a slow
// network every call failed at once as "timed out" (seen 2026-12-29).
net.setDefaultAutoSelectFamilyAttemptTimeout(5_000);

const app = new Hono();

/** Their error texts can quote the model: of an error nobody caught only its kind is logged (Error EACCES mkdir). */
const QUOTING_ROUTES = ['/analyze', '/sessions/:id/edit', '/sessions/:id/telegram/messages', '/sessions/:id/telegram/with', '/sessions/:id/email/with', '/source/candidates', '/forms/answer', '/url-id', '/history', '/sessions/:id/vacancy', '/sessions/:id/notes', '/audit', '/mail/questions', '/mail/progress', '/mail/check', '/mail/answer', '/mail/search', '/mail/link', '/mail/unlink', '/mail/offers', '/mail/offers/decide', '/hirify/item', '/sessions/:id/hirify/cover', '/sessions/:id/cover'];
const kindOf = (e?: Error & { code?: unknown; syscall?: unknown }) => (e ? [e.name, e.code, e.syscall].filter((x) => typeof x === 'string').join(' ') : '');

// The time of every request (src/perf.ts), outermost: the others' work counts too.
app.use('*', perfMiddleware);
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
app.onError((e, c) => c.json({ error: messageOf(e) }, 500));

// Only our extension (and local tools without an Origin header, e.g. curl) may call the companion: the id our manifest's
// key gives (docs/config.md), and the ids in ORIGINS_FILE (another build, such as an older one under its folder's id);
// JOBPANIC_EXTENSION_IDS (comma-separated) instead of both. Any other extension and every web page is refused.
const ORIGINS_FILE = path.join(os.homedir(), '.config', 'jobpanic', 'allowed-origins.json');
function originAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  const env = (process.env.JOBPANIC_EXTENSION_IDS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  if (env.length) return env.some((id) => origin === `chrome-extension://${id}`);
  if (origin === EXTENSION_ORIGIN) return true;
  try {
    return (JSON.parse(fs.readFileSync(ORIGINS_FILE, 'utf8')) as string[]).includes(origin);
  } catch {
    return false;
  }
}
app.use('*', cors({ origin: (o) => (o.startsWith('chrome-extension://') && originAllowed(o) ? o : null), exposeHeaders: [MS_HEADER] }));
app.use('*', async (c, next) => {
  const h = (n: string) => c.req.header(n);
  // Through Tailscale (the phone, src/phone.ts): only the pinned user, from the app's own address.
  if (viaTailnet(h) ? !phoneAllowed(h) : !originAllowed(h('origin'))) return c.json({ error: 'forbidden origin' }, 403);
  await next();
});
// Messages, the report and the model's justifications in the extension's interface language (default Russian).
app.use('*', async (c, next) => {
  const h = c.req.header(LANG_HEADER);
  await inLang(isLang(h) ? h : 'ru', () => next());
});
// The user's configuration (docs/config.md) in effect for every request: read again when its file changed.
app.use('*', async (_c, next) => {
  useUserConfig();
  await next();
});


app.get('/health', (c) =>
  c.json({ ok: true, version: VERSION, sessionsDir: toWindowsPath(sessionsDirOf(savedSettings() ?? {})) }),
);

/** Into <root>/logs/problems.json for Claude to read: the extension's, and the companion's own at the start. */
function saveProblems(rootDir: string, problems: Problem[]): void {
  const file = path.join(rootDir, 'logs', 'problems.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let saved: Problem[] = [];
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8')).problems.filter(isProblem);
  } catch {} // the first one, or a broken file (also JSON of another shape): a log is not worth an error
  fs.writeFileSync(file, JSON.stringify({ companion: VERSION, problems: mergeProblems(saved, problems) }, null, 2));
}

app.post('/problems', async (c) => {
  const { problems, settings } = await c.req.json<{ problems: unknown[]; settings: Folders }>();
  if (!Array.isArray(problems) || !problems.every(isProblem)) return c.json({ error: 'bad problems' }, 400);
  saveProblems(rootPathOf(settings), problems); // not refused by the root's check: the log says why others are
  return c.json({ ok: true });
});

/** The extension's times, into the log of times (shared/perf.ts). */
app.post('/perf', async (c) => {
  const { timings, settings } = await c.req.json<{ timings: unknown[]; settings: Folders }>();
  if (!Array.isArray(timings) || !timings.every(isTiming)) return c.json({ error: 'bad timings' }, 400);
  await savePerf(rootPathOf(settings), timings);
  return c.json({ ok: true });
});

/** A page of LinkedIn as the extension got it, kept to tune its reading (src/pages.ts). */
app.post('/pages', async (c) => {
  const { name, html } = await c.req.json<{ name: unknown; html: unknown }>();
  if (typeof name !== 'string' || typeof html !== 'string') return c.json({ error: 'bad page' }, 400);
  savePage(name, html);
  return c.json({ ok: true });
});

// The routes, by group (routes/*.ts), after the middleware above.
analysisRoutes(app);
cvRoutes(app);
marksRoutes(app);
mailRoutes(app);
sendRoutes(app);
sourceRoutes(app);
vacancyRoutes(app);
hirifyRoutes(app);
formsRoutes(app);
phoneRoutes(app);
transferRoutes(app);
extensionUpdateRoutes(app);

/** A problem found at the start, one entry a day (not one a restart); never a vacancy's name. */
function startProblem(what: string, error: string): void {
  const now = new Date().toISOString();
  saveProblems(rootDir, [{ at: `${now.slice(0, 10)}T00:00:00.000Z`, lastAt: now, count: 1, expected: false, where: 'companion', build: VERSION.commit, what, error }]);
}

const settings = savedSettings() ?? {};
const rootDir = rootPathOf(settings);
const mine = (() => {
  try {
    return !!ownRoot(rootDir);
  } catch (e) {
    console.warn(`the start's work skipped: ${errorText(e)}`); // a root the database does not belong to: the requests say so
    return false;
  }
})();
backupOnExit();
startPerf(() => rootPathOf(savedSettings() ?? {}));

serve({ fetch: app.fetch, port: PORT, hostname: '127.0.0.1' }, (i) => {
  // Only with the port ours: a second companion started beside a running one ends without a word to its state or the log.
  // Beside the database, so that a test companion has its own.
  watchCrashes(path.join(path.dirname(FILE), 'running.json'), ({ at = new Date().toISOString(), ...ended }) =>
    saveProblems(rootDir, [{ at, lastAt: at, count: 1, expected: false, where: 'companion', build: VERSION.commit, ...ended }]));
  console.log(`JobPanic companion on http://localhost:${i.port}, sessions: ${sessionsDirOf(settings)}`);
  // Analyses whose folder was deleted by hand are forgotten (one listing of the sessions folder), with the port open.
  if (mine) {
    if (syncSessions(sessionsDirOf(settings)).other)
      startProblem('analyses not forgotten at the start', 'the sessions folder is not the database\'s: no analysis forgotten (npm run root, if it was moved)');
    else void timed('costs of the older analyses', () => readFileCosts(sessionsDirOf(settings))).catch((e) => console.warn(`costs of the older analyses not read: ${errorText(e)}`));
  }
  startPreparing(); // the Hirify queue prepared ahead
  followPdfs(); // the PDF of a copy edited after it was accepted
  // Folders renamed or deleted by hand (the user's decision, 2026-12-16): said, never made again. Their names (a vacancy's)
  // only in the service's journal, not in the problem log. And an install of before the database (docs/storage.md): said.
  try {
    const names = fs.readdirSync(rootDir);
    const here = new Set(names);
    const gone = mine ? allFolders().filter((f) => !here.has(f)) : [];
    if (gone.length) {
      console.warn(`vacancy folders not found in ${rootDir}: ${gone.join('; ')}`);
      startProblem('vacancy folders not found at the start', `${gone.length} folder(s) renamed or deleted by hand: their names are in the companion's journal`);
    }
    if (mine && !allFolders().length && names.some((n) => fs.existsSync(path.join(rootDir, n, 'application.json'))))
      startProblem('files of before the database at the start', 'the vacancy folders still have application.json: run the companion of commit 2623fb5 once to read them in (docs/storage.md)');
  } catch (e) {
    console.warn(`vacancy folders not checked: ${errorText(e)}`);
  }
  // The first search reads every saved session from the slow Windows disk (1.5 s and growing): do it now,
  // not in the first analysis. Best effort; other folders from the settings are read on first use.
  try {
    findMatches(sessionsDirOf(settings), { url: '', description: '' });
    if (mine) findApplication(rootDir, { sessionIds: [], url: '', description: '' });
  } catch (e) {
    console.warn('saved sessions not read at start:', e);
  }
  if (!mine) return;
  takeForms(settings); // never throws; those that could not be moved before
  try {
    // Folders made before the main link was kept, or whose link is unknown (no address at all).
    for (const { folder, app } of listApplications(rootDir)) if (!app.mainUrl) refreshMainUrl(folder, sessionsDirOf(settings));
  } catch (e) {
    console.warn('main links not chosen at start:', e);
  }
});
