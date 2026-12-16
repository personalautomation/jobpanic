// The vacancies' chats in Telegram, read by the mail check as letters (the user's decision, 2026-12-16: a recruiter
// wrote there that the vacancy was closed). Every chat linked to a vacancy: the contacts the resume went to (`telegram.sent`),
// those linked by hand or by themselves (`autoTelegram`) and the chats linked by hand. Only the other side's messages,
// reading only (no "read" marks). A chat of one vacancy is its thread; one of several vacancies is never linked by itself:
// each message is asked about (the user's decision).
import { type TelegramChatLink, type TelegramThread, telegramUsername } from '../../shared/telegram.ts';
import { chatLetterId, telegramChatUrl, TELEGRAM_CHAT } from '../../shared/mail.ts';
import type { ApplicationRef } from './applications.ts';
import type { Letter } from './mail-state.ts';
import { autoTelegram } from './telegram-send.ts';

const key = (username: string) => username.toLowerCase();

/** A vacancy's chats: by id (the ones the resume went to, those linked by hand) and by @name. */
function chatsOf({ app, folder }: ApplicationRef, sessionsDir: string): { ids: TelegramChatLink[]; usernames: string[] } {
  const removed = app.telegram?.removed ?? [];
  const sent = (app.telegram?.sent ?? []).flatMap((s) => {
    const username = telegramUsername(s.to);
    return username && !removed.includes(key(username)) ? [{ username, chatId: s.chatId }] : [];
  });
  const usernames = [...sent.map((s) => s.username), ...(app.telegram?.contacts ?? []), ...autoTelegram(app, folder, sessionsDir).map((x) => x.username)];
  return { ids: [...(app.telegram?.chats ?? []), ...sent.map((s) => ({ chatId: s.chatId, title: `@${s.username}`, chat: 'private' as const }))], usernames: [...new Map(usernames.map((u) => [key(u), u])).values()] };
}

/** What to read: every vacancy's chats, and which vacancies a chat read is of. */
export function vacancyChats(apps: ApplicationRef[], sessionsDir: string) {
  const of = new Map(apps.map((ref) => [ref, chatsOf(ref, sessionsDir)]));
  const all = [...of.values()];
  return {
    chats: [...new Map(all.flatMap((c) => c.ids).map((c) => [c.chatId, c])).values()],
    usernames: [...new Map(all.flatMap((c) => c.usernames).map((u) => [key(u), u])).values()],
    owners: (t: TelegramThread) => apps.filter((ref) => {
      const c = of.get(ref)!;
      return c.ids.some((x) => x.chatId === t.chatId) || (!!t.username && c.usernames.some((u) => key(u) === key(t.username!)));
    }),
  };
}

/**
 * The new messages of a chat from the other side, since the folder of the first of its vacancies was made, as letters; `seen`:
 * dealt with before. `sole`: of one vacancy, one thread, the chat. Else a thread for each message.
 */
export function chatLetters(t: TelegramThread, owners: ApplicationRef[], seen: (id: string) => boolean, sole: boolean): Letter[] {
  const since = owners.map((o) => o.app.createdAt).sort()[0] ?? '';
  const url = telegramChatUrl(t.chatId, t.username);
  const where = t.chat === 'private' ? 'Telegram' : `Telegram, ${t.title}`;
  return t.messages.flatMap((m): Letter[] => {
    const id = chatLetterId(t.chatId, m.id);
    if (m.out || m.at < since || seen(id) || owners.some((o) => o.app.mail?.some((x) => x.id === id))) return [];
    const text = m.text.trim();
    return [{ id, threadId: sole ? `${TELEGRAM_CHAT}${t.chatId}` : id, url, date: m.at, from: `${m.from || t.title}${t.username ? ` @${t.username}` : ''} (${where})`, to: [], subject: text.split('\n')[0]!.slice(0, 100), text, attachments: [], sent: false }];
  });
}
