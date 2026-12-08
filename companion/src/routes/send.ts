/** The application sent by e-mail or in Telegram, Telegram's login, its chats and the vacancy's messages. */
import fs from 'node:fs';
import path from 'node:path';
import type { Context, Hono } from 'hono';
import { tr } from '../../../shared/i18n.ts';
import type { PostProcessed } from '../../../shared/analysis.ts';
import { type ApplicationRef, readApplication, setMark } from '../applications.ts';
import { offerAt } from '../mail-state.ts';
import type { MailOffer } from '../../../shared/mail.ts';
import type { TelegramLogin } from '../../../shared/telegram.ts';
import { TelegramError, telegramChats, telegramLogin, telegramThreads, telegramLogout, telegramSender, telegramStatus } from '../telegram.ts';
import { autoTelegram, caption, sendApplication, telegramContacts, vacancyFileText, vacancyLink } from '../telegram-send.ts';
import { draftLetter, makeDraft, replyLetter, vacancyEmails } from '../mail-draft.ts';
import { gmail } from '../gmail.ts';
import { toWindowsPath } from '../config.ts';
import { applicationOf } from '../cv.ts';
import { closeDocument } from '../word.ts';
import { type SessionMeta, sessionDir } from '../sessions.ts';
import { type Folders, rootDirOf, sessionsDirOf, inFolderOrder, closeSent, jsonOr400, brief, pageFolder } from './common.ts';

/** The ticked recipients of a sending, its folder and the analysis's answer (telegramTarget). */
async function sending(c: Context, none: string): Promise<{ s: Folders; to: string[] } & ReturnType<typeof telegramTarget>> {
  const s = await c.req.json<Folders & { to?: unknown }>().catch(() => ({}) as Folders & { to?: unknown });
  const to = Array.isArray(s.to) ? s.to.filter((t): t is string => typeof t === 'string') : [];
  if (!to.length) throw new Error(none);
  return { s, to, ...telegramTarget(s, c.req.param('id')!) };
}

/** A sending that went out marks the application sent, as its button does; the application as the panel gets it. */
function markSent(ref: ApplicationRef, at: string | undefined) {
  let app = readApplication(ref.folder)!;
  if (at && app.status !== 'applied') {
    app = setMark(ref.folder, { kind: 'applied', value: true, at });
    closeSent(ref.folder);
  }
  return { ...app, folder: toWindowsPath(ref.folder) };
}

/** The resume open in Word is saved and closed before it is sent (the user's decision, 2026-12-04): what goes out is what was saved. */
async function saveAndClose(ref: ApplicationRef): Promise<void> {
  if (ref.app.cvFile) await closeDocument(path.join(ref.folder, ref.app.cvFile));
}

/**
 * The vacancy folder of an analysis with its resume, that analysis's answer (its contacts, title, language) and the letter offering
 * the job it was made from, if it was (`offerAt` its own address: another vacancy may list that thread's address after Дубль or a join).
 */
