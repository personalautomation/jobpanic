import path from 'node:path';
import { type Analysed, type Match, matchAddress, matchAnalysed } from '../../shared/match.ts';
import { canonicalUrl, vacancyKey } from '../../shared/urls.ts';
import { store } from './store.ts';
import { metaOf, sessionTextOf } from './session-docs.ts';
import type { SessionMeta } from './sessions.ts';

/** The text of an analysis (and of an application added by hand): its «## Описание» is what the readers split on. */
export const vacancyMd = (v: { title: string; company: string; url: string; source: string; header: string; description: string }) =>
  `# ${v.title}\n\n${v.company}\n\nURL: ${v.url}\nИсточник текста: ${v.source}\n\n## Шапка\n\n${v.header}\n\n## Описание\n\n${v.description}\n`;

/** Address, page header and description of a saved text (all of it is the description without the heading). */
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

/** Description part of a saved text: what repeats are compared by. */
export const savedDescription = (md: string) => parseVacancyMd(md).description;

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
      // Another role on a saved analysis's address (a collision of ids): its address finds and joins nothing, only its text.
      ...(meta.apart && { apart: true }),
      sourceOf: meta.sourceOf,
      clientId: meta.clientId,
      ...(meta.ahead === true && { ahead: true }),
      ...(typeof meta.prompt === 'string' && { prompt: meta.prompt }),
      url: canonicalUrl(meta.url),
      createdAt: meta.createdAt,
      description: ok ? savedDescription(sessionTextOf(dir) ?? '') : '', // no text: compared with nothing
    };
    cache.set(dir, s);
  }
  return s;
}


/** Every saved analysis, failed ones too. `sessionsDir`: where their folders are. */
export const savedSessions = (sessionsDir: string): SavedSession[] =>
  (store().prepare("SELECT session_id FROM session_doc WHERE name = 'meta.json' ORDER BY session_id").all() as { session_id: string }[]).map(({ session_id: id }) => {
    const dir = path.join(sessionsDir, id);
    return cache.get(dir) ?? savedSession(metaOf(dir), dir); // a meta is parsed once
  });

/**
 * The session's folder, by its id or the extension's; null when it was deleted. The extension sends what belongs
 * to an analysis only after the analysis itself, so an id not found here was deleted too.
 */
export function findSession(sessionsDir: string, id: string): string | null {
  const own = store()
    .prepare("SELECT session_id FROM session_doc WHERE name = 'meta.json' AND (session_id = ? OR json_extract(body, '$.clientId') = ?) ORDER BY session_id = ? DESC, session_id LIMIT 1")
    .get(id, id, id) as { session_id: string } | undefined;
  return own ? path.join(sessionsDir, own.session_id) : null;
}

/**
 * Every analysis of the vacancy of these: of the same addresses, and linked (an original posting and its aggregator
 * page), in any number of steps. So two ads with one confirmed original are one vacancy even when their texts differ
 * (the user's decision: the application goes to the same page). `ids` has the deleted ones that are still named too. Texts are not compared (slow).
 */
export function vacancyGroup(sessionsDir: string, ids: string[]): { sessions: SavedSession[]; ids: string[] } {
  const keyOf = new Map<string, string>(); // a key costs regular expressions: once an address
  const key = (url: string) => keyOf.get(url) ?? keyOf.set(url, vacancyKey(url)).get(url)!;
  // A list's address joins none; by the rules in effect, from the address as captured.
  const keysOf = (s: SavedSession) => [s.id, s.sourceOf, matchAddress(s) && key(matchAddress(s))].filter((k) => !!k) as string[];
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

/** Earlier successful analyses of this vacancy or similar ones, best first. The page of an analysis kept apart (`excludeId`'s,
 * a collision of ids) matches by its text only. */
export function findMatches(sessionsDir: string, page: { url: string; description: string; apart?: boolean }, excludeId?: string): Match[] {
  const all = savedSessions(sessionsDir);
  const apart = page.apart || !!all.find((s) => s.id === excludeId)?.apart;
  return matchAnalysed(all.filter((s) => s.ok && s.id !== excludeId), { ...page, apart });
}
