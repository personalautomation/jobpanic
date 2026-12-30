// The user's own access to Gmail with the provider `api` (docs/mail.md): a Google client of the user's (type Desktop), its login in
// the browser (loopback redirect to the companion, PKCE), the refresh token in ~/.config/jobpanic/gmail.json (600). The
// extension never gets any of it, only whether it is there and the mailbox's address.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type GmailStatus, gmailPlace } from '../../shared/gmail.ts';
import { type Lang, getLang, tr } from '../../shared/i18n.ts';
import { messageOf } from '../../shared/problems.ts';
import { PORT } from './config.ts';
import { changeState, readState } from './mail-state.ts';

const FILE = path.join(os.homedir(), '.config', 'jobpanic', 'gmail.json');
/** Reading, labels, the trash, drafts and sending; no deleting for good. */
const SCOPE = 'https://www.googleapis.com/auth/gmail.modify';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REDIRECT = `http://localhost:${PORT}/gmail/callback`;
const LOGIN_MS = 15 * 60_000;

interface Kept { clientId: string; clientSecret: string; refreshToken?: string; email?: string }

function kept(): Kept | null {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8')) as Kept;
  } catch {
    return null;
  }
}

function keep(k: Kept): void {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(k, null, 2), { mode: 0o600 });
  fs.chmodSync(FILE, 0o600);
  access = null;
}

export function gmailStatus(): GmailStatus {
  const k = kept();
  return !k ? { state: 'no-setup' } : k.refreshToken ? { state: 'ready', email: k.email ?? '' } : { state: 'signed-out' };
}

/** The mailbox, for the links to its letters. */
export const mailboxAddress = (): string => kept()?.email ?? '';

const notConnected = () =>
  new Error(tr(`Gmail не подключён. С ключом API нужен свой вход в Google: ${gmailPlace()}.`, `Gmail is not connected. With an API key it needs its own Google login: ${gmailPlace()}.`));

// ---- The login

/** One mailbox however it is written: Gmail does not count the dots. */
const sameBox = (address: string) => address.toLowerCase().replace(/\.(?=.*@)/g, '');

let login: { client: Kept; state: string; verifier: string; lang: Lang; at: number } | null = null;

/** The address of Google's page to open, for the client given, else the one kept. A given one replaces a working access only once its login succeeds. */
export function startLogin(given: { clientId?: unknown; clientSecret?: unknown }): { url: string } {
  const clientId = typeof given.clientId === 'string' ? given.clientId.trim() : '';
  const clientSecret = typeof given.clientSecret === 'string' ? given.clientSecret.trim() : '';
  if (clientId) {
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)) throw new Error(tr('Это не Client ID: он кончается на .apps.googleusercontent.com.', 'This is not a Client ID: it ends in .apps.googleusercontent.com.'));
    if (!clientSecret) throw new Error(tr('Нужен и Client secret.', 'The Client secret is needed too.'));
    if (!kept()?.refreshToken) keep({ clientId, clientSecret });
  }
  const k = clientId ? { clientId, clientSecret } : kept();
  if (!k) throw notConnected();
  const verifier = crypto.randomBytes(48).toString('base64url');
  login = { client: k, state: crypto.randomBytes(24).toString('base64url'), verifier, lang: getLang(), at: Date.now() };
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: k.clientId, redirect_uri: REDIRECT, response_type: 'code', scope: SCOPE, state: login.state,
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    access_type: 'offline', prompt: 'consent',
  }).toString();
  return { url: url.href };
}

/** The language the login was started in: Google's redirect brings no header of ours. */
export const loginLang = (): Lang => login?.lang ?? 'ru';

