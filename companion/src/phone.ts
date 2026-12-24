// The phone (docs/mobile.md): the extension's pages built as a website (extension/web), served here at /app/ and
// reached through `tailscale serve` (https://<node>.ts.net:7878 -> 127.0.0.1:7878). Tailscale names the user who calls
// in Tailscale-User-Login; the first login is pinned in PHONE_FILE (as the extension's id), any other is refused.
import fs from 'node:fs';
import dns from 'node:dns/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import { tr } from '../../shared/i18n.ts';
import { serveStatic } from '@hono/node-server/serve-static';
import { EXTENSION_ORIGIN, REPO_ROOT } from './config.ts';
import { metaOf } from './session-docs.ts';
import { sessionDir } from './sessions.ts';
import { type Folders, sessionIdOf, sessionsDirOf } from './routes/common.ts';
import { runPowerShell } from './word.ts';
import type { Confidence } from '../../shared/form-prep.ts';
import { savedSettings } from './saved-settings.ts';
import { readDoc, writeDoc } from './store.ts';
import { type PreparedForm, wrongLanguage } from '../../shared/form-prep.ts';

const PREPS = 'form-preps';
const PHONE_FILE = path.join(os.homedir(), '.config', 'jobpanic', 'phone.json');
/** The web build (cd extension && npm run build:web). */
const WEB_DIR = path.join(REPO_ROOT, 'extension', '.output', 'web');

