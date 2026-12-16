import path from 'node:path';
import { type Analysed, type Match, matchAnalysed } from '../../shared/match.ts';
import { tr } from '../../shared/i18n.ts';
import { canonicalUrl } from '../../shared/urls.ts';
import { store, write } from './store.ts';
import { allMetas } from './session-docs.ts';
import type { SessionMeta } from './sessions.ts';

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
// `syncSessions`), by its id. A chat in Claude reads the same text in prompt-user.md.

/** The text of the analysis in `dir`; throws as a missing file does when it has none. */
export function sessionText(dir: string): string {
  const row = store().prepare('SELECT text FROM session_text WHERE session_id = ?').get(path.basename(dir)) as { text: string } | undefined;
  if (!row) throw Object.assign(new Error(`${path.basename(dir)}: ${tr('нет текста вакансии', 'no text of the vacancy')}`), { code: 'ENOENT' }); // as a missing file did
  return row.text;
}

export const setSessionText = (dir: string, text: string) =>
  write(() => store().prepare('INSERT INTO session_text (session_id, text) VALUES (?, ?) ON CONFLICT(session_id) DO UPDATE SET text = excluded.text').run(path.basename(dir), text));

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

// The saved analyses, from their meta (session-docs.ts): never changed once saved, so each is kept in memory by its folder
// (the description is parsed once).
const cache = new Map<string, SavedSession>();
const textOf = (dir: string) => {
  try {
    return sessionText(dir);
  } catch {
    return ''; // not read in: compared with nothing
  }
};
function savedSession(meta: SessionMeta, dir: string): SavedSession {
  let s = cache.get(dir);
  if (!s) {
    const ok = meta.status === 'ok';
    s = {
      id: meta.id,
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
      description: ok ? savedDescription(textOf(dir)) : '',
    };
    cache.set(dir, s);
  }
  return s;
}

/** Whether the file is not there (as opposed to one that cannot be read now). */
export const isMissing = (e: unknown) => ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '');

/** Every saved analysis, failed ones too. `sessionsDir`: where their folders are. */
export const savedSessions = (sessionsDir: string): SavedSession[] =>
  allMetas().map((m) => savedSession(m, path.join(sessionsDir, m.id)));

/**
 * The session's folder, by its id or the extension's; null when it was deleted. The extension sends what belongs
 * to an analysis only after the analysis itself, so an id not found here was deleted too.
 */
export function findSession(sessionsDir: string, id: string): string | null {
  const own = savedSessions(sessionsDir).find((s) => s.id === id || s.clientId === id)?.id;
  return own ? path.join(sessionsDir, own) : null;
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
