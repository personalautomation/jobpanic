// An analysis's state in the database (the user's decision, 2026-12-16), each under the name its file had in the session's
// folder: meta.json (its row marks a saved session, written last), source.json and source-web.json (the original posting
// found), shown.json (when one made ahead was shown), hirify.json (what Hirify's reveal gave). What the model got and gave stays in the folder as files, for a chat in Claude (docs/storage.md).
import fs from 'node:fs';
import path from 'node:path';
import { put, store, write } from './store.ts';
import type { SessionMeta } from './sessions.ts';
import { tr } from '../../shared/i18n.ts';

const SESSION_DOCS = ['meta.json', 'source.json', 'source-web.json', 'shown.json', 'hirify.json'] as const;
export type SessionDoc = (typeof SESSION_DOCS)[number];

/** Of the analysis in `dir` (its id is the folder's name); undefined when it has none. */
export function sessionDoc<T>(dir: string, name: SessionDoc): T | undefined {
  const row = store().prepare('SELECT body FROM session_doc WHERE session_id = ? AND name = ?').get(path.basename(dir), name) as { body: string } | undefined;
  return row ? (JSON.parse(row.body) as T) : undefined;
}

export const setSessionDoc = (dir: string, name: SessionDoc, value: unknown) =>
  put('session_doc', { session_id: path.basename(dir), name, body: JSON.stringify(value) }, 2);

/** The text of the analysis in `dir` (its vacancy as captured: «## Описание» is what the readers split on), null when it has none. */
export const sessionTextOf = (dir: string) =>
  (store().prepare('SELECT text FROM session_text WHERE session_id = ?').get(path.basename(dir)) as { text: string } | undefined)?.text ?? null;

/** The same; throws when it has none. */
export function sessionText(dir: string): string {
  const text = sessionTextOf(dir);
  if (text === null) throw new Error(`${path.basename(dir)}: ${tr('нет текста вакансии', 'no text of the vacancy')}`);
  return text;
}

export const setSessionText = (dir: string, text: string) => put('session_text', { session_id: path.basename(dir), text });

/** The meta of the analysis in `dir`; throws as a missing file did when it is not a saved one. */
export function metaOf(dir: string): SessionMeta {
  const meta = sessionDoc<SessionMeta>(dir, 'meta.json');
  if (!meta) throw Object.assign(new Error(`${path.basename(dir)}: ${tr('это не сохранённый анализ', 'not a saved analysis')}`), { code: 'ENOENT' });
  return { ...meta, id: path.basename(dir) };
}

/** Every saved analysis's meta, oldest first; its id is its folder's name. */
export const allMetas = (): SessionMeta[] =>
  (store().prepare("SELECT session_id, body FROM session_doc WHERE name = 'meta.json' ORDER BY session_id").all() as { session_id: string; body: string }[]).map((r) => ({ ...(JSON.parse(r.body) as SessionMeta), id: r.session_id }));

/** Forgotten (its folder moved to deleted\ by a removal, or deleted by hand: `syncSessions`). */
export const forgetSession = (dir: string) =>
  write(() => {
    store().prepare('DELETE FROM session_doc WHERE session_id = ?').run(path.basename(dir));
    store().prepare('DELETE FROM session_text WHERE session_id = ?').run(path.basename(dir));
  });

const saved = () => new Set((store().prepare("SELECT session_id FROM session_doc WHERE name = 'meta.json'").all() as { session_id: string }[]).map((r) => r.session_id));

/**
 * At each start, by one listing of the sessions folder (the disk is slow): an analysis whose folder was deleted by hand is
 * forgotten (CLAUDE.md: deleted from the log = analysed again). A listing that fails changes nothing; nor does an empty
 * one while rows exist (a wrong folder).
 */
export function syncSessions(sessionsDir: string): { refused: number } {
  let ids: string[];
  try {
    ids = fs.readdirSync(sessionsDir);
  } catch {
    return { refused: 0 }; // not there (yet): never a deletion
  }
  const rows = saved();
  const here = new Set(ids);
  let gone = [...rows].filter((id) => !here.has(id));
  // Many at once is another folder (a sessions folder changed in the settings), not folders deleted by hand: none forgotten.
  // More than 10, or more than a tenth of them (one alone always goes: a small database deletes too).
  const refused = gone.length > 10 || (gone.length > 1 && gone.length > rows.size / 10) ? gone.length : 0;
  if (refused) {
    console.warn(`${refused} analyses not in ${sessionsDir}: not forgotten (too many at once)`);
    gone = [];
  }
  if (ids.length && gone.length) write(() => gone.forEach((id) => forgetSession(id))); // one transaction: a deletion each took seconds
  return { refused };
}

