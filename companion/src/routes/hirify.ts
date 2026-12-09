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
import { canonicalUrl } from '../../../shared/urls.ts';
import { prepareHirify, readDecisions, readPrepared, writeDecisions } from '../hirify-prepare.ts';
import { saveSettings, savedSettings } from '../saved-settings.ts';
import { markShown } from '../sessions.ts';
import { findMatches, savedSessions } from '../vacancy-match.ts';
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

  /** The queue's state: what is prepared (without the texts), the decisions not yet marked read, the item the window shows. */
  app.post('/hirify/prepared', jsonOr400(async (c) => {
    const rootDir = rootDirOf(await bodyOf<Folders>(c));
    const prepared = readPrepared(rootDir);
    return { prepared: Object.fromEntries(Object.entries(prepared).map(([k, p]) => [k, brief(p)])), ...readDecisions(rootDir), ready: !!savedSettings() };
  }));

  /** The window shows this item: it and the next ones are prepared (`force`: analysed again, ↻). */
  app.post('/hirify/prepare', jsonOr400(async (c) => {
    const b = await bodyOf<Folders & { key?: unknown; force?: unknown }>(c);
    if (typeof b.key !== 'string' || !b.key) throw new Error(tr('Нет вакансии.', 'No vacancy.'));
    void prepareHirify(b.key, b.force === true);
    const p = readPrepared(rootDirOf(b))[b.key];
    return { prepared: p ? brief(p) : null };
  }));

  /**
   * One item whole: what Hirify gave, and its analysis as the panel shows it. One made ahead for this very page is no
   * repeat of itself (shown as new: no "Duplicate" suggested); `ahead` says it was made so.
   */
  app.post('/hirify/item', jsonOr400(async (c) => {
    const b = await bodyOf<Settings & { key?: unknown }>(c);
    const p = typeof b.key === 'string' ? readPrepared(rootDirOf(b))[b.key] : undefined;
    if (!p) return { prepared: null };
    if (p.status !== 'done' || !p.sessionId || !p.read) return { prepared: p };
    const sessionsDir = sessionsDirOf(b);
    const r = await savedResponse(sessionsDir, p.sessionId, b, p.read.page, findMatches(sessionsDir, p.read.page));
    const own = savedSessions(sessionsDir).find((x) => x.id === p.sessionId);
    const ahead = !!own?.ahead && own.url === canonicalUrl(p.read.page.url);
    return { prepared: p, ahead, result: ahead ? { ...r, cached: false, cachedAt: undefined, cachedBy: undefined } : r };
  }));

  /** Shown to the user (the Hirify window): one made ahead comes to the dashboard (shown.json in its folder, the first time). */
  app.post('/sessions/:id/shown', jsonOr400(async (c) => {
    const b = await bodyOf<Folders>(c);
    const dir = findSession(sessionsDirOf(b), c.req.param('id')!);
    if (!dir) throw new Error(tr('Сессия не найдена.', 'Session not found.'));
    return { shownAt: markShown(dir) };
  }));

  /** What the user decided in the window, not yet marked read in Telegram. */
  app.post('/hirify/decisions', jsonOr400(async (c) => readDecisions(rootDirOf(await bodyOf<Folders>(c)))));

  /** `decided`: the window's decisions now (replaced). */
  app.post('/hirify/decisions/save', jsonOr400(async (c) => {
    const b = await bodyOf<Folders & { decided?: unknown }>(c);
    const rootDir = rootDirOf(b);
    const now = readDecisions(rootDir);
    const decided = b.decided && typeof b.decided === 'object' && !Array.isArray(b.decided) ? (b.decided as Decisions) : now.decided;
    writeDecisions(rootDir, { ...now, decided });
    return { decided };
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
