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
import { type Folders, type Settings, rootDirOf, sessionsDirOf, jsonOr400, fromTelegram, bodyOf } from './common.ts';
import type { Decisions, Prepared } from '../../../shared/hirify.ts';
import { unseenOf } from '../../../shared/hirify.ts';
import { prepareHirify, readDecisions, readPrepared, requeue, writeDecisions } from '../hirify-prepare.ts';
import { saveSettings, savedSettings } from '../saved-settings.ts';
import { findMatches } from '../vacancy-match.ts';
import { savedResponse } from './analysis.ts';

/** An entry without what Hirify gave (the texts): what the window polls. */
const brief = ({ read, ...p }: Prepared) => ({ ...p, ...(read?.archived && { archived: true }) });

export function hirifyRoutes(app: Hono) {
  /**
   * The extension's settings, kept here for the work the companion does by itself (the Hirify queue prepared ahead): the
   * analysis's settings and the Hirify key (the user's decision, 2026-12-09). Sent on every sync and when they are saved.
   */
  app.post('/settings', jsonOr400(async (c) => {
    const b = await bodyOf<{ settings?: unknown }>(c);
    const saved = saveSettings(b.settings);
    if (saved) void prepareHirify();
    return { saved: !!saved };
  }));

  /** The queue's state: what is prepared (without the texts), the decisions not yet marked read, the items shown, and the analyses made ahead not shown. */
  app.post('/hirify/prepared', jsonOr400(async (c) => {
    const rootDir = rootDirOf(await bodyOf<Folders>(c));
    const prepared = readPrepared(rootDir);
    const decisions = readDecisions(rootDir);
    return { prepared: Object.fromEntries(Object.entries(prepared).map(([k, p]) => [k, brief(p)])), ...decisions, unseen: unseenOf(prepared, decisions.seen), ready: !!savedSettings() };
  }));

  /** The window shows this item: prepared next (`force`: analysed again, ↻). */
  app.post('/hirify/prepare', jsonOr400(async (c) => {
    const b = await bodyOf<Folders & { key?: unknown; force?: unknown }>(c);
    if (typeof b.key !== 'string' || !b.key) throw new Error(tr('Нет вакансии.', 'No vacancy.'));
    if (b.force === true) requeue(rootDirOf(b), b.key);
    void prepareHirify(b.key, b.force === true);
    const p = readPrepared(rootDirOf(b))[b.key];
    return { prepared: p ? brief(p) : null };
  }));

  /** One item whole: what Hirify gave, and its analysis as the panel shows it (as a repeat: the window shows one made here as new). */
  app.post('/hirify/item', jsonOr400(async (c) => {
    const b = await bodyOf<Settings & { key?: unknown }>(c);
    const p = typeof b.key === 'string' ? readPrepared(rootDirOf(b))[b.key] : undefined;
    if (!p) return { prepared: null };
    if (p.status !== 'done' || !p.sessionId || !p.read) return { prepared: p };
    const sessionsDir = sessionsDirOf(b);
    return { prepared: p, result: await savedResponse(sessionsDir, p.sessionId, b, p.read.page, findMatches(sessionsDir, p.read.page)) };
  }));

  /** What the user did in the window: its decisions not yet marked read in Telegram, and the items shown. */
  app.post('/hirify/decisions', jsonOr400(async (c) => readDecisions(rootDirOf(await bodyOf<Folders>(c)))));

  /** `decided`: the window's decisions now (replaced); `seen`: items shown now (added). */
  app.post('/hirify/decisions/save', jsonOr400(async (c) => {
    const b = await bodyOf<Folders & { decided?: unknown; seen?: unknown }>(c);
    const rootDir = rootDirOf(b);
    const now = readDecisions(rootDir);
    const decided = b.decided && typeof b.decided === 'object' && !Array.isArray(b.decided) ? (b.decided as Decisions) : now.decided;
    const seen = [...new Set([...now.seen, ...(Array.isArray(b.seen) ? b.seen.filter((x): x is string => typeof x === 'string') : [])])];
    writeDecisions(rootDir, { decided, seen });
    return { decided, seen };
  }));

  /**
   * What Hirify gave for the analysis (the panel's "Open the original"): its Telegram contacts are linked to the vacancy by
   * themselves (autoTelegram). An analysis the companion does not have yet is skipped: the same reveal again is free.
   */
  app.post('/sessions/:id/hirify', jsonOr400(async (c) => {
    const b = await bodyOf<Folders & { contacts?: unknown }>(c);
    const contacts = Array.isArray(b.contacts) ? b.contacts.filter((x): x is string => typeof x === 'string' && !!telegramUsername(x)) : [];
    const dir = findSession(sessionsDirOf(b), c.req.param('id')!);
    if (!dir || !contacts.length) return { saved: false };
    fs.writeFileSync(path.join(dir, HIRIFY_FILE), JSON.stringify({ at: new Date().toISOString(), contacts }, null, 2));
    return { saved: true };
  }));

  /** The queue of vacancies: the Hirify bot's messages not read yet (reading only). */
  app.post('/hirify/queue', jsonOr400(async () => fromTelegram(hirifyQueue())));

  /** When the bot's vacancies came over the last `days` days (at most 60): only their times; `at` null without Telegram. */
  app.post('/hirify/arrivals', jsonOr400(async (c) => {
    const b = await bodyOf<{ days?: unknown }>(c);
    const days = Math.min(60, Math.max(1, Math.floor(Number(b.days) || 14)));
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    since.setDate(since.getDate() - days);
    return { at: await fromTelegram(hirifyArrivals(since)) };
  }));

  /** A vacancy of the queue gone through: its message is marked read in the bot's chat, with those before it; audited. */
  app.post('/hirify/read', jsonOr400(async (c) => {
    const b = await bodyOf<Folders & { messageId?: unknown; title?: unknown }>(c);
    const messageId = Number(b.messageId);
    if (!Number.isSafeInteger(messageId) || messageId <= 0) throw new Error(tr('Нет сообщения.', 'No message.'));
    const line = (error?: string): AuditEntry => ({ at: new Date().toISOString(), action: 'read', ok: !error, to: `@${HIRIFY_BOT}`, messageId, ...(typeof b.title === 'string' && { chat: b.title.slice(0, 200) }), ...(error && { error }) });
    try {
      await fromTelegram(markHirifyRead(messageId));
    } catch (e) {
      audit(rootDirOf(b), 'telegram', [line(e instanceof Error ? e.message : String(e))]);
      throw e;
    }
    audit(rootDirOf(b), 'telegram', [line()]);
    return { read: true };
  }));
}
