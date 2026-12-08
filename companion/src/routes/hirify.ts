/** Hirify: what a reveal gave, the queue of the bot's messages and their "read" marks. */
import fs from 'node:fs';
import path from 'node:path';
import type { Hono } from 'hono';
import { tr } from '../../../shared/i18n.ts';
import { findSession } from '../vacancy-match.ts';
import { audit } from '../audit.ts';
import type { AuditEntry } from '../../../shared/mail.ts';
import { telegramUsername } from '../../../shared/telegram.ts';
import { HIRIFY_BOT, hirifyArrivals, hirifyQueue, markHirifyRead } from '../telegram.ts';
import { HIRIFY_FILE } from '../telegram-send.ts';
import { type Folders, rootDirOf, sessionsDirOf, jsonOr400, brief } from './common.ts';

export function hirifyRoutes(app: Hono) {
  /**
   * What Hirify gave for the analysis (the panel's "Open the original"): its Telegram contacts are linked to the vacancy by
   * themselves (autoTelegram). An analysis the companion does not have yet is skipped: the same reveal again is free.
   */
  app.post('/sessions/:id/hirify', jsonOr400(async (c) => {
    const b = await c.req.json<Folders & { contacts?: unknown }>().catch(() => ({}) as Folders & { contacts?: unknown });
    const contacts = Array.isArray(b.contacts) ? b.contacts.filter((x): x is string => typeof x === 'string' && !!telegramUsername(x)) : [];
    const dir = findSession(sessionsDirOf(b), c.req.param('id')!);
    if (!dir || !contacts.length) return { saved: false };
    fs.writeFileSync(path.join(dir, HIRIFY_FILE), JSON.stringify({ at: new Date().toISOString(), contacts }, null, 2));
    return { saved: true };
  }));

  /** The queue of vacancies: the Hirify bot's messages not read yet (reading only). */
  app.post('/hirify/queue', jsonOr400(async () => brief(hirifyQueue(), 60_000, tr('Telegram отвечает слишком долго.', 'Telegram answers too slowly.'))));

  /** When the bot's vacancies came over the last `days` days (at most 60): only their times; `at` null without Telegram. */
  app.post('/hirify/arrivals', jsonOr400(async (c) => {
    const b = await c.req.json<{ days?: unknown }>().catch(() => ({}) as { days?: unknown });
    const days = Math.min(60, Math.max(1, Math.floor(Number(b.days) || 14)));
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    since.setDate(since.getDate() - days);
    return { at: await brief(hirifyArrivals(since), 60_000, tr('Telegram отвечает слишком долго.', 'Telegram answers too slowly.')) };
  }));

  /** A vacancy of the queue gone through: its message is marked read in the bot's chat, with those before it; audited. */
  app.post('/hirify/read', jsonOr400(async (c) => {
    const b = await c.req.json<Folders & { messageId?: unknown; title?: unknown }>().catch(() => ({}) as Folders & { messageId?: unknown; title?: unknown });
    const messageId = Number(b.messageId);
    if (!Number.isSafeInteger(messageId) || messageId <= 0) throw new Error(tr('Нет сообщения.', 'No message.'));
    const line = (error?: string): AuditEntry => ({ at: new Date().toISOString(), action: 'read', ok: !error, to: `@${HIRIFY_BOT}`, messageId, ...(typeof b.title === 'string' && { chat: b.title.slice(0, 200) }), ...(error && { error }) });
    try {
      await brief(markHirifyRead(messageId), 60_000, tr('Telegram отвечает слишком долго.', 'Telegram answers too slowly.'));
    } catch (e) {
      audit(rootDirOf(b), 'telegram', [line(e instanceof Error ? e.message : String(e))]);
      throw e;
    }
    audit(rootDirOf(b), 'telegram', [line()]);
    return { read: true };
  }));
}
