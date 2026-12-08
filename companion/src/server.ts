import { AsyncLocalStorage } from 'node:async_hooks';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { routePath } from 'hono/route';
import { LANG_HEADER, type Lang, isLang, setLangSource } from '../../shared/i18n.ts';
import { findApplication, listApplications } from './applications.ts';
import { findMatches } from './vacancy-match.ts';
import { type Problem, errorStack, errorText, isProblem, mergeProblems } from '../../shared/problems.ts';
import { refreshMainUrl } from './main-url.ts';
import { DEFAULT_ROOT_DIR, DEFAULT_SESSIONS_DIR, PORT, REPO_ROOT, toWindowsPath } from './config.ts';
import { type Folders, rootDirOf, takeForms } from './routes/common.ts';
import { analysisRoutes } from './routes/analysis.ts';
import { cvRoutes } from './routes/cv.ts';
import { marksRoutes } from './routes/marks.ts';
import { mailRoutes } from './routes/mail.ts';
import { sendRoutes } from './routes/send.ts';
import { sourceRoutes } from './routes/source.ts';
import { vacancyRoutes } from './routes/vacancy.ts';
import { hirifyRoutes } from './routes/hirify.ts';
import { formsRoutes } from './routes/forms.ts';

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
