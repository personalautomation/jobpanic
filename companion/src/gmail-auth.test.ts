import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const home = vi.hoisted(() => ({ dir: '' }));
vi.mock('node:os', async (original) => {
  const real = await original<typeof import('node:os')>();
  home.dir ||= `${real.tmpdir()}/jp-gmail-auth-${process.pid}`;
  return { ...real, default: { ...real, homedir: () => home.dir } };
});
const box = vi.hoisted(() => ({ mailbox: '' } as { mailbox: string; until?: string; workLabel?: string }));
vi.mock('./mail-state.ts', () => ({ readState: () => box, changeState: (f: (s: typeof box) => void) => f(box) }));

const { accessToken, finishLogin, gmailStatus, startLogin } = await import('./gmail-auth.ts');
const file = path.join(home.dir, '.config', 'jobpanic', 'gmail.json');
const client = { clientId: '1-a.apps.googleusercontent.com', clientSecret: 's' };
const SCOPE = 'https://www.googleapis.com/auth/gmail.modify';
let email = 'me.x@gmail.com';

beforeEach(() => {
  expect(os.homedir()).toBe(home.dir); // never the user's own
  fs.rmSync(home.dir, { recursive: true, force: true });
  box.mailbox = '';
  vi.stubGlobal('fetch', async (url: string) => Response.json(url.includes('/profile') ? { emailAddress: email } : { access_token: 'a', refresh_token: 'r', scope: SCOPE, expires_in: 3600 }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  fs.rmSync(home.dir, { recursive: true, force: true });
});

const login = (given: object = client) => finishLogin({ state: new URL(startLogin(given).url).searchParams.get('state')!, code: 'c' });

it('connects the mailbox of the letters, whatever its dots, and refuses another', async () => {
  box.mailbox = 'mex@gmail.com';
  expect(await login()).toBe('me.x@gmail.com');
  expect(gmailStatus()).toEqual({ state: 'ready', email });
  expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  expect(await accessToken()).toBe('a');
  box.mailbox = 'other@gmail.com';
  await expect(login()).rejects.toThrow('other@gmail.com');
});

it('reads the mailbox from the start when nothing says which one was checked before', async () => {
  Object.assign(box, { until: 'x', workLabel: 'L' });
  await login();
  expect(box).toEqual({ mailbox: '' });
  Object.assign(box, { mailbox: email, until: 'x', workLabel: 'L' });
  await login();
  expect(box).toEqual({ mailbox: email, until: 'x', workLabel: 'L' });
});

it('keeps a working access until another client has connected', async () => {
  await login();
  startLogin({ clientId: '2-b.apps.googleusercontent.com', clientSecret: 'z' });
  expect(gmailStatus().state).toBe('ready');
  await expect(finishLogin({ state: 'wrong', code: 'c' })).rejects.toThrow();
  expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject(client);
});
