// Telegram, through tg-bridge (companion/tg-bridge: our own pipe to Telegram's TDLib, which lets through only login,
// reading and the application message). This module is the only one that runs it. The account is the user's own:
// what is sent comes from the user, never from a bot. The one message sent is the application (telegram-send.ts).
//
// The bridge runs only while needed: for a login (kept between its steps) or one job, then closed after IDLE_MS.
// Its TDLib database (the session) is in ~/.local/share/jobpanic/tdlib (700), the app's api_id and api_hash in
// ~/.config/jobpanic/telegram.json (600): never in the browser.
import { type ChildProcess, spawn } from 'node:child_process';
import { timed } from './perf.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { tr } from '../../shared/i18n.ts';
import { type HirifyQueue, type HirifySkipped, hirifyApplicationIds, type TelegramChatKind, type TelegramChatLink, type TelegramLogin, type TelegramMessage, type TelegramStatus, type TelegramThread } from '../../shared/telegram.ts';
import { type TelegramSender, TelegramUnconfirmed } from './telegram-send.ts';
import { messageOf } from '../../shared/problems.ts';

const BRIDGE = process.env.TG_BRIDGE || path.join(os.homedir(), '.local', 'lib', 'jobpanic', 'tg-bridge');
const CONFIG = path.join(os.homedir(), '.config', 'jobpanic', 'telegram.json');
const DATABASE = path.join(os.homedir(), '.local', 'share', 'jobpanic', 'tdlib');
const IDLE_MS = 5 * 60_000;
const ANSWER_MS = 30_000;

interface Config { apiId: number; apiHash: string }

type Td = { '@type': string; [k: string]: unknown };

function readConfig(): Config | null {
  try {
    const c = JSON.parse(fs.readFileSync(CONFIG, 'utf8')) as Config;
    return Number.isInteger(c.apiId) && typeof c.apiHash === 'string' ? c : null;
  } catch {
    return null;
  }
}

function writeConfig(c: Config): void {
  fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
  fs.writeFileSync(CONFIG, JSON.stringify(c), { mode: 0o600 });
  fs.chmodSync(CONFIG, 0o600);
}

/** One running bridge: requests by id, the authorization state from its updates. */
class Bridge {
  private proc: ChildProcess;
  private waiting = new Map<string, { ok: (v: Td) => void; fail: (e: Error) => void }>();
  private next = 0;
  /** Each update goes to every listener; the bridge's end fails them all. */
  private listeners = new Map<(u: Td) => void, (e: Error) => void>();
  auth: Td | null = null;
  closed = false;
  /** close() was called: the bridge is on its way out. */
  private ending = false;
  /** Resolves once the process is gone (and TDLib has let go of its database). */
  readonly exited: Promise<void>;
  private idle?: NodeJS.Timeout;

  constructor(config: Config) {
    fs.mkdirSync(DATABASE, { recursive: true, mode: 0o700 });
    let exit!: () => void;
    this.exited = new Promise((ok) => (exit = ok));
    this.proc = spawn(BRIDGE, [], { stdio: ['pipe', 'pipe', 'inherit'] });
    this.proc.on('error', (e) => (this.end(e), exit()));
    this.proc.on('exit', () => (this.end(new Error(tr('Мост Telegram закрылся.', 'The Telegram bridge closed.'))), exit()));
    // A write to a bridge that is exiting (EPIPE): its end, never an unhandled error of the companion.
    this.proc.stdin!.on('error', (e) => this.end(e));
    readline.createInterface({ input: this.proc.stdout! }).on('line', (line) => {
      let m: Td;
      try {
        m = JSON.parse(line) as Td;
      } catch {
        return;
      }
      const id = typeof m['@extra'] === 'string' ? m['@extra'] : '';
      const w = id && this.waiting.get(id);
      if (w) {
        this.waiting.delete(id);
        if (m['@type'] === 'error') w.fail(new TelegramError(String(m.message ?? ''), Number(m.code)));
        else w.ok(m);
        return;
      }
      if (m['@type'] === 'updateAuthorizationState') {
        this.auth = m.authorization_state as Td;
        if (this.auth['@type'] === 'authorizationStateWaitTdlibParameters') void this.parameters(config);
      }
      for (const l of this.listeners.keys()) l(m);
    });
    this.touch();
  }

