// The one write in Telegram: the application, one message with the resume file and a caption, to the Telegram contacts
// of the vacancy the user ticked, on the "Send" button (after "Принять все правки"). The caption is made here from
// rules/telegram-message.json: nothing of the model's or the page's own words goes into it but the title and the link.
// Every sending, done, failed or refused, is a line of the audit (channel telegram). After one that went out the
// application is marked "sent", as by its button; one Telegram did not confirm in time is recorded as unconfirmed (never
// ticked again by itself: the user checks the chat, and may tick it to send once more) and marks nothing. Never to a channel.
import fs from 'node:fs';
import path from 'node:path';
import type { PostProcessed } from '../../shared/analysis.ts';
import { tr } from '../../shared/i18n.ts';
import { withoutRole } from '../../shared/urls.ts';
import { type AuditEntry, isGmail } from '../../shared/mail.ts';
import { type TelegramChatKind, type TelegramContact, type TelegramSent, telegramUsername } from '../../shared/telegram.ts';
import { audit } from './audit.ts';
import { type Application, type ApplicationRef, readApplication, reportedOf, updateApplication } from './applications.ts';
import { ruleFile } from './config.ts';
import { messageOf } from '../../shared/problems.ts';

/** The username written in the text as @name, t.me/name or telegram.me/name (not a part of a word, an address or a path). */
const inText = (text: string, username: string) => new RegExp(`(?<![A-Za-z0-9_])(?:@|(?:t|telegram)\\.me/)${username}(?![A-Za-z0-9_])`, 'i').test(text);

/** What Hirify gave for an analysis (`<session>/hirify.json`): the Telegram usernames among its contacts. */
export const HIRIFY_FILE = 'hirify.json';
/** What the reveal gave for the analysis in `dir` (one saved before 2026-12-09 has only its Telegram contacts); null when not revealed. `auto`: the background's (docs/hirify.md), which decides nothing in the queue. */
export function readHirifyFile(dir: string): { links: string[]; contacts: string[]; auto: boolean } | null {
  try {
    const { links, contacts, auto } = JSON.parse(fs.readFileSync(path.join(dir, HIRIFY_FILE), 'utf8')) as { links?: unknown; contacts?: unknown; auto?: unknown };
    const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    return { links: strings(links), contacts: strings(contacts), auto: auto === true };
  } catch {
    return null;
  }
}
/** Revealed ones, known: hirify.json is written, never taken away (files on /mnt/c are slow to look for). */
const revealedIds = new Set<string>();
/** Whether the analysis `id` (its folder's name) was revealed by the user (the background's reveal does not count). */
export function isRevealed(sessionsDir: string, id: string): boolean {
  if (revealedIds.has(id)) return true;
  const f = fs.existsSync(path.join(sessionsDir, id, HIRIFY_FILE)) ? readHirifyFile(path.join(sessionsDir, id)) : null;
  const yes = !!f && !f.auto;
  if (yes) revealedIds.add(id);
  return yes;
}
const hirifyTelegram = (dir: string): string[] => (readHirifyFile(dir)?.contacts ?? []).flatMap((c) => telegramUsername(c) || []);

/**
 * The Telegram contacts linked to a vacancy by themselves (the user's decision): those to apply to, named so in the text of
 * one of its analyses that is in the folder's vacancy.md, or given by Hirify for one of them. Any other only by hand. One the
 * user unlinked (`telegram.removed`) never again.
 */
export function autoTelegram(app: Application, folder: string, sessionsDir: string): { username: string; why: 'vacancy' | 'hirify' }[] {
  const text = vacancyFileText(folder);
  const removed = app.telegram?.removed ?? [];
  const found = new Map<string, { username: string; why: 'vacancy' | 'hirify' }>();
  const add = (username: string, why: 'vacancy' | 'hirify') => {
    const key = username.toLowerCase();
    if (!removed.includes(key) && !found.has(key)) found.set(key, { username, why });
  };
  for (const id of app.sessionIds) {
    if (id === app.manual) continue;
    const dir = path.join(sessionsDir, path.basename(id));
    try {
      const { result } = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8')) as PostProcessed;
      for (const c of result.contacts ?? []) {
        const username = c.kind === 'telegram' && c.purpose === 'apply' ? telegramUsername(c.value) : null;
        if (username && inText(text, username)) add(username, 'vacancy');
      }
    } catch {} // no answer saved (an error session): nothing to link
    for (const username of hirifyTelegram(dir)) add(username, 'hirify');
  }
  return [...found.values()];
}

/** The vacancy's contacts whose chats are read: linked by hand and by themselves (`autoTelegram`), each @name once. */
export const linkedUsernames = (app: Application, folder: string, sessionsDir: string, more: string[] = []): string[] =>
  [...new Map([...more, ...(app.telegram?.contacts ?? []), ...autoTelegram(app, folder, sessionsDir).map((x) => x.username)].map((u) => [u.toLowerCase(), u])).values()];