const APK = path.join(REPO_ROOT, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
const DUMP = path.join(os.tmpdir(), 'jobpanic-android-dump.json');

type Header = (name: string) => string | undefined;

/** The laptop and its networks (home, tailnet): never asked by /proxy. An IPv4 in ::ffff: is checked as IPv4 by Node. */
const LOCAL = new net.BlockList();
for (const [a, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const)
  LOCAL.addSubnet(a, bits, 'ipv4');
for (const [a, bits] of [['::', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['2001::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8]] as const)
  LOCAL.addSubnet(a, bits, 'ipv6');

/**
 * An address /proxy may fetch: https, and every address its name has outside the laptop and its networks (a site's
 * redirect could lead there, to the companion itself). By the address, not the name: no spelling of it gets past.
 * A name that resolves anew to another address between this and the fetch is not looked for. A name not found throws:
 * no connection to the site.
 */
async function outside(url: URL): Promise<boolean> {
  if (url.protocol !== 'https:') return false;
  const all = await dns.lookup(url.hostname.replace(/^\[|\]$/g, ''), { all: true });
  return all.length > 0 && all.every(({ address, family }) => !LOCAL.check(address, family === 6 ? 'ipv6' : 'ipv4'));
}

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
/** A route the laptop's extension has no use for. */
const phoneOnly: MiddlewareHandler = async (c, next) => (fromPhone(c) ? next() : c.json({ error: tr('только для телефона', 'only for the phone') }, 403));

/** A form the phone asked the laptop to fill in, as its panel there tells: opened, what it filled, the resume attached. */
export interface LaptopFill {
  at?: string;
  opened?: boolean;
  filled?: Record<Confidence, number>;
  resume?: boolean;
}
/** By the id the phone asked with; until the companion restarts: only the last minutes matter. */
const fills = new Map<string, LaptopFill>();

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

export function phoneRoutes(app: Hono): void {
  app.get('/', (c) => (fromPhone(c) ? c.redirect('/app/dashboard.html') : c.notFound()));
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
  app.post('/proxy', phoneOnly, async (c) => {
    // `frameOnly`: only whether the page may be framed (its body is not read).
    const b = await c.req.json<{ url: string; method?: string; headers?: Record<string, string>; body?: string; frameOnly?: boolean }>();
    let url = URL.parse(b.url);
    const refused = () => c.json({ failed: tr('адрес не https или в своей сети', 'an address not https or in the local network') });
    if (!url) return refused();
    let method = b.method ?? 'GET';
    let body = b.body;
    const headers: Record<string, string> = { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9', ...b.headers };
    const signal = AbortSignal.timeout(20_000);
    try {
      if (!(await outside(url))) return refused();
      // Redirects one by one: each address is checked before it is asked (fetch's own would ask first).
      for (let hops = 0; ; hops++) {
        const r = await fetch(url, { method, headers, body, redirect: 'manual', signal });
        const to = r.headers.get('location');
        if (r.status >= 300 && r.status < 400 && to) {
          void r.body?.cancel();
          if (hops >= 10) return c.json({ failed: tr('слишком много переадресаций', 'too many redirects') });
          const from = url.origin;
          url = URL.parse(to, url);
          if (!url || !(await outside(url))) return refused();
          // As a browser: the key (Hirify's) never goes to another site; a POST turned GET loses its body.
          if (url.origin !== from) for (const h of Object.keys(headers)) if (/^(authorization|cookie|proxy-authorization)$/i.test(h)) delete headers[h];
          if (r.status <= 303 && method !== 'GET' && method !== 'HEAD') {
            ((method = 'GET'), (body = undefined));
            for (const h of Object.keys(headers)) if (/^content-type$/i.test(h)) delete headers[h];
          }
          continue;
        }
        if (b.frameOnly) return void r.body?.cancel(), c.json({ status: r.status, url: url.href, contentType: '', frame: framable(r.status, r.headers), body: '' });
        return c.json({ status: r.status, url: url.href, contentType: r.headers.get('content-type') ?? '', body: decoded(await r.arrayBuffer(), r.headers.get('content-type')) });
      }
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
    if (!Array.isArray(preps)) return c.json({ error: tr('нет списка форм', 'no list of forms') }, 400);
    const since = Date.now() - 30 * 86_400_000;
    const all = { ...readDoc<Record<string, PreparedForm>>(PREPS), ...Object.fromEntries(preps.filter((p) => p?.id && p.status === 'ready').map((p) => [p.id, p])) };
    writeDoc(PREPS, Object.fromEntries(Object.entries(all).filter(([, p]) => Date.parse(p.at) > since)));
    return c.json({ ok: true });
  });
  app.post('/form-preps/list', (c) => c.json({ preps: Object.values(readDoc<Record<string, PreparedForm>>(PREPS) ?? {}).filter((p) => !wrongLanguage(p)) }));

  /**
   * «💻 Заполнить на компьютере» (docs/mobile.md, the user's decision, 2026-12-20): the laptop's Chrome opens the form of
   * the analysis `id` (its prepared form's own id) at `url`, its panel in a tab beside it fills it in and says here how
   * far (`/fill-on-laptop/state`); the phone asks `/fill-on-laptop/status`. Nothing is sent: the user sends it on the laptop.
   * Chrome is given the extension's page as a command-line address; it opens it in the browser running, or starts one.
   */
  app.post('/sessions/:id/fill-on-laptop', phoneOnly, async (c) => {
    const b = await c.req.json<Folders & { url?: string }>();
    const id = c.req.param('id');
    const url = URL.parse(b.url ?? '');
    if (!url || !/^https?:$/.test(url.protocol)) return c.json({ error: tr('нет адреса формы', 'no address of the form') }, 400);
    const sessionsDir = sessionsDirOf(b);
    const page = metaOf(sessionDir(sessionsDir, sessionIdOf(sessionsDir, id)!)).url || url.href;
    const q = new URLSearchParams({ fill: url.href, id, page });
    // In single quotes for PowerShell: a quote in the address doubled.
    const target = `${EXTENSION_ORIGIN}/sidepanel.html?${q}`.replace(/'/g, "''");
    fills.set(id, { at: new Date().toISOString() });
    await runPowerShell(['-Command', `Start-Process chrome -ArgumentList '${target}'`], 'Chrome', 30_000);
    return c.json({ ok: true });
  });
  app.post('/fill-on-laptop/state', async (c) => {
    const { id, ...state } = await c.req.json<{ id: string } & LaptopFill>();
    const was = fills.get(id);
    if (was) fills.set(id, { ...was, ...state });
    return c.json({ ok: true });
  });
  app.post('/fill-on-laptop/status', phoneOnly, async (c) => c.json(fills.get((await c.req.json<{ id: string }>()).id) ?? {}));

  /** The phone's own app (android/, docs/android.md), as android/build.sh made it: downloaded and installed by hand. */
  app.get('/app/jobpanic.apk', phoneOnly, (c) => {
    if (!fs.existsSync(APK)) return c.json({ error: tr('приложение не собрано: android/build.sh', 'the app is not built: android/build.sh') }, 404);
    return c.body(fs.readFileSync(APK), 200, { 'content-type': 'application/vnd.android.package-archive', 'content-disposition': 'attachment; filename="jobpanic.apk"' });
  });
  /**
   * A long press on the app's ✍: the nodes Chrome showed it on a form, to see why a field was missed. Only the last one,
   * in the temp folder: it holds the page's texts (what the user typed in too), never sent anywhere else.
   */
  app.post('/android/dump', phoneOnly, async (c) => {
    fs.writeFileSync(DUMP, JSON.stringify({ at: new Date().toISOString(), ...(await c.req.json()) }, null, 1));
    console.log(`The phone's form page saved in ${DUMP}`);
    return c.json({ ok: true });
  });

  /** The extension's settings the companion keeps (keys included), for the phone's first start. */
  app.get('/settings/saved', phoneOnly, (c) => c.json(savedSettings() ?? {}));
}

/**
 * Whether a page lets another site show it in a frame (the phone's tab «Отклик», docs/mobile.md). An answer that is no
 * page (a bot's refusal) says nothing: undefined. Several policies come joined by ", ", each must allow it.
 * Kept simple on purpose (the user's decision, 2026-12-18): its rarer cases are not chased, the host link above the frame
 * opens the site anyway.
 */
function framable(status: number, h: Headers): boolean | undefined {
  if (status >= 300) return undefined;
  // frame-ancestors, when there is one, wins over X-Frame-Options (as in a browser).
  // Our app is another https site: `*` or `https:` lets it in. An X-Frame-Options a browser does not know is ignored.
  const lists = [...(h.get('content-security-policy') ?? '').matchAll(/frame-ancestors([^;,]*)/gi)].map((m) => m[1]!.trim().split(/\s+/));
  return lists.length ? lists.every((l) => l.includes('*') || l.includes('https:')) : !(h.get('x-frame-options') ?? '').split(',').some((v) => /^\s*(deny|sameorigin)\s*$/i.test(v));
}
/** A page's text in its own charset (the header's, else its <meta>'s), as a browser's tab reads it. */
function decoded(bytes: ArrayBuffer, type: string | null): string {
  const b = new Uint8Array(bytes, 0, Math.min(3, bytes.byteLength));
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return new TextDecoder().decode(bytes); // a BOM wins, as in a browser
  const meta = !type || /html/i.test(type) ? /<meta[^>]+charset=["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(bytes.slice(0, 2048)))?.[1] : undefined;
  const charset = /charset=["']?([\w-]+)/i.exec(type ?? '')?.[1] ?? meta ?? 'utf-8';
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes); // a charset not known
  }
}