  private parameters(c: Config) {
    return this.call({
      '@type': 'setTdlibParameters',
      use_test_dc: false,
      database_directory: DATABASE,
      files_directory: path.join(DATABASE, 'files'),
      database_encryption_key: '',
      use_file_database: false,
      use_chat_info_database: true,
      use_message_database: false,
      use_secret_chats: false,
      api_id: c.apiId,
      api_hash: c.apiHash,
      system_language_code: 'en',
      // Seen only by the user, in Telegram's Settings -> Devices.
      device_model: 'JobPanic',
      system_version: 'Linux',
      application_version: '1.0',
    }).catch(() => {}); // the state that follows says what went wrong
  }

  /** Closed, closing or logged out: a new bridge must wait for its exit (one TDLib per database). */
  get dying(): boolean {
    const s = this.auth?.['@type'];
    return this.closed || this.ending || s === 'authorizationStateLoggingOut' || s === 'authorizationStateClosing' || s === 'authorizationStateClosed';
  }

  /** Keeps the bridge for IDLE_MS after its last use. */
  touch() {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.close(), IDLE_MS);
  }

  call(req: Td, ms = ANSWER_MS): Promise<Td> {
    if (this.closed) return Promise.reject(new Error(tr('Мост Telegram закрыт.', 'The Telegram bridge is closed.')));
    this.touch();
    const id = `r${++this.next}`;
    const { '@type': type, ...rest } = req;
    return timed(`Telegram ${type}`, () => new Promise<Td>((ok, fail) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        fail(new Error(tr(`Telegram не ответил на ${type}.`, `Telegram did not answer ${type}.`)));
      }, ms);
      this.waiting.set(id, { ok: (v) => (clearTimeout(timer), ok(v)), fail: (e) => (clearTimeout(timer), fail(e)) });
      // The bridge reads the method from the start of the line, then the id: this order, always.
      this.proc.stdin!.write(`${JSON.stringify({ '@type': type, '@extra': id, ...rest })}\n`);
    }));
  }

  /** Waits for an update that `fits` (or the time, or the bridge's end). */
  waitFor(fits: (u: Td) => boolean, ms = ANSWER_MS): Promise<Td> {
    if (this.closed) return Promise.reject(new Error(tr('Мост Telegram закрыт.', 'The Telegram bridge is closed.')));
    return new Promise((ok, fail) => {
      const l = (u: Td) => {
        if (!fits(u)) return;
        this.listeners.delete(l);
        clearTimeout(timer);
        ok(u);
      };
      const timer = setTimeout(() => (this.listeners.delete(l), fail(new Error(tr('Telegram не ответил.', 'Telegram did not answer.')))), ms);
      this.listeners.set(l, (e) => (clearTimeout(timer), fail(e)));
    });
  }

  /** The authorization state once TDLib has its parameters. */
  async settled(): Promise<Td> {
    const done = (s: Td | null) => !!s && s['@type'] !== 'authorizationStateWaitTdlibParameters';
    if (done(this.auth)) return this.auth!;
    return (await this.waitFor((u) => u['@type'] === 'updateAuthorizationState' && done(u.authorization_state as Td))).authorization_state as Td;
  }

  close() {
    clearTimeout(this.idle);
    this.ending = true;
    if (!this.closed) this.proc.stdin!.end(); // the bridge closes TDLib and exits
  }

  private end(e: Error) {
    this.closed = true;
    clearTimeout(this.idle);
    for (const w of this.waiting.values()) w.fail(e);
    this.waiting.clear();
    for (const fail of this.listeners.values()) fail(e);
    this.listeners.clear();
    if (bridge === this) bridge = null;
  }
}

