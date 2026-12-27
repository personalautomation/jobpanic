/** Hirify: what a reveal gave, the queue of the bot's messages and their "read" marks. */
import type { Hono } from 'hono';
import { tr } from '../../../shared/i18n.ts';
import { findSession } from '../vacancy-match.ts';
import { audit } from '../audit.ts';
import type { AuditEntry } from '../../../shared/mail.ts';
import { HIRIFY_BOT, hirifyArrivals, hirifyQueue, markHirifyRead } from '../telegram.ts';
import { isRevealed, readHirifyFile } from '../telegram-send.ts';
import { setSessionDoc } from '../session-docs.ts';
import { type Folders, type Settings, masterCvDirOf, rootDirOf, sessionsDirOf, jsonOr400, fromTelegram, bodyOf, vacancyById } from './common.ts';
import { applyOnHirify, coverLetter } from '../hirify-apply.ts';
import { PASSED_MAX, type Prepared, messageOfKey, slugOfKey } from '../../../shared/hirify.ts';
import { appTemplate } from '../../../shared/analysis.ts';
import { canonicalUrl } from '../../../shared/urls.ts';
import { aheadStatus, prepareHirify, readDecisions, readPrepared, writeDecisions } from '../hirify-prepare.ts';
import { saveSettings, savedSettings, settingsOrThrow } from '../saved-settings.ts';
import { markShown } from '../sessions.ts';
import { findMatches, savedSessions } from '../vacancy-match.ts';
import { savedResponse } from './analysis.ts';
import { messageOf } from '../../../shared/problems.ts';