/** The Telegram contacts of the analysis that are in the vacancy's text: only those may be written to. Kind of chat unknown here. */
export function telegramContacts(processed: PostProcessed, vacancyText: string, app?: Application, auto: { username: string; why: 'vacancy' | 'hirify' }[] = []): TelegramContact[] {
  // Unlinked by hand on the vacancy's page: not offered.
  const seen = new Set<string>(app?.telegram?.removed ?? []);
  const fresh = (username: string) => !seen.has(username.toLowerCase()) && !!seen.add(username.toLowerCase());
  const found = (processed.result.contacts ?? []).flatMap((c) => {
    const username = c.kind === 'telegram' ? telegramUsername(c.value) : null;
    if (!username || !inText(vacancyText, username) || !fresh(username)) return [];
    return [{ username, apply: c.purpose === 'apply', quote: c.quote, chat: 'unknown' as const }];
  });
  // Linked by themselves (another analysis of the vacancy, Hirify), then by hand: for the application.
  const linked = [
    ...auto.map((a) => ({ username: a.username, quote: a.why === 'hirify' ? tr('дал Hirify', 'given by Hirify') : tr('из текста вакансии', 'from the vacancy text') })),
    ...(app?.telegram?.contacts ?? []).map((username) => ({ username, quote: tr('привязан вручную', 'linked by hand') })),
  ];
  const more = linked.filter((l) => fresh(l.username)).map((l) => ({ ...l, apply: true, chat: 'unknown' as const }));
  return [...found, ...more];
}

/** The folder's vacancy.md, '' when it cannot be read: its contacts are the only ones that may be written to. */
export function vacancyFileText(folder: string): string {
  try {
    return fs.readFileSync(path.join(folder, 'vacancy.md'), 'utf8');
  } catch {
    return '';
  }
}

/**
 * The vacancy's address to give in an application: the main link, else its first one, never a Gmail thread (a vacancy made
 * from a letter offering it: the recruiter's own letter, and the address names the user's mailbox).
 */
export const vacancyLink = (app: Pick<Application, 'mainUrl' | 'urls'>): string =>
  withoutRole([app.mainUrl?.url, ...app.urls].find((u): u is string => !!u && !isGmail(u)) ?? '');

/** The title of the caption and of the e-mail draft: the application's wins (the user may have corrected the model's). */
export const titleOf = (processed: PostProcessed, given = '') => given.trim() || processed.result.vacancy.title.trim() || processed.result.vacancy.position || '';

/** The template of a rules/*.json file in the vacancy's language (ISO 639-1), else English, else `fallback`. */
export function templateFor<T>(file: string, processed: PostProcessed, fallback: T): T {
  let templates: Record<string, T> = {};
  try {
    templates = JSON.parse(fs.readFileSync(ruleFile(file), 'utf8'));
  } catch {}
  return templates[(processed.result.vacancy.language ?? '').toLowerCase().slice(0, 2)] ?? templates.en ?? fallback;
}

/** The caption in the vacancy's language, with the title as a link to the vacancy (offsets in UTF-16 units, as TDLib's). */
export function caption(processed: PostProcessed, url: string, given = ''): { text: string; entities: { offset: number; length: number; url: string }[] } {
  const template = templateFor('telegram-message.json', processed, 'Hello,\nI see you are looking for a {position}.\nPlease find my resume attached.');
  const title = titleOf(processed, given);
  const at = template.indexOf('{position}');
  const text = template.replace('{position}', () => title);
  return { text, entities: at >= 0 && url && title ? [{ offset: at, length: title.length, url }] : [] };
}

/** What sending one message needs from Telegram (tg-bridge in the service, a fake in the tests). */
export interface TelegramSender {
  /** The chat of a public @username, and its kind. */
  resolve(username: string): Promise<{ chatId: number; title: string; chat: TelegramChatKind }>;
  /** Resolves once Telegram has the message (not only queued); TelegramUnconfirmed when that is not known. */
  sendDocument(chatId: number, file: string, text: string, entities: { offset: number; length: number; url: string }[]): Promise<{ messageId: number }>;
}

/** Telegram took the message but did not confirm it was sent: it may have been. */
export class TelegramUnconfirmed extends Error {
  constructor() {
    super(tr('Telegram не подтвердил отправку: возможно, сообщение ушло, проверьте чат.', 'Telegram did not confirm the sending: the message may have gone out, check the chat.'));
  }
}

interface SendResult {
  /** The entries this call added to telegram.sent, unconfirmed ones too. */
  sent: TelegramSent[];
  failed: { to: string; error: string }[];
}

/** Why the application cannot be sent yet (by e-mail or here): it must be accepted ("ready" or later) and have its resume file. */
export function notSendable(folder: string, app: Application | null): string | undefined {
  if (!app) return tr('В папке вакансии нет application.json.', 'The vacancy folder has no application.json.');
  if (!app.readyAt) return tr('Сначала нажмите «Принять все правки».', 'Press “Accept all changes” first.');
  if (!app.cvFile || !fs.existsSync(path.join(folder, app.cvFile))) return tr('В папке вакансии нет резюме.', 'The vacancy folder has no resume.');
}