export class TelegramError extends Error {
  readonly code: number;
  constructor(message: string, code: number) {
    super(message);
    this.code = code;
  }
}

let bridge: Bridge | null = null;

/** The running bridge, or a new one once the one on its way out has exited: two TDLibs cannot share the database. */
async function open(): Promise<Bridge> {
  const config = readConfig();
  if (!config) throw new Error(tr('Telegram не настроен: введите api_id и api_hash.', 'Telegram is not set up: enter api_id and api_hash.'));
  // Its end (the process's exit or error) clears `bridge` before `exited` resolves.
  while (bridge?.dying) await bridge.exited;
  return (bridge ??= new Bridge(config));
}

const built = () => {
  try {
    fs.accessSync(BRIDGE, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

/** Where the login is; signed in: as whom. */
export async function telegramStatus(): Promise<TelegramStatus> {
  if (!built()) return { state: 'no-bridge', bridge: BRIDGE };
  if (!readConfig()) return { state: 'no-setup' };
  const b = await open();
  const s = await b.settled();
  switch (s['@type']) {
    case 'authorizationStateReady': {
      const me = await b.call({ '@type': 'getMe' });
      const names = me.usernames as { active_usernames?: string[] } | undefined;
      return { state: 'ready', name: [me.first_name, me.last_name].filter(Boolean).join(' '), username: names?.active_usernames?.[0] };
    }
    case 'authorizationStateWaitPhoneNumber': return { state: 'phone' };
    case 'authorizationStateWaitCode': return { state: 'code' };
    case 'authorizationStateWaitPassword': return { state: 'password', hint: String(s.password_hint ?? '') };
    default: return { state: 'other', what: s['@type'] };
  }
}

/** One step of the login; the answer is the state after it. */
export async function telegramLogin(l: TelegramLogin): Promise<TelegramStatus> {
  if (l.step === 'setup') {
    if (!Number.isInteger(l.apiId) || l.apiId <= 0 || !/^[0-9a-f]{32}$/i.test(l.apiHash)) throw new Error(tr('api_id — число, api_hash — 32 символа с my.telegram.org.', 'api_id is a number, api_hash 32 characters, from my.telegram.org.'));
    writeConfig({ apiId: l.apiId, apiHash: l.apiHash.toLowerCase() });
    // The old bridge is closed with the old app; open() waits for its exit before TDLib starts with the new one.
    bridge?.close();
    return telegramStatus();
  }
  const b = await open();
  await b.settled();
  const changed = b.waitFor((u) => u['@type'] === 'updateAuthorizationState').catch(() => null);
  if (l.step === 'phone') await b.call({ '@type': 'setAuthenticationPhoneNumber', phone_number: l.phone.replace(/[^\d+]/g, '') });
  if (l.step === 'code') await b.call({ '@type': 'checkAuthenticationCode', code: l.code.trim() });
  if (l.step === 'password') await b.call({ '@type': 'checkAuthenticationPassword', password: l.password });
  await changed;
  return telegramStatus();
}

/** Ends the session (it also leaves Telegram's list of devices). */
export async function telegramLogout(): Promise<TelegramStatus> {
  if (!built() || !readConfig()) return telegramStatus();
  const b = await open();
  if ((await b.settled())['@type'] === 'authorizationStateReady') {
    await b.call({ '@type': 'logOut' });
    await b.exited; // TDLib reaches authorizationStateClosed and the bridge exits; the status is then a new bridge's
  }
  return telegramStatus();
}

const SEND_MS = 180_000; // the upload of the resume

const kindOf = (chat: Td): TelegramChatKind => {
  const type = chat.type as Td | undefined;
  return type?.['@type'] === 'chatTypePrivate' || type?.['@type'] === 'chatTypeSecret' ? 'private' : type?.['@type'] === 'chatTypeSupergroup' && type.is_channel ? 'channel' : 'group';
};

/** The newest chats of the main list (reading only: no "read" marks), to link one to a vacancy by hand. */
export async function telegramChats(limit = 100): Promise<TelegramChatLink[]> {
  const b = await ready();
  // Loads them from the server first; 404 = all are loaded already.
  await b.call({ '@type': 'loadChats', chat_list: { '@type': 'chatListMain' }, limit }).catch((e) => {
    if (!(e instanceof TelegramError && e.code === 404)) throw e;
  });
  const { chat_ids: ids = [] } = (await b.call({ '@type': 'getChats', chat_list: { '@type': 'chatListMain' }, limit })) as { chat_ids?: number[] };
  const chats = await Promise.all(ids.map((id) => b.call({ '@type': 'getChat', chat_id: id }).catch(() => null)));
  return chats.flatMap((c) => (c ? [{ chatId: Number(c.id), title: String(c.title ?? ''), chat: kindOf(c) }] : []));
}

/** What a message says, as text: its text, or the caption and the name of what it carries. */
function contentText(c: Td | undefined): string {
  const caption = String((c?.caption as Td | undefined)?.text ?? '');
  switch (c?.['@type']) {
    case 'messageText': return String((c.text as Td | undefined)?.text ?? '');
    case 'messageDocument': return [`📎 ${String((c.document as Td | undefined)?.file_name ?? '')}`, caption].filter(Boolean).join('\n');
    case 'messagePhoto': return ['🖼', caption].filter(Boolean).join(' ');
    case 'messageVoiceNote': return '🎤';
    case 'messageVideo': return ['🎞', caption].filter(Boolean).join(' ');
    default: return `[${String(c?.['@type'] ?? '').replace(/^message/, '')}]`;
  }
}

/**
 * The latest messages of the vacancy's chats, the oldest first: the linked ones, and the private chat of each linked
 * contact. Reading only (getChatHistory: no "read" marks, nothing opened). A chat that cannot be read says why.
 */
export async function telegramThreads(chats: TelegramChatLink[], usernames: string[], limit = 40): Promise<TelegramThread[]> {
  const b = await ready();
  const names = new Map<number, string>();
  const nameOf = async (sender: Td | undefined): Promise<string> => {
    if (sender?.['@type'] !== 'messageSenderUser') return '';
    const id = Number(sender.user_id);
    if (!names.has(id)) {
      const u = await b.call({ '@type': 'getUser', user_id: id }).catch(() => null);
      names.set(id, u ? [u.first_name, u.last_name].filter(Boolean).join(' ') : '');
    }
    return names.get(id)!;
  };
  // A new start of TDLib knows only the chats it has loaded: a linked one is looked for in the lists (the main, then the archive), a part at a time.
  const known = async (chatId: number): Promise<void> => {
    const found = () => b.call({ '@type': 'getChat', chat_id: chatId }).then(() => true, () => false);
    if (await found()) return;
    for (const list of ['chatListMain', 'chatListArchive'])
      for (let part = 0; part < 10; part++) {
        // 404: all are loaded; another error: the history is asked all the same.
        const more = await b.call({ '@type': 'loadChats', chat_list: { '@type': list }, limit: 100 }).then(() => true, () => false);
        if (await found()) return;
        if (!more) break;
      }
  };
  const history = async (chatId: number): Promise<TelegramMessage[]> => {
    await known(chatId);
    // The first answer may hold only what is on this computer: asked again from the oldest one got.
    const { messages } = await chatHistory(b, chatId, (all) => all.length >= limit, 4, limit);
    const out: TelegramMessage[] = [];
    for (const m of messages.slice(0, limit).reverse())
      out.push({ id: Number(m.id), at: new Date(Number(m.date) * 1000).toISOString(), out: !!m.is_outgoing, from: m.is_outgoing ? '' : await nameOf(m.sender_id as Td), text: contentText(m.content as Td) });
    return out;
  };
  const threads: TelegramThread[] = [];
  const seen = new Set<number>();
  const targets: (TelegramChatLink & { username?: string })[] = [...chats];
  for (const username of usernames)
    try {
      const chat = await b.call({ '@type': 'searchPublicChat', username });
      targets.push({ chatId: Number(chat.id), title: String(chat.title ?? username), chat: kindOf(chat), username });
    } catch (e) {
      threads.push({ chatId: 0, title: `@${username}`, chat: 'private', username, messages: [], error: messageOf(e) });
    }
  for (const t of targets) {
    if (seen.has(t.chatId)) {
      // A contact's private chat linked by hand too: its @name is kept (the mail check finds its vacancies by it).
      const thread = threads.find((x) => x.chatId === t.chatId);
      if (thread && t.username) thread.username ??= t.username;
      continue;
    }
    seen.add(t.chatId);
    try {
      threads.push({ ...t, messages: await history(t.chatId) });
    } catch (e) {
      threads.push({ ...t, messages: [], error: messageOf(e) });
    }
  }
  return threads;
}

/** The bridge when Telegram is set up here and signed in, else null (nothing to read). */
async function signedIn(): Promise<Bridge | null> {
  if (!telegramSetUp()) return null;
  const b = await open();
  return (await b.settled())['@type'] === 'authorizationStateReady' ? b : null;
}

/** The vacancies' chats for the mail check (`telegramThreads`); null when Telegram is not set up here or signed out. */
export const readVacancyChats = async (chats: TelegramChatLink[], usernames: string[]): Promise<TelegramThread[] | null> =>
  (await signedIn()) ? telegramThreads(chats, usernames) : null;

/** Telegram is set up here (the bridge built, signed in once): the queue can be read. */
export const telegramSetUp = () => built() && !!readConfig();

/** Hirify's bot: its alerts of new vacancies are the queue of vacancies to go through (the user's decision, 2026-12-02). */
export const HIRIFY_BOT = 'hirifyme_bot';
const botChat = (b: Bridge) => b.call({ '@type': 'searchPublicChat', username: HIRIFY_BOT });
const HIRIFY_JOB = /^https?:\/\/(?:www\.)?hirify\.me\/(?:[a-z]{2}\/)?jobs\/(\d+-[\w-]+)/;

/** Every address a message holds, with the words it stands on (a link's text, a button's), in their order. */
function linksOf(m: Td): { url: string; label: string }[] {
  const c = m.content as Td | undefined;
  const text = (c?.text ?? c?.caption) as Td | undefined;
  const whole = String(text?.text ?? '');
  const found = [...whole.matchAll(/https?:\/\/[^\s<>"')]+/g)].map((x) => ({ url: x[0], label: '', at: x.index ?? 0 }));
  for (const e of (text?.entities as Td[] | undefined) ?? []) {
    const url = (e.type as Td | undefined)?.url;
    const at = Number(e.offset ?? 0);
    if (typeof url === 'string') found.push({ url, label: whole.slice(at, at + Number(e.length ?? 0)), at });
  }
  found.sort((a, b) => a.at - b.at);
  for (const row of ((m.reply_markup as Td | undefined)?.rows as Td[][] | undefined) ?? [])
    for (const b of row) {
      const url = (b.type as Td | undefined)?.url;
      if (typeof url === 'string') found.push({ url, label: String(b.text ?? ''), at: Infinity });
    }
  return found.map(({ url, label }) => ({ url, label: label.trim() }));
}

/**
 * The vacancies a message of the bot names, each once, in their order: one message may hold several (a list of new
 * companies' vacancies). Its title: of one vacancy the message's first line; of several, the words of its link when
 * they say more than "open", else the first line.
 */
export function vacanciesOf(m: Td): { slug: string; title: string }[] {
  const first = contentText(m.content as Td).split('\n')[0]!.trim();
  const out: { slug: string; title: string; label: string }[] = [];
  const links = linksOf(m);
  // News of an application (a refusal, an invitation) is a letter for the mail check, whatever vacancy it links to.
  if (links.some((l) => hirifyApplicationIds(l.url).length)) return [];
  for (const { url, label } of links) {
    const slug = url.match(HIRIFY_JOB)?.[1];
    if (!slug) continue;
    const had = out.find((x) => x.slug === slug);
    if (had) had.label ||= label;
    else out.push({ slug, title: first, label });
  }
  return out.map(({ slug, title, label }) => ({ slug, title: out.length > 1 && label.length > 12 ? label : title }));
}

const atOf = (m: Td) => new Date(Number(m.date) * 1000).toISOString();
const skippedOf = (m: Td): HirifySkipped => ({ messageId: Number(m.id), at: atOf(m), text: contentText(m.content as Td), links: [...new Set(linksOf(m).map((l) => l.url))] });

/** A chat from the newest message back, until `enough` says so of those got; `whole`: that, or the chat's start, was reached. */
async function chatHistory(b: Bridge, chatId: number, enough: (all: Td[]) => boolean, tries = 50, size = 100): Promise<{ messages: Td[]; whole: boolean }> {
  const messages: Td[] = [];
  for (let n = 0; n < tries; n++) {
    const from = messages.length ? Number(messages.at(-1)!.id) : 0;
    const r = await b.call({ '@type': 'getChatHistory', chat_id: chatId, from_message_id: from, offset: 0, limit: size, only_local: false });
    const got = ((r.messages as Td[] | undefined) ?? []).filter((m) => Number(m.id) !== from);
    messages.push(...got);
    if (!got.length || enough(messages)) return { messages, whole: true };
  }
  return { messages, whole: false };
}

async function ready(): Promise<Bridge> {
  if (!built()) throw new Error(tr('Мост к Telegram не собран.', 'The Telegram bridge is not built.'));
  const b = await open();
  if ((await b.settled())['@type'] !== 'authorizationStateReady') throw new Error(tr('Войдите в Telegram в настройках.', 'Sign in to Telegram in the settings.'));
  return b;
}

/** How many of the bot's messages read already come before the queue, to go back to. */
const PAST = 20;

/**
 * The vacancies of the bot's messages not read yet, the oldest first (reading only: getChatHistory sets no "read" mark).
 * A message without a vacancy is left out; it is marked read with the next one after it.
 */
export async function hirifyQueue(limit = 500): Promise<HirifyQueue> {
  const b = await ready();
  const chat = await botChat(b);
  const lastRead = Number(chat.last_read_inbox_message_id ?? 0);
  const unread = Number(chat.unread_count ?? 0);
  // From the newest back to the last one read, all of them: a "read" mark covers every older message, so the queue
  // must start at the oldest unread one, or a decision would mark read alerts nobody saw. Then the oldest `limit`.
  // And the `PAST` messages read before them, so that "← Previous" goes back from the first unread one (the user's request, 2026-12-08).
  const readIn = (m: Td) => Number(m.id) <= lastRead && !m.is_outgoing;
  const { messages, whole } = unread ? await chatHistory(b, Number(chat.id), (all) => all.filter(readIn).length >= PAST) : { messages: [], whole: true };
  // Whole messages: a message is marked read once all its vacancies are decided.
  const mine = !whole ? [] : messages.filter((m) => Number(m.id) > lastRead && !m.is_outgoing).reverse().slice(0, limit);
  const before = !whole ? [] : messages.filter(readIn).slice(0, PAST).reverse();
  const items: HirifyQueue['items'] = before.flatMap((m) => vacanciesOf(m).map((v) => ({ messageId: Number(m.id), at: atOf(m), ...v, read: true })));
  // Shown whole to the user, so that one the code missed is seen (never logged: the bot's texts).
  const skipped: HirifySkipped[] = [];
  for (const m of mine) {
    const found = vacanciesOf(m);
    if (found.length) items.push(...found.map((v) => ({ messageId: Number(m.id), at: atOf(m), ...v })));
    else skipped.push(skippedOf(m));
  }
  return { items, unread, skipped };
}
/** The bot's messages to the user since `since`, read or not (reading only: no "read" mark); null when Telegram is not set up here. */
async function botSince(since: Date): Promise<Td[] | null> {
  const b = await signedIn();
  if (!b) return null;
  const chat = await botChat(b);
  const after = (m: Td) => Number(m.date) * 1000 >= since.getTime();
  const { messages } = await chatHistory(b, Number(chat.id), (all) => !after(all.at(-1)!));
  return messages.filter((m) => after(m) && !m.is_outgoing).reverse();
}

/**
 * The bot's messages since `since` that name no vacancy, read or not: its news of the applications sent through Hirify
 * (a refusal names hirify.me/applications/<id> in its button), read by the mail check as letters (the user's decision,
 * 2026-12-05). Null when Telegram is not set up here.
 */
export const hirifyNotices = async (since: Date): Promise<HirifySkipped[] | null> =>
  (await botSince(since))?.filter((m) => !vacanciesOf(m).length).map(skippedOf) ?? null;

/**
 * When each vacancy of the bot's alerts came, since `since`, read or not (the dashboard's "Applications by day": what came in
 * that day, the user's decision 2026-12-08); only the times, never the texts. Null when Telegram is not set up here.
 */
export const hirifyArrivals = async (since: Date): Promise<string[] | null> =>
  (await botSince(since))?.flatMap((m) => vacanciesOf(m).map(() => atOf(m))) ?? null;

/**
 * Marks the bot's message read, with every one before it (Telegram keeps one "read up to" per chat). The bridge lets
 * viewMessages through only in this chat and only in this shape.
 */
export async function markHirifyRead(messageId: number): Promise<void> {
  const b = await ready();
  const chat = await botChat(b);
  await b.call({ '@type': 'viewMessages', chat_id: Number(chat.id), message_ids: [messageId], force_read: true });
}

/** The signed-in account's sender: refuses when there is no login. */
export async function telegramSender(): Promise<TelegramSender> {
  const b = await ready();
  return {
    async resolve(username) {
      const chat = await b.call({ '@type': 'searchPublicChat', username });
      return { chatId: Number(chat.id), title: String(chat.title ?? username), chat: kindOf(chat) };
    },
    async sendDocument(chatId, file, text, entities) {
      // Every outcome by its message's temporary id, from before the call: it can come in the same chunk as the
      // answer to sendMessage, before that answer's id is known here.
      const outcomes = new Map<number, Td>();
      let pending: number | undefined;
      const done = b.waitFor((u) => {
        if (u['@type'] !== 'updateMessageSendSucceeded' && u['@type'] !== 'updateMessageSendFailed') return false;
        outcomes.set(Number(u.old_message_id), u);
        return Number(u.old_message_id) === pending;
      }, SEND_MS);
      done.catch(() => {}); // awaited below
      // Not written at all: surely not sent (unconfirmed is only what may have reached Telegram).
      if (b.closed) throw new Error(tr('Мост Telegram закрыт: отклик не отправлен.', 'The Telegram bridge is closed: the application was not sent.'));
      let u: Td;
      try {
        const queued = await b.call({
          '@type': 'sendMessage',
          chat_id: chatId,
          input_message_content: {
            '@type': 'inputMessageDocument',
            document: { '@type': 'inputDocument', document: { '@type': 'inputFileLocal', path: file } },
            caption: { '@type': 'formattedText', text, entities: entities.map((e) => ({ '@type': 'textEntity', offset: e.offset, length: e.length, type: { '@type': 'textEntityTypeTextUrl', url: e.url } })) },
          },
        });
        pending = Number(queued.id);
        u = outcomes.get(pending) ?? (await done);
      } catch (e) {
        // Telegram's refusal: not sent. No answer in time (the upload may go on) or the bridge gone: it may have been.
        if (e instanceof TelegramError) throw e;
        throw new TelegramUnconfirmed();
      }
      if (u['@type'] === 'updateMessageSendFailed') throw new TelegramError(String((u.error as Td | undefined)?.message ?? 'not sent'), Number((u.error as Td | undefined)?.code));
      return { messageId: Number((u.message as Td).id) };
    },
  };
}
