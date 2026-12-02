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
import type { AuditEntry } from '../../shared/mail.ts';
import { type TelegramChatKind, type TelegramContact, type TelegramSent, telegramUsername } from '../../shared/telegram.ts';
import { audit } from './audit.ts';
import { type ApplicationRef, readApplication, reportedOf, updateApplication } from './applications.ts';
import { ruleFile } from './config.ts';

/** The username written in the text as @name, t.me/name or telegram.me/name (not a part of a word, an address or a path). */
const inText = (text: string, username: string) => new RegExp(`(?<![A-Za-z0-9_])(?:@|(?:t|telegram)\\.me/)${username}(?![A-Za-z0-9_])`, 'i').test(text);

/** The Telegram contacts of the analysis that are in the vacancy's text: only those may be written to. Kind of chat unknown here. */
export function telegramContacts(processed: PostProcessed, vacancyText: string, linked: string[] = []): TelegramContact[] {
  const seen = new Set<string>();
  const found = (processed.result.contacts ?? []).flatMap((c) => {
    const username = c.kind === 'telegram' ? telegramUsername(c.value) : null;
    if (!username || seen.has(username.toLowerCase()) || !inText(vacancyText, username)) return [];
    seen.add(username.toLowerCase());
    return [{ username, apply: c.purpose === 'apply', quote: c.quote, chat: 'unknown' as const }];
  });
  // Linked by hand on the vacancy's page: the user's choice, for the application.
  const byHand = linked.filter((u) => !seen.has(u.toLowerCase())).map((username) => ({ username, apply: true, quote: tr('привязан вручную', 'linked by hand'), chat: 'unknown' as const }));
  return [...found, ...byHand];
}

/** The folder's vacancy.md, '' when it cannot be read: its contacts are the only ones that may be written to. */
export function vacancyFileText(folder: string): string {
  try {
    return fs.readFileSync(path.join(folder, 'vacancy.md'), 'utf8');
  } catch {
    return '';
  }
}

/** The caption in the vacancy's language, with the title as a link to the vacancy (offsets in UTF-16 units, as TDLib's). */
/** The title of the caption and of the e-mail draft: the application's wins (the user may have corrected the model's). */
export const titleOf = (processed: PostProcessed, given = '') => given.trim() || processed.result.vacancy.title.trim() || processed.result.vacancy.position || '';

export function caption(processed: PostProcessed, url: string, given = ''): { text: string; entities: { offset: number; length: number; url: string }[] } {
  let templates: Record<string, string> = {};
  try {
    templates = JSON.parse(fs.readFileSync(ruleFile('telegram-message.json'), 'utf8'));
  } catch {}
  const lang = (processed.result.vacancy.language ?? '').toLowerCase().slice(0, 2);
  const template = templates[lang] ?? templates.en ?? 'Hello,\nI see you are looking for a {position}.\nPlease find my resume attached.';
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

/**
 * Sends the application to each of `to` (usernames, checked against the vacancy's contacts), once per contact and
 * vacancy. The application must be accepted ("ready" or later) and have its resume file. Telegram (`getSender`) is
 * asked only when there is something to send.
 */
export async function sendApplication(
  rootDir: string,
  ref: ApplicationRef,
  processed: PostProcessed,
  to: string[],
  getSender: () => Promise<TelegramSender>,
  now = () => new Date(),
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
  if (!app) return refuse(wanted, tr('В папке вакансии нет application.json.', 'The vacancy folder has no application.json.'));
  if (!app.readyAt) return refuse(wanted, tr('Сначала нажмите «Принять все правки».', 'Press “Accept all changes” first.'));
  const file = app.cvFile && path.join(ref.folder, app.cvFile);
  if (!file || !fs.existsSync(file)) return refuse(wanted, tr('В папке вакансии нет резюме.', 'The vacancy folder has no resume.'));
  const known = new Map(telegramContacts(processed, vacancyFileText(ref.folder), app.telegram?.contacts).map((c) => [c.username.toLowerCase(), c.username]));
  // Confirmed ones only: an unconfirmed one goes again when the user ticks it, after checking the chat.
  const already = new Set((app.telegram?.sent ?? []).filter((s) => !s.unconfirmed).map((s) => s.to.replace(/^@/, '').toLowerCase()));
  const { text: body, entities } = caption(processed, app.mainUrl?.url ?? app.urls[0] ?? '', app.title);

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
    return refuse(sendable, e instanceof Error ? e.message : String(e));
  }
  for (const username of sendable) {
    let sent: TelegramSent;
    try {
      const chat = await telegram.resolve(username);
      // Posting in a channel is no application, and everyone would see the resume.
      if (chat.chat === 'channel') throw new Error(tr('Это канал: отклики туда не отправляются.', 'This is a channel: applications are not sent there.'));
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
      fail(username, e instanceof Error ? e.message : String(e));
      continue;
    }
    result.sent.push(sent);
    // Written at once, each: a later failure must not lose that this one went out. Its own failure leaves the audit as it is.
    try {
      updateApplication(ref.folder, (a) => {
        a.telegram = { ...a.telegram, sent: [...(a.telegram?.sent ?? []), sent] };
      });
    } catch (e) {
      result.failed.push({ to: sent.to, error: `${tr('Не записано в application.json', 'Not written to application.json')}: ${e instanceof Error ? e.message : String(e)}` });
    }
  }
  return result;
}
