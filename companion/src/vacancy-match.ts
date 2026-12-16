import fs from 'node:fs';
import path from 'node:path';
import { type Analysed, type Match, matchAnalysed } from '../../shared/match.ts';
import { tr } from '../../shared/i18n.ts';
import { canonicalUrl } from '../../shared/urls.ts';
import { readInAll, store, write } from './store.ts';

/** vacancy.md of an analysis (and of an application added by hand): its «## Описание» is what the readers split on. */
export const vacancyMd = (v: { title: string; company: string; url: string; source: string; header: string; description: string }) =>
  `# ${v.title}\n\n${v.company}\n\nURL: ${v.url}\nИсточник текста: ${v.source}\n\n## Шапка\n\n${v.header}\n\n## Описание\n\n${v.description}\n`;

/** Address, page header and description of a saved vacancy.md (all of it is the description without the heading). */
export function parseVacancyMd(md: string): { url: string; header: string; description: string } {
  // Line breaks around: the heading is found also first or last in the file.
  const text = `\n${md.replace(/\r\n/g, '\n')}\n`;
  const at = text.indexOf('\n## Описание\n');
  const top = at < 0 ? '' : text.slice(0, at);
  return {
    url: top.match(/^URL: (.*)$/m)?.[1].trim() ?? '',
    header: top.split('\n## Шапка\n')[1]?.trim() ?? '',
    description: (at < 0 ? text : text.slice(at + '\n## Описание\n'.length)).trim(),
  };
}

/** Description part of a saved vacancy.md: what repeats are compared by. */
export const savedDescription = (md: string) => parseVacancyMd(md).description;

// An analysis's text (its vacancy.md before the database: `session_text`, store.ts, read in at the start by
// `importSessionTexts`), by its id. A chat in Claude reads the same text in prompt-user.md.
const SESSION_TEXT = 'vacancy.md';

/** The text of the analysis in `dir`; throws as a missing file does when it has none. */
export function sessionText(dir: string): string {
  const row = store().prepare('SELECT text FROM session_text WHERE session_id = ?').get(path.basename(dir)) as { text: string } | undefined;
  if (!row) throw Object.assign(new Error(`${path.basename(dir)}: no text`), { code: 'ENOENT' }); // as a missing file did
  return row.text;
}

export const setSessionText = (dir: string, text: string) =>
  write(() => store().prepare('INSERT INTO session_text (session_id, text) VALUES (?, ?) ON CONFLICT(session_id) DO UPDATE SET text = excluded.text').run(path.basename(dir), text));

/** At the start: every analysis's vacancy.md read in and removed (one pass over the folders: the disk is slow). */
export function importSessionTexts(sessionsDir: string): void {
  let ids: string[];
  try {
    ids = fs.readdirSync(sessionsDir);
  } catch {
    return; // none yet
  }
  readInAll(ids.map((id) => path.join(sessionsDir, id, SESSION_TEXT)), (file, text) => setSessionText(path.dirname(file), text));
}

interface SavedSession extends Analysed {
  ok: boolean;
  title: string;
  company: string;
  /** As captured (`url` is only a key). */
  address: string;
  /** The aggregator page's analysis this original posting was found from. */
  sourceOf?: string;
  /** Made ahead for the Hirify queue (meta.json, hirify-prepare.ts), and the fingerprint of its prompt. */
  ahead?: boolean;
  prompt?: string;
}

// The sessions are on the Windows disk (/mnt/c), about 4 ms per file from WSL: reading them all took
// 10 ms per session, twice per analysis, and 5 s at the first search after a start. meta.json and vacancy.md never change
// once saved, so what is read of them is kept, by path: in memory and in the database (`session_cache`, store.ts: a
// cache, never the master copy; the first search after a start reads it, not the disk). The folder is listed every time,
// so new and deleted sessions are seen. A hand edit of these two files is not seen: empty the table (docs/storage.md).
const cache = new Map<string, SavedSession>();

