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
import { autoTelegram, caption, linkedUsernames, sendApplication, telegramContacts, vacancyFileText, vacancyLink } from '../telegram-send.ts';
import { correspondence, letterOf, makeDraft, vacancyEmails } from '../mail-draft.ts';
import { gmailOf } from '../gmail.ts';
import { accessToken, finishLogin, gmailStatus, loginLang, logoutGmail, startLogin } from '../gmail-auth.ts';
import { inLang } from '../lang.ts';
import { applicationOf } from '../cv.ts';
import { saveAndCloseDocument } from '../word.ts';
import { sessionDir } from '../sessions.ts';
import { type Folders, providerOf, rootDirOf, sessionsDirOf, inFolderOrder, closeSent, jsonOr400, fromTelegram, pageFolder, withWindowsFolder, bodyOf } from './common.ts';
import { errorText, messageOf } from '../../../shared/problems.ts';
import { metaOf } from '../session-docs.ts';

/** The ticked recipients of a sending, its folder and the analysis's answer (telegramTarget). */
async function sending(c: Context, none: string): Promise<{ s: Folders; to: string[] } & ReturnType<typeof telegramTarget>> {
  const s = await bodyOf<Folders & { to?: unknown }>(c);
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
  return withWindowsFolder(ref.folder, app);
}

/**
 * The resume open in Word is saved and closed before it is sent (the user's decision, 2026-12-04): what goes out is what was
 * saved, so a save that failed stops the sending.
 */
async function saveAndClose(ref: ApplicationRef): Promise<void> {
  if (ref.app.cvFile) await saveAndCloseDocument(path.join(ref.folder, ref.app.cvFile));
}

/**
 * The vacancy folder of an analysis with its resume, that analysis's answer (its contacts, title, language) and the letter offering
 * the job it was made from, if it was (`offerAt` its own address: another vacancy may list that thread's address after Дубль or a join).
 */
