// The phone (docs/mobile.md): the extension's pages built as a website (extension/web), served here at /app/ and
// reached through `tailscale serve` (https://<node>.ts.net:7878 -> 127.0.0.1:7878). Tailscale names the user who calls
// in Tailscale-User-Login; the first login is pinned in PHONE_FILE (as the extension's id), any other is refused.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Context, Hono } from 'hono';
import { tr } from '../../shared/i18n.ts';
import { serveStatic } from '@hono/node-server/serve-static';
import { REPO_ROOT } from './config.ts';
import { savedSettings } from './saved-settings.ts';
import { readDoc, writeDoc } from './store.ts';
import type { PreparedForm } from '../../shared/form-prep.ts';

const PREPS = 'form-preps';
const PHONE_FILE = path.join(os.homedir(), '.config', 'jobpanic', 'phone.json');
/** The web build (cd extension && npm run build:web). */
export const WEB_DIR = path.join(REPO_ROOT, 'extension', '.output', 'web');

type Header = (name: string) => string | undefined;

/** Came through `tailscale serve`: it adds these to every request. A request made here directly has none. */
export const viaTailnet = (h: Header) => !!(h('tailscale-user-login') || h('x-forwarded-for') || h('x-forwarded-host'));

function pinnedLogin(): string | undefined {
  try {
    return (JSON.parse(fs.readFileSync(PHONE_FILE, 'utf8')) as { login?: string }).login;
  } catch {
    return undefined;
  }
}

/** The pinned user, from the app's own address (or with no Origin: a page opened, a file of the app). */
export function phoneAllowed(h: Header): boolean {
  const login = h('tailscale-user-login');
  if (!login) return false; // a tagged device or a funnel from the internet: nobody named
  const origin = h('origin');
  if (origin && origin !== `https://${h('x-forwarded-host')}`) return false;
  const pinned = pinnedLogin();
  if (pinned) return pinned === login;
  fs.mkdirSync(path.dirname(PHONE_FILE), { recursive: true });
  fs.writeFileSync(PHONE_FILE, JSON.stringify({ login }, null, 2) + '\n');
  console.log(`Pinned the phone's Tailscale login in ${PHONE_FILE}`);
  return true;
}

/** The request came from the phone: nothing is opened on the laptop's screen for it (Word, Explorer). */
export const fromPhone = (c: Context) => viaTailnet((n) => c.req.header(n));
const onlyPhone = fromPhone;

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

export function phoneRoutes(app: Hono): void {
  app.get('/', (c) => (onlyPhone(c) ? c.redirect('/app/dashboard.html') : c.notFound()));
  // The pages are read anew each time (an update shows at once); their scripts are named by their content.
  app.use('/app/*', async (c, next) => {
    await next();
    if (/\.(html|webmanifest|json)$|sw\.js$/.test(c.req.path)) c.header('cache-control', 'no-cache');
  });
  app.use('/app/*', serveStatic({ root: path.relative(process.cwd(), WEB_DIR), rewriteRequestPath: (p) => p.replace(/^\/app/, '') }));

  /**
   * What a page cannot fetch from another site in a browser (no CORS there): the Hirify API, the ATS boards, a vacancy's
   * page to analyse. Only for the phone: the extension fetches them itself. https only; the answer as text.
   */
  app.post('/proxy', async (c) => {
    if (!onlyPhone(c)) return c.json({ error: 'only for the phone' }, 403);
    const b = await c.req.json<{ url: string; method?: string; headers?: Record<string, string>; body?: string }>();
    let url: URL;
    try {
      url = new URL(b.url);
    } catch {
      return c.json({ error: 'bad url' }, 400);
    }
    if (url.protocol !== 'https:') return c.json({ error: 'https only' }, 400);
    try {
      const r = await fetch(url, {
        method: b.method ?? 'GET',
        headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9', ...b.headers },
        body: b.body,
        redirect: 'follow',
        signal: AbortSignal.timeout(20_000),
      });
      // A redirect to a plain http address (the laptop's own network too) is not followed through.
      if (!r.url.startsWith('https:')) return c.json({ failed: tr('страница уводит на адрес не https', 'the page leads to an address that is not https') });
      return c.json({ status: r.status, url: r.url, contentType: r.headers.get('content-type') ?? '', body: await r.text() });
    } catch (e) {
      return c.json({ failed: (e as Error).name === 'TimeoutError' ? tr('сайт не ответил за 20 с', 'the site did not answer in 20 s') : tr('нет связи с сайтом', 'no connection to the site') });
    }
  });

  /**
   * The forms prepared ahead (docs/forms.md) by the laptop's browser, ready ones, sent with each of its syncs; the phone
   * reads them to show their answers to copy. A month at most: the vacancy is long gone then.
   */
  app.post('/form-preps', async (c) => {
    const { preps } = await c.req.json<{ preps: PreparedForm[] }>();
    if (!Array.isArray(preps)) return c.json({ error: 'bad preps' }, 400);
    const since = Date.now() - 30 * 86_400_000;
    const all = { ...readDoc<Record<string, PreparedForm>>(PREPS), ...Object.fromEntries(preps.filter((p) => p?.id && p.status === 'ready').map((p) => [p.id, p])) };
    writeDoc(PREPS, Object.fromEntries(Object.entries(all).filter(([, p]) => Date.parse(p.at) > since)));
    return c.json({ ok: true });
  });
  app.post('/form-preps/list', (c) => c.json({ preps: Object.values(readDoc<Record<string, PreparedForm>>(PREPS) ?? {}) }));

  /** The extension's settings the companion keeps (keys included), for the phone's first start. */
  app.get('/settings/saved', (c) => (onlyPhone(c) ? c.json(savedSettings() ?? {}) : c.json({ error: 'only for the phone' }, 403)));
}