/** Throws when the session cannot be read (not remembered: it may be read the next time). */
function savedSession(sessionsDir: string, id: string): SavedSession {
  const dir = path.join(sessionsDir, id);
  let s = cache.get(dir);
  if (!s) {
    const row = store().prepare('SELECT body FROM session_cache WHERE dir = ?').get(dir) as { body: string } | undefined;
    if (row) cache.set(dir, (s = JSON.parse(row.body) as SavedSession));
  }
  if (!s) {
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'));
    const ok = meta.status === 'ok';
    s = {
      id,
      ok,
      title: meta.title ?? '',
      company: meta.company ?? '',
      address: meta.url ?? '',
      sourceOf: meta.sourceOf,
      clientId: meta.clientId,
      ...(meta.ahead === true && { ahead: true }),
      ...(typeof meta.prompt === 'string' && { prompt: meta.prompt }),
      url: canonicalUrl(meta.url),
      createdAt: meta.createdAt,
      description: ok ? savedDescription(sessionText(dir)) : '',
    };
    cache.set(dir, s);
    write(() => store().prepare('INSERT OR REPLACE INTO session_cache (dir, body) VALUES (?, ?)').run(dir, JSON.stringify(s)));
  }
  return s;
}

/** Whether the file is not there (as opposed to one that cannot be read now). */
export const isMissing = (e: unknown) => ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '');

/**
 * Every session, failed ones too, and the ids of those that could not be read now. A folder without meta.json is
 * neither: it was not saved to the end.
 */
export function scanSessions(sessionsDir: string): { saved: SavedSession[]; unreadable: string[] } {
  const saved: SavedSession[] = [];
  const unreadable: string[] = [];
  if (!fs.existsSync(sessionsDir)) return { saved, unreadable };
  for (const id of fs.readdirSync(sessionsDir))
    try {
      saved.push(savedSession(sessionsDir, id));
    } catch (e) {
      if (!isMissing(e) || fs.existsSync(path.join(sessionsDir, id, 'meta.json'))) unreadable.push(id);
    }
  return { saved, unreadable };
}

export const savedSessions = (sessionsDir: string) => scanSessions(sessionsDir).saved;

/** What was not found may be in what could not be read now: then it must not count as deleted. */
export function mustBeComplete(unreadable: string[]): void {
  if (unreadable.length) throw new Error(tr(`Не удалось прочитать: ${unreadable.join(', ')}. Попробуйте позже.`, `Could not read: ${unreadable.join(', ')}. Try again later.`));
}

/**
 * The session's folder, by its id or the extension's; null when it was deleted. The extension sends what belongs
 * to an analysis only after the analysis itself, so an id not found here was deleted too. Throws when a session
 * could not be read: it may be that one.
 */
export function findSession(sessionsDir: string, id: string): string | null {
  const { saved, unreadable } = scanSessions(sessionsDir);
  const own = saved.find((s) => s.id === id || s.clientId === id)?.id ?? unreadable.find((x) => x === id);
  if (own) return path.join(sessionsDir, own);
  mustBeComplete(unreadable);
  return null;
}

/**
 * Every analysis of the vacancy of these: of the same addresses, and linked (an original posting and its aggregator
 * page), in any number of steps. So two ads with one confirmed original are one vacancy even when their texts differ
 * (the user's decision: the application goes to the same page). `ids` has the deleted ones that are still named too. Texts are not compared (slow).
 */
export function vacancyGroup(sessionsDir: string, ids: string[]): { sessions: SavedSession[]; ids: string[] } {
  const keysOf = (s: SavedSession) => [s.id, s.sourceOf, canonicalUrl(s.url)].filter((k) => !!k) as string[];
  const keys = new Set(ids);
  const sessions: SavedSession[] = [];
  let left = savedSessions(sessionsDir).filter((s) => s.ok);
  for (let found = left; found.length; ) {
    found = left.filter((s) => keysOf(s).some((k) => keys.has(k)));
    found.flatMap(keysOf).forEach((k) => keys.add(k));
    sessions.push(...found);
    left = left.filter((s) => !found.includes(s));
  }
  return { sessions, ids: [...keys] }; // the addresses among them are no session's id
}

/** Earlier successful analyses of this vacancy or similar ones, best first. */
export function findMatches(sessionsDir: string, page: { url: string; description: string }, excludeId?: string): Match[] {
  return matchAnalysed(savedSessions(sessionsDir).filter((s) => s.ok && s.id !== excludeId), page);
}