/** An entry without what Hirify gave (the texts): what the window polls. `revealed`: its analysis was revealed (hirify.json). */
const brief = ({ read, ...p }: Prepared, sessionsDir: string) => ({
  ...p,
  ...(read?.archived && { archived: true }),
  ...(p.sessionId && isRevealed(sessionsDir, p.sessionId) && { revealed: true }),
});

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

  /**
   * What Hirify's reveal gave for the analysis (the panel's "Open the original", the window's "Apply"): the master copy of
   * it (the user's decision, 2026-12-09; the browser keeps a copy); its Telegram contacts are linked to the vacancy by
   * themselves (autoTelegram). An analysis the companion does not have yet is skipped: the same reveal again is free.
   */
  app.post('/sessions/:id/hirify', jsonOr400(async (c) => {
    const b = await bodyOf<Folders & { contacts?: unknown; links?: unknown; auto?: unknown }>(c);
    const auto = b.auto === true; // the background's reveal (docs/hirify.md): never over the user's
    const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : []);
    const contacts = strings(b.contacts);
    const links = strings(b.links);
    const dir = findSession(sessionsDirOf(b), c.req.param('id')!);
    if (!dir || !(contacts.length || links.length)) return { saved: false };
    if (auto && readHirifyFile(dir)?.auto === false) return { saved: false };
    setSessionDoc(dir, 'hirify.json', { at: new Date().toISOString(), links, contacts, ...(auto && { auto }) });
    return { saved: true };
  }));

  /** The cover letter of an application on Hirify itself, written by the model for the user to edit (hirify-apply.ts). */
  app.post('/sessions/:id/hirify/cover', jsonOr400(async (c) => {
    const b = await bodyOf<Folders>(c);
    // The model of the settings, as the queue prepared ahead uses them.
    const s = settingsOrThrow();
    const dir = findSession(sessionsDirOf(b), c.req.param('id')!);
    if (!dir) throw new Error(tr('Анализ этой вакансии не найден.', 'The analysis of this vacancy was not found.'));
    return coverLetter(s, dir, masterCvDirOf(b), appTemplate(vacancyById(b, c.req.param('id')!).ref?.app, undefined));
  }));

  /** Applies on Hirify with the letter the user read (one of Hirify's allowance); journaled. The extension then marks it sent. */
  app.post('/hirify/apply', jsonOr400(async (c) => {
    const b = await bodyOf<Folders & { slug?: unknown; letter?: unknown; title?: unknown; profileId?: unknown }>(c);
    const str = (v: unknown) => (typeof v === 'string' ? v : '');
    rootDirOf(b); // the database's root
    return applyOnHirify(str(b.slug), str(b.letter), str(b.title), Number(b.profileId ?? NaN));
  }));

  /** What the reveal gave for the analysis, kept here; null when it was not revealed (or the companion did not get it). */
  app.post('/sessions/:id/hirify/read', jsonOr400(async (c) => {
    const dir = findSession(sessionsDirOf(await bodyOf<Folders>(c)), c.req.param('id')!);
    const f = dir ? readHirifyFile(dir) : null;
    return { revealed: f && !f.auto ? { links: f.links, contacts: f.contacts } : null }; // the background's is the browser's to show
  }));

  /** The queue's state: what is prepared (without the texts), the decisions not yet marked read, the item the window shows. */
  app.post('/hirify/prepared', jsonOr400(async (c) => {
    const b = await bodyOf<Folders>(c);
    rootDirOf(b); // the database's root
    const prepared = readPrepared();
    return { prepared: Object.fromEntries(Object.entries(prepared).map(([k, p]) => [k, brief(p, sessionsDirOf(b))])), ...readDecisions(), ready: !!savedSettings() };
  }));

  /** The queue prepared ahead, for the settings page: what is ready, on its way, failed. */
  app.post('/hirify/status', jsonOr400(async () => aheadStatus()));

  /** The window shows this item: it and the next ones are prepared (`force`: analysed again, ↻). */
  app.post('/hirify/prepare', jsonOr400(async (c) => {
    const b = await bodyOf<Folders & { key?: unknown; force?: unknown }>(c);
    if (typeof b.key !== 'string' || !b.key) throw new Error(tr('Нет вакансии.', 'No vacancy.'));
    void prepareHirify(b.key, b.force === true);
    return {};
  }));

  /**
   * One item whole: what Hirify gave, and its analysis as the panel shows it. One made ahead for this very page is no
   * repeat of itself (shown as new: no "Duplicate" suggested); `ahead` says it was made so.
   */
  app.post('/hirify/item', jsonOr400(async (c) => {
    const b = await bodyOf<Settings & { key?: unknown }>(c);
    rootDirOf(b); // the database's root
    const p = typeof b.key === 'string' ? readPrepared()[b.key] : undefined;
    if (!p) return { prepared: null };
    if (p.status !== 'done' || !p.sessionId || !p.read) return { prepared: p };
    const sessionsDir = sessionsDirOf(b);
    const r = await savedResponse(sessionsDir, p.sessionId, b, p.read.page, findMatches(sessionsDir, p.read.page));
    const own = savedSessions(sessionsDir).find((x) => x.id === p.sessionId);
    const ahead = !!own?.ahead && !!own.url && canonicalUrl(own.url) === canonicalUrl(p.read.page.url);
    return { prepared: p, ahead, result: ahead ? { ...r, cached: false, cachedAt: undefined, cachedBy: undefined } : r };
  }));

  /** Shown to the user (the Hirify window): one made ahead comes to the dashboard (shown.json in its folder, the first time). */
  app.post('/sessions/:id/shown', jsonOr400(async (c) => {
    const b = await bodyOf<Folders>(c);
    const dir = findSession(sessionsDirOf(b), c.req.param('id')!);
    if (!dir) throw new Error(tr('Сессия не найдена.', 'Session not found.'));
    return { shownAt: markShown(dir) };
  }));

  /** Items read in the window (`keys`), kept until their message is marked read (`/hirify/read`). */
  app.post('/hirify/seen', jsonOr400(async (c) => {
    const b = await bodyOf<Folders & { keys?: unknown }>(c);
    const keys = Array.isArray(b.keys) ? b.keys.filter((k): k is string => typeof k === 'string') : [];
    rootDirOf(b); // the database's root
    const now = readDecisions();
    const passed = [...new Set([...(now.passed ?? []), ...keys.map(slugOfKey)])].slice(-PASSED_MAX);
    writeDecisions({ ...now, seen: [...new Set([...now.seen, ...keys])], passed });
    return {};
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
    rootDirOf(b); // before Telegram: a refused root changes nothing there, unaudited
    try {
      await fromTelegram(markHirifyRead(messageId));
    } catch (e) {
      audit('telegram', [line(messageOf(e))]);
      throw e;
    }
    audit('telegram', [line()]);
    // Read in Telegram now: "read in the window" is done with for those messages (a letter has none: kept).
    const now = readDecisions();
    writeDecisions({ ...now, seen: now.seen.filter((k) => !messageOfKey(k) || messageOfKey(k) > messageId) });
    return { read: true };
  }));
}