function telegramTarget(s: Folders, id: string): { ref: ApplicationRef; processed: PostProcessed; offer?: MailOffer } {
  const dir = sessionDir(sessionsDirOf(s), id);
  const ref = applicationOf(dir, rootDirOf(s));
  if (!ref) throw new Error(tr('У вакансии ещё нет папки: сначала подготовьте резюме.', 'The vacancy has no folder yet: prepare the resume first.'));
  const meta = metaOf(dir);
  return { ref, processed: JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8')) as PostProcessed, offer: offerAt(meta.url ?? '') };
}

export function sendRoutes(app: Hono) {
  /**
   * The vacancy's Telegram contacts that are in its text with the kind of each chat (only a read: searchPublicChat;
   * `telegramError` says why the kinds are not known), and those already sent to (the "Send" button).
   */
  app.post('/sessions/:id/telegram', jsonOr400(async (c) => {
    const s = await bodyOf<Folders>(c);
    const { ref, processed, offer } = telegramTarget(s, c.req.param('id')!);
    const { text, entities } = caption(processed, vacancyLink(ref.app), ref.app.title); // as it is sent: the title a link
    const vacancyText = vacancyFileText(ref.folder);
    const contacts = telegramContacts(processed, vacancyText, ref.app, autoTelegram(ref.app, ref.folder, sessionsDirOf(s)));
    // Why the kinds of chat are unknown (not signed in, not built, Telegram unreachable): shown in the panel.
    let telegramError = '';
    if (contacts.length) {
      // Briefly: the panel waits for this list. Only Telegram's "not found" (400) says a name is missing; a timeout, a rate limit or a refusal says nothing.
      const sender = await fromTelegram(telegramSender(), 30_000).catch((e: unknown) => ((telegramError = messageOf(e)), null));
      if (sender)
        await Promise.all(contacts.map(async (t) => (t.chat = await fromTelegram(sender.resolve(t.username), 8000).then((r) => r.chat, (e) => (e instanceof TelegramError && e.code === 400 ? 'missing' as const : 'unknown' as const)))));
    }
    const emails = vacancyEmails(processed, vacancyText, ref.app, offer);
    const letter = letterOf(processed, ref.app, emails, offer);
    return {
      contacts, telegramError, sent: ref.app.telegram?.sent ?? [], caption: text, captionLink: entities[0],
      emails, drafts: ref.app.emailDrafts ?? [], letter: `${letter.subject}\n\n${letter.body}`, link: letter.link,
    };
  }));

  /**
   * The application by e-mail (mail-draft.ts): a Gmail draft to the ticked addresses, which marks nothing, or the letter
   * itself sent at once (the user's decision, 2026-12-04), which marks the application sent, as Telegram's does.
   */
  for (const send of [false, true]) {
    app.post(`/sessions/:id/email/${send ? 'send' : 'draft'}`, jsonOr400(async (c) => {
      const { s, to, ref, processed, offer } = await sending(c, tr('Не выбран ни один адрес.', 'No address is ticked.'));
      const before = async () => {
        if (providerOf(s) === 'api') await accessToken(); // not connected: said (and journaled) before Word saves and closes the resume
        await saveAndClose(ref);
      };
      const draft = await inFolderOrder(ref.folder, () => makeDraft(ref, processed, to, gmailOf(providerOf(s)), { send, before, offer }));
      return send ? { draft, application: markSent(ref, draft.at) } : { draft };
    }));
  }

  /** The letters there are with the vacancy's e-mail addresses, shown under the "Send" button (reading only, nothing saved). */
  app.post('/sessions/:id/email/with', jsonOr400(async (c) => {
    const s = await bodyOf<Folders>(c);
    const { ref, processed, offer } = telegramTarget(s, c.req.param('id')!);
    const emails = vacancyEmails(processed, vacancyFileText(ref.folder), ref.app, offer).map((e) => e.address);
    return { threads: emails.length ? await correspondence(emails, gmailOf(providerOf(s)), offer) : [] };
  }));

  /** Sends the application in Telegram to the ticked contacts; one that went out (confirmed) marks it sent, as its button. */
  app.post('/sessions/:id/telegram/send', jsonOr400(async (c) => {
    const { s, to, ref, processed } = await sending(c, tr('Не выбран ни один контакт.', 'No contact is ticked.'));
    const r = await inFolderOrder(ref.folder, () => sendApplication(ref, processed, to, telegramSender, { sessionsDir: sessionsDirOf(s), before: () => saveAndClose(ref) }));
    return { ...r, application: markSent(ref, r.sent.find((x) => !x.unconfirmed)?.at) };
  }));

  /** Telegram's login (the settings): its state, one step of it, the end of the session. */
  app.post('/telegram/status', jsonOr400(() => telegramStatus()));
  app.post('/telegram/login', jsonOr400(async (c) => telegramLogin((await c.req.json<{ login: TelegramLogin }>()).login)));
  app.post('/telegram/logout', jsonOr400(() => telegramLogout()));

  /** The user's own access to Gmail (gmail-auth.ts, the settings): its state, the address of Google's login page, the end of it. */
  app.post('/gmail/status', jsonOr400(async () => gmailStatus()));
  app.post('/gmail/login', jsonOr400(async (c) => startLogin(await c.req.json())));
  app.post('/gmail/logout', jsonOr400(() => logoutGmail()));
  /** Google comes back here in the user's browser: a page for them to read. Its `state` says the login is ours. */
  app.get('/gmail/callback', (c) => inLang(loginLang(), async () => {
    const page = (text: string) => `<!doctype html><meta charset="utf-8"><title>JobPanic</title><body style="font:16px system-ui;margin:3em">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</body>`;
    try {
      const email = await finishLogin(c.req.query());
      return c.html(page(tr(`✅ Gmail подключён: ${email}. Вкладку можно закрыть.`, `✅ Gmail is connected: ${email}. You can close this tab.`)));
    } catch (e) {
      console.warn(`gmail: not connected: ${errorText(e)}`);
      return c.html(page(messageOf(e)), 400);
    }
  }));

  /** The latest messages with those of the vacancy's contacts named in `to`, shown under the "Send" button (reading only, nothing saved). */
  app.post('/sessions/:id/telegram/with', jsonOr400(async (c) => {
    const { s, to, ref, processed } = await sending(c, tr('Не выбран ни один контакт.', 'No contact is ticked.'));
    // Only the vacancy's own contacts, as for the sending.
    const usernames = telegramContacts(processed, vacancyFileText(ref.folder), ref.app, autoTelegram(ref.app, ref.folder, sessionsDirOf(s)))
      .map((x) => x.username).filter((u) => to.includes(u));
    return { threads: usernames.length ? await fromTelegram(telegramThreads([], usernames)) : [] };
  }));

  /** The latest messages of the vacancy's linked chats and contacts, for its page (reading only, nothing saved). */
  app.post('/sessions/:id/telegram/messages', jsonOr400(async (c) => {
    const s = await bodyOf<Folders>(c);
    const { app: a, folder } = pageFolder(s, c.req.param('id')!);
    const chats = a.telegram?.chats ?? [];
    const usernames = linkedUsernames(a, folder, sessionsDirOf(s));
    if (!chats.length && !usernames.length) return { threads: [] };
    return { threads: await fromTelegram(telegramThreads(chats, usernames)) };
  }));

  /** The newest Telegram chats, to link one to a vacancy (reading only). */
  app.post('/telegram/chats', jsonOr400(async () => ({ chats: await fromTelegram(telegramChats()) })));
}
