// The one write in Telegram: the application, one message with the resume file and a caption, to the Telegram contacts
// of the vacancy the user ticked, on the "Send" button (after "Принять все правки"). The caption is made here from
// rules/telegram-message.json: nothing of the model's or the page's own words goes into it but the title and the link.
// Every sending, done or failed, is a line of the audit (channel telegram). After one that went out the application is
// marked "sent", as by its button.
import fs from 'node:fs';
import path from 'node:path';
import type { PostProcessed } from '../../shared/analysis.ts';
import { tr } from '../../shared/i18n.ts';
import type { AuditEntry } from '../../shared/mail.ts';
import { type TelegramContact, type TelegramSent, telegramUsername } from '../../shared/telegram.ts';
import { audit } from './audit.ts';
import { type ApplicationRef, readApplication, shownSession, updateApplication } from './applications.ts';
import { ruleFile } from './config.ts';

/** The Telegram contacts of the analysis that are in the vacancy's text: only those may be written to. */
export function telegramContacts(processed: PostProcessed, vacancyText: string): TelegramContact[] {
  const text = vacancyText.toLowerCase();
  const seen = new Set<string>();
  return (processed.result.contacts ?? []).flatMap((c) => {
    const username = c.kind === 'telegram' ? telegramUsername(c.value) : null;
    if (!username || seen.has(username.toLowerCase()) || !text.includes(username.toLowerCase())) return [];
    seen.add(username.toLowerCase());
    return [{ username, apply: c.purpose === 'apply', quote: c.quote }];
  });
}

/** The caption in the vacancy's language, with the title as a link to the vacancy (offsets in UTF-16 units, as TDLib's). */
export function caption(processed: PostProcessed, url: string): { text: string; entities: { offset: number; length: number; url: string }[] } {
  let templates: Record<string, string> = {};
  try {
    templates = JSON.parse(fs.readFileSync(ruleFile('telegram-message.json'), 'utf8'));
  } catch {}
  const lang = (processed.result.vacancy.language ?? '').toLowerCase().slice(0, 2);
  const template = templates[lang] ?? templates.en ?? 'Hello,\nI see you are looking for a {position}.\nPlease find my resume attached.';
  const title = processed.result.vacancy.title.trim() || processed.result.vacancy.position || '';
  const at = template.indexOf('{position}');
  if (at < 0) return { text: template, entities: [] };
  const text = template.replace('{position}', title);
  return { text, entities: url && title ? [{ offset: at, length: title.length, url }] : [] };
}

/** What sending one message needs from Telegram (tg-bridge in the service, a fake in the tests). */
export interface TelegramSender {
  /** The private chat or group of a public @username. */
  resolve(username: string): Promise<{ chatId: number; title: string }>;
  /** Resolves once Telegram has the message (not only queued). */
  sendDocument(chatId: number, file: string, text: string, entities: { offset: number; length: number; url: string }[]): Promise<{ messageId: number }>;
}

export interface SendResult {
  sent: TelegramSent[];
  failed: { to: string; error: string }[];
}

/**
 * Sends the application to each of `to` (usernames, checked against the vacancy's contacts), once per contact and
 * vacancy. The application must be accepted ("ready" or later) and have its resume file.
 */
export async function sendApplication(
  rootDir: string,
  ref: ApplicationRef,
  processed: PostProcessed,
  to: string[],
  telegram: TelegramSender,
  now = () => new Date(),
): Promise<SendResult> {
  const app = readApplication(ref.folder);
  if (!app) throw new Error(tr('В папке вакансии нет application.json.', 'The vacancy folder has no application.json.'));
  if (!app.readyAt) throw new Error(tr('Сначала нажмите «Принять все правки».', 'Press “Accept all changes” first.'));
  const file = app.cvFile && path.join(ref.folder, app.cvFile);
  if (!file || !fs.existsSync(file)) throw new Error(tr('В папке вакансии нет резюме.', 'The vacancy folder has no resume.'));
  let text = '';
  try {
    text = fs.readFileSync(path.join(ref.folder, 'vacancy.md'), 'utf8');
  } catch {}
  const known = new Map(telegramContacts(processed, text).map((c) => [c.username.toLowerCase(), c.username]));
  const already = new Set((app.telegram?.sent ?? []).map((s) => s.to.replace(/^@/, '').toLowerCase()));
  const url = app.mainUrl?.url ?? app.urls[0] ?? '';
  const { text: body, entities } = caption(processed, url);
  const vacancy = { application: shownSession(app), company: app.company, title: app.title };

  const result: SendResult = { sent: [], failed: [] };
  const wanted = [...new Set(to.map((t) => t.replace(/^@/, '').toLowerCase()))];
  for (const name of wanted) {
    const username = known.get(name);
    const line: AuditEntry = { at: now().toISOString(), action: 'send', ok: false, to: `@${username ?? name}`, vacancy, file: app.cvFile };
    // Refused here: written down too, nothing goes to Telegram.
    if (!username) {
      audit(rootDir, 'telegram', [{ ...line, error: 'not a Telegram contact of this vacancy' }]);
      result.failed.push({ to: `@${name}`, error: tr('Этого контакта нет в тексте вакансии.', 'This contact is not in the vacancy text.') });
      continue;
    }
    if (already.has(name)) {
      result.failed.push({ to: `@${username}`, error: tr('Этому контакту отклик уже отправлен.', 'The application was already sent to this contact.') });
      continue;
    }
    try {
      const chat = await telegram.resolve(username);
      const { messageId } = await telegram.sendDocument(chat.chatId, file, body, entities);
      const sent: TelegramSent = { to: `@${username}`, chatId: chat.chatId, messageId, at: now().toISOString() };
      // Written at once, each: a later failure must not lose that this one went out.
      updateApplication(ref.folder, (a) => {
        a.telegram = { ...a.telegram, sent: [...(a.telegram?.sent ?? []), sent] };
      });
      audit(rootDir, 'telegram', [{ ...line, at: sent.at, ok: true, chat: chat.title, messageId }]);
      result.sent.push(sent);
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      audit(rootDir, 'telegram', [{ ...line, error }]);
      result.failed.push({ to: `@${username}`, error });
    }
  }
  return result;
}