function telegramTarget(s: Folders, id: string): { ref: ApplicationRef; processed: PostProcessed; offer?: MailOffer } {
  const dir = sessionDir(sessionsDirOf(s), id);
  const ref = applicationOf(dir, rootDirOf(s));
  if (!ref) throw new Error(tr('У вакансии ещё нет папки: сначала подготовьте резюме.', 'The vacancy has no folder yet: prepare the resume first.'));
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')) as SessionMeta;
  return { ref, processed: JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8')) as PostProcessed, offer: offerAt(rootDirOf(s), meta.url ?? '') };
}

export function sendRoutes(app: Hono) {
  /**
   * The vacancy's Telegram contacts that are in its text with the kind of each chat (only a read: searchPublicChat;
   * `telegramError` says why the kinds are not known), and those already sent to (the "Send" button).
   */
  app.post('/sessions/:id/telegram', jsonOr400(async (c) => {
    const s = await c.req.json<Folders>().catch(() => ({}) as Folders);
    const { ref, processed, offer } = telegramTarget(s, c.req.param('id')!);
    const text = caption(processed, '', ref.app.title).text; // the link is only in the entities
    const vacancyText = vacancyFileText(ref.folder);
    const contacts = telegramContacts(processed, vacancyText, ref.app, autoTelegram(ref.app, ref.folder, sessionsDirOf(s)));
    // Why the kinds of chat are unknown (not signed in, not built, Telegram unreachable): shown in the panel.
    let telegramError = '';
    if (contacts.length) {
      // Briefly: the panel waits for this list. Only Telegram's "not found" (400) says a name is missing; a timeout, a rate limit or a refusal says nothing.
      const slow = tr('Telegram отвечает слишком долго.', 'Telegram answers too slowly.');
      const sender = await brief(telegramSender(), 30_000, slow).catch((e: unknown) => ((telegramError = e instanceof Error ? e.message : String(e)), null));
      if (sender)
        await Promise.all(contacts.map(async (t) => (t.chat = await brief(sender.resolve(t.username), 8000, slow).then((r) => r.chat, (e) => (e instanceof TelegramError && e.code === 400 ? 'missing' as const : 'unknown' as const)))));
    }
    const letter = offer ? replyLetter(processed, offer) : draftLetter(processed, vacancyLink(ref.app), ref.app.title);
    return {
      contacts, telegramError, sent: ref.app.telegram?.sent ?? [], caption: text,
      emails: vacancyEmails(rootDirOf(s), processed, vacancyText, ref.app, offer), drafts: ref.app.emailDrafts ?? [], letter: `${letter.subject}\n\n${letter.body}`,
    };
  }));

  /**
   * The application by e-mail (mail-draft.ts): a Gmail draft to the ticked addresses, which marks nothing, or the letter
   * itself sent at once (the user's decision, 2026-12-04), which marks the application sent, as Telegram's does.
   */
  for (const send of [false, true]) {
    app.post(`/sessions/:id/email/${send ? 'send' : 'draft'}`, jsonOr400(async (c) => {
      const { s, to, ref, processed, offer } = await sending(c, tr('Не выбран ни один адрес.', 'No address is ticked.'));
      const draft = await inFolderOrder(ref.folder, () => makeDraft(rootDirOf(s), ref, processed, to, gmail, { send, before: () => saveAndClose(ref), offer }));
      return send ? { draft, application: markSent(ref, draft.at) } : { draft };
    }));
  }

  /** Sends the application in Telegram to the ticked contacts; one that went out (confirmed) marks it sent, as its button. */
  app.post('/sessions/:id/telegram/send', jsonOr400(async (c) => {
    const { s, to, ref, processed } = await sending(c, tr('Не выбран ни один контакт.', 'No contact is ticked.'));
    const r = await inFolderOrder(ref.folder, () => sendApplication(rootDirOf(s), ref, processed, to, telegramSender, undefined, sessionsDirOf(s), () => saveAndClose(ref)));
    return { ...r, application: markSent(ref, r.sent.find((x) => !x.unconfirmed)?.at) };
  }));

  /** Telegram's login (the settings): its state, one step of it, the end of the session. */
  app.post('/telegram/status', jsonOr400(() => telegramStatus()));
  app.post('/telegram/login', jsonOr400(async (c) => telegramLogin((await c.req.json<{ login: TelegramLogin }>()).login)));
  app.post('/telegram/logout', jsonOr400(() => telegramLogout()));

  /** The latest messages of the vacancy's linked chats and contacts, for its page (reading only, nothing saved). */
  app.post('/sessions/:id/telegram/messages', jsonOr400(async (c) => {
    const s = await c.req.json<Folders>().catch(() => ({}) as Folders);
    const { app: a, folder } = pageFolder(s, c.req.param('id')!);
    const chats = a.telegram?.chats ?? [];
    // Linked by hand, and those linked by themselves (autoTelegram).
    const usernames = [...new Map([...(a.telegram?.contacts ?? []), ...autoTelegram(a, folder, sessionsDirOf(s)).map((x) => x.username)].map((u) => [u.toLowerCase(), u])).values()];
    if (!chats.length && !usernames.length) return { threads: [] };
    return { threads: await brief(telegramThreads(chats, usernames), 60_000, tr('Telegram отвечает слишком долго.', 'Telegram answers too slowly.')) };
  }));

  /** The newest Telegram chats, to link one to a vacancy (reading only). */
  app.post('/telegram/chats', jsonOr400(async () => ({ chats: await brief(telegramChats(), 60_000, tr('Telegram отвечает слишком долго.', 'Telegram answers too slowly.')) })));
}