async function token(params: Record<string, string>): Promise<{ status: number; body: any }> {
  const r = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams(params), signal: AbortSignal.timeout(30_000) }).catch((e) => {
    throw new Error(tr(`Google не отвечает: ${messageOf(e)}`, `Google does not answer: ${messageOf(e)}`));
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

/** Google came back with a code: exchanged and kept with the mailbox's address. Only for the login started here, once. */
export async function finishLogin(query: { state?: string; code?: string; error?: string }): Promise<string> {
  const mine = login;
  if (!mine || !query.state || query.state !== mine.state || Date.now() - mine.at > LOGIN_MS)
    throw new Error(tr('Этот вход не начат из настроек JobPanic или устарел: нажмите «Подключить Gmail» ещё раз.', 'This login was not started from JobPanic’s settings, or is too old: press “Connect Gmail” again.'));
  login = null;
  const k = mine.client;
  if (!query.code) throw new Error(tr('Google не дал доступ', 'Google gave no access') + (query.error ? ` (${query.error.slice(0, 60)})` : '') + '.');
  const { status, body } = await token({ client_id: k.clientId, client_secret: k.clientSecret, code: query.code, code_verifier: mine.verifier, grant_type: 'authorization_code', redirect_uri: REDIRECT });
  if (!body.refresh_token || !body.access_token) throw new Error(tr('Google не выдал доступ', 'Google issued no access') + `: ${status} ${String(body.error ?? '')}`);
  if (!String(body.scope ?? '').split(' ').includes(SCOPE)) throw new Error(tr('Не отмечен доступ к Gmail на странице Google: подключите ещё раз и отметьте его.', 'Access to Gmail was not ticked on Google’s page: connect again and tick it.'));
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', { headers: { authorization: `Bearer ${body.access_token}` }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(tr(`Gmail API не отвечает (${r.status}): включите Gmail API в проекте Google Cloud и подключите ещё раз.`, `Gmail API does not answer (${r.status}): enable the Gmail API in the Google Cloud project and connect again.`));
  const email = String(((await r.json()) as { emailAddress?: string }).emailAddress ?? '');
  // Another account: the mail state (its label's id, the letters seen, the last check) is of the mailbox the checks read until now.
  const known = readState().mailbox;
  if (known && sameBox(known) !== sameBox(email)) throw new Error(tr(`Вы вошли как ${email}, а письма вакансий — из ящика ${known}: подключите ещё раз и выберите его.`, `You signed in as ${email}, but the vacancies’ letters are of the mailbox ${known}: connect again and pick it.`));
  keep({ clientId: k.clientId, clientSecret: k.clientSecret, refreshToken: body.refresh_token, email });
  // No check has named the mailbox yet (it does from the letters linked before it): this one is read from the start.
  if (!known) changeState((s) => { delete s.until; delete s.workLabel; });
  return email;
}

/** Forgets the access, here and at Google (best effort); the client stays for the next login. */
export async function logoutGmail(): Promise<GmailStatus> {
  const k = kept();
  if (k?.refreshToken) {
    await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: k.refreshToken }), signal: AbortSignal.timeout(15_000) }).catch(() => console.warn('gmail: the access was not revoked at Google'));
    keep({ clientId: k.clientId, clientSecret: k.clientSecret });
  }
  return gmailStatus();
}

// ---- The access token, an hour's

let access: { token: string; until: number } | null = null;

/** `anew`: Gmail refused the one there is. */
export async function accessToken(anew = false): Promise<string> {
  if (access && !anew && Date.now() < access.until) return access.token;
  const k = kept();
  if (!k?.refreshToken) throw notConnected();
  const { status, body } = await token({ client_id: k.clientId, client_secret: k.clientSecret, refresh_token: k.refreshToken, grant_type: 'refresh_token' });
  if (body.error === 'invalid_grant') {
    keep({ clientId: k.clientId, clientSecret: k.clientSecret });
    throw new Error(tr(`Доступ к Gmail истёк или отозван: подключите снова (${gmailPlace()}). Если это повторяется каждые 7 дней, опубликуйте приложение в Google Cloud (Audience → Publish app).`, `Access to Gmail expired or was revoked: connect again (${gmailPlace()}). If it happens every 7 days, publish the app in Google Cloud (Audience → Publish app).`));
  }
  if (!body.access_token) throw new Error(tr('Google не обновил доступ к Gmail', 'Google did not renew the access to Gmail') + `: ${status} ${String(body.error ?? '')}`);
  access = { token: body.access_token, until: Date.now() + (Number(body.expires_in ?? 3600) - 120) * 1000 };
  return access.token;
}
