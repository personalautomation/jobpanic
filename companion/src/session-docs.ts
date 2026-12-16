// An analysis's state in the database (the user's decision, 2026-12-16), each under the name its file had in the session's
// folder: meta.json (its row marks a saved session, written last), source.json and source-web.json (the original posting
// found), shown.json (when one made ahead was shown), hirify.json (what Hirify's reveal gave), form-prep.json (the form
// prepared ahead). What the model got and gave stays in the folder as files, for a chat in Claude (docs/storage.md).
import fs from 'node:fs';
import path from 'node:path';
import { readInAll, store, write } from './store.ts';
import type { SessionMeta } from './sessions.ts';
import { setSessionText } from './vacancy-match.ts';

export const SESSION_DOCS = ['meta.json', 'source.json', 'source-web.json', 'shown.json', 'hirify.json', 'form-prep.json'] as const;
export type SessionDoc = (typeof SESSION_DOCS)[number];

/** Of the analysis in `dir` (its id is the folder's name); undefined when it has none. */
export function sessionDoc<T>(dir: string, name: SessionDoc): T | undefined {
  const row = store().prepare('SELECT body FROM session_doc WHERE session_id = ? AND name = ?').get(path.basename(dir), name) as { body: string } | undefined;
  return row ? (JSON.parse(row.body) as T) : undefined;
}

export const setSessionDoc = (dir: string, name: SessionDoc, value: unknown) =>
  write(() => store().prepare('INSERT INTO session_doc (session_id, name, body) VALUES (?, ?, ?) ON CONFLICT(session_id, name) DO UPDATE SET body = excluded.body').run(path.basename(dir), name, JSON.stringify(value)));

/** The meta of the analysis in `dir`; throws as a missing file did when it is not a saved one. */
export function metaOf(dir: string): SessionMeta {
  const meta = sessionDoc<SessionMeta>(dir, 'meta.json');
  if (!meta) throw Object.assign(new Error(`${path.basename(dir)}: not a saved analysis`), { code: 'ENOENT' });
  return { ...meta, id: path.basename(dir) };
}

/** Every saved analysis's meta, oldest first; its id is its folder's name. */
export const allMetas = (): SessionMeta[] =>
  (store().prepare("SELECT session_id, body FROM session_doc WHERE name = 'meta.json' ORDER BY session_id").all() as { session_id: string; body: string }[]).map((r) => ({ ...(JSON.parse(r.body) as SessionMeta), id: r.session_id }));

/** Forgotten (its folder moved to deleted\ by a removal). */
export const forgetSession = (dir: string) =>
  write(() => {
    store().prepare('DELETE FROM session_doc WHERE session_id = ?').run(path.basename(dir));
    store().prepare('DELETE FROM session_text WHERE session_id = ?').run(path.basename(dir));
  });

/**
 * At the start, once: the files of every session folder read in and removed (vacancy.md into session_text), in one pass
 * (the disk is slow). meta.json goes last, so a session whose other files could not be read is not taken for a whole one.
 */
export function importSessionDocs(sessionsDir: string): void {
  let ids: string[];
  try {
    ids = fs.readdirSync(sessionsDir);
  } catch {
    return; // none yet
  }
  const wanted = new Set<string>([...SESSION_DOCS, 'vacancy.md']);
  const files = ids.flatMap((id) => {
    try {
      return fs.readdirSync(path.join(sessionsDir, id)).filter((n) => wanted.has(n)).map((n) => path.join(sessionsDir, id, n));
    } catch {
      return []; // not a folder
    }
  });
  const last = (f: string) => (path.basename(f) === 'meta.json' ? 1 : 0);
  readInAll(files.sort((a, b) => last(a) - last(b)), (file, text) =>
    path.basename(file) === 'vacancy.md' ? setSessionText(path.dirname(file), text) : setSessionDoc(path.dirname(file), path.basename(file) as SessionDoc, JSON.parse(text)),
  );
}