/**
 * Sends the application to each of `to` (usernames, checked against the vacancy's contacts), once per contact and
 * vacancy (see `notSendable`). Telegram (`getSender`) is asked only when there is something to send. `sessionsDir`: for the
 * contacts linked by themselves (`autoTelegram`); `before`: once the checks passed (Word saves and closes the resume).
 */
export async function sendApplication(
  rootDir: string,
  ref: ApplicationRef,
  processed: PostProcessed,
  to: string[],
  getSender: () => Promise<TelegramSender>,
  { now = () => new Date(), sessionsDir = '', before }: { now?: () => Date; sessionsDir?: string; before?: () => Promise<void> } = {},
): Promise<SendResult> {
  const wanted = [...new Set(to.map((t) => t.replace(/^@/, '').toLowerCase()))];
  const app = readApplication(ref.folder);
  const vacancy = app ? reportedOf(app) : undefined;
  const line = (name: string, error?: string): AuditEntry => ({ at: now().toISOString(), action: 'send', ok: false, to: `@${name}`, vacancy, file: app?.cvFile, error });
  // Refused before anything goes to Telegram: a line for each contact asked for, then the reason.
  const refuse = (names: string[], error: string): never => {
    audit(rootDir, 'telegram', names.map((n) => line(n, error)));
    throw new Error(error);
  };
  const why = notSendable(ref.folder, app);
  if (why || !app?.cvFile) return refuse(wanted, why ?? '');
  const file = path.join(ref.folder, app.cvFile);
  const auto = sessionsDir ? autoTelegram(app, ref.folder, sessionsDir) : [];
  const known = new Map(telegramContacts(processed, vacancyFileText(ref.folder), app, auto).map((c) => [c.username.toLowerCase(), c.username]));
  // Confirmed ones only: an unconfirmed one goes again when the user ticks it, after checking the chat.
  const already = new Set((app.telegram?.sent ?? []).filter((s) => !s.unconfirmed).map((s) => s.to.replace(/^@/, '').toLowerCase()));
  const { text: body, entities } = caption(processed, vacancyLink(app), app.title);

  const result: SendResult = { sent: [], failed: [] };
  const fail = (name: string, error: string) => {
    audit(rootDir, 'telegram', [line(name, error)]);
    result.failed.push({ to: `@${name}`, error });
  };
  const sendable: string[] = [];
  for (const name of wanted) {
    const username = known.get(name);
    // Refused here: written down too, nothing goes to Telegram.
    if (!username) fail(name, tr('Этого контакта нет в тексте вакансии.', 'This contact is not in the vacancy text.'));
    else if (already.has(name)) fail(username, tr('Этому контакту отклик уже отправлен.', 'The application was already sent to this contact.'));
    else sendable.push(username);
  }
  if (!sendable.length) return result;
  let telegram: TelegramSender;
  try {
    telegram = await getSender();
  } catch (e) {
    return refuse(sendable, messageOf(e));
  }
  let closed: Promise<void> | undefined; // `before`, once, right before the first file goes
  for (const username of sendable) {
    let sent: TelegramSent;
    try {
      const chat = await telegram.resolve(username);
      // Posting in a channel is no application, and everyone would see the resume.
      if (chat.chat === 'channel') throw new Error(tr('Это канал: отклики туда не отправляются.', 'This is a channel: applications are not sent there.'));
      await (closed ??= before?.() ?? Promise.resolve());
      try {
        const { messageId } = await telegram.sendDocument(chat.chatId, file, body, entities);
        sent = { to: `@${username}`, chatId: chat.chatId, messageId, at: now().toISOString() };
        audit(rootDir, 'telegram', [{ ...line(username), at: sent.at, ok: true, chat: chat.title, messageId }]);
      } catch (e) {
        if (!(e instanceof TelegramUnconfirmed)) throw e;
        // Maybe sent: recorded, so that it is not sent again by itself; the journal says to check the chat.
        sent = { to: `@${username}`, chatId: chat.chatId, at: now().toISOString(), unconfirmed: true };
        audit(rootDir, 'telegram', [{ ...line(username, e.message), at: sent.at, chat: chat.title }]);
      }
    } catch (e) {
      fail(username, messageOf(e));
      continue;
    }
    result.sent.push(sent);
    // Written at once, each: a later failure must not lose that this one went out. Its own failure leaves the audit as it is.
    try {
      updateApplication(ref.folder, (a) => {
        a.telegram = { ...a.telegram, sent: [...(a.telegram?.sent ?? []), sent] };
      });
    } catch (e) {
      result.failed.push({ to: sent.to, error: `${tr('Не записано в application.json', 'Not written to application.json')}: ${messageOf(e)}` });
    }
  }
  return result;
}
