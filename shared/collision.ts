// A collision of ids (the user's idea, 2026-12-17): a new page has a saved analysis's key, but another text, and after its
// analysis another role (the two models' titles: the user's decision, the model tells the vacancy's title, not the page's
// heading). The new analysis is then kept apart: its address joins nothing (`apart` in its meta), whatever becomes of the
// rule. For the pages to come, the model is asked about the EXISTING record (its own address and text, nothing else:
// CLAUDE.md) where its id is, and the rule it gives is added to the configuration by itself (docs/vacancies.md).
import { type Match, SAME_SIMILARITY, repeatOf } from './match.ts';
import { type UrlIdReply, ownKeyed, ruleOf, ruleProblem, sameScope } from './url-id.ts';
import { type UrlRule, canonicalUrl, firstPart, hostOf, ruleKey, rulePath, sharedAtsHost, userRules } from './urls.ts';

const words = (t: string) => new Set(t.toLowerCase().normalize('NFKC').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1));
/** Two titles of one role: every word of one is in the other ("Project Manager" and "Project Manager IT"; the user's rule,
 * 2026-12-17). */
export function sameTitle(a: string, b: string): boolean {
  const x = words(a);
  const y = words(b);
  const [small, big] = x.size <= y.size ? [x, y] : [y, x];
  return [...small].every((w) => big.has(w));
}

/** A match by the address alone (its text is not the same vacancy's) where the key is not certain (not the code's own, LinkedIn
 * and Gmail, nor on an ATS of many companies): never answered as a repeat; the page is analysed, and the titles tell
 * (collides). */
export const addressOnly = (m: Match, url: string) => m.sameUrl && m.similarity < SAME_SIMILARITY && !ownKeyed(url) && !sharedAtsHost(url);

/** A repeat found by its text on an address that is another analysis's (its text another): that address is another vacancy's
 * too, so the answer gives it as `apart` (no outcome, «Дубль» or folder by it). Pessimistic: no titles asked. */
const repeatApart = (found: Match[], repeat: Match, url: string): string | undefined =>
  !repeat.sameUrl && found.some((m) => addressOnly(m, url)) ? url : undefined;

/** The repeat to answer with among what matchAnalysed found: never one by its address alone (it is analysed, then the titles
 * tell); `matches` without those; `apart` this page when it is another vacancy's address too (repeatApart). */
export function findRepeat(found: Match[], url: string, since?: string) {
  const matches = found.filter((m) => !addressOnly(m, url));
  const repeat = repeatOf(matches, since);
  return { matches, repeat, apart: repeat && repeatApart(found, repeat, url) };
}

/** After the analysis: such a match whose role is another one, by the two models' titles (an unknown one is the same role:
 * the analysis then joins the record, as a repeat would). */
export const collides = (m: Match, title: string, savedTitle: string, url: string) =>
  addressOnly(m, url) && !!words(title).size && !!words(savedTitle).size && !sameTitle(title, savedTitle);

/** This very address made a list, so it joins nothing (only texts do): a collision the model could not settle, or no model.
 * None when the key keeps parameters that tell jobs apart (?id=5): a list over the path would take every job there. */
export function listRule(url: string, note?: string, costUsd: number | null = null): UrlRule | null {
  const u = new URL(url);
  if (!hostOf(url) || canonicalUrl(url).includes('?')) return null;
  return { host: hostOf(url), pathIs: rulePath(u), kind: 'list', ...(note && { note }), collision: { costUsd } };
}

/** The rules with this one first, in place of the one for its scope; null when the user's own rule (not a collision's) has
 * that scope: never replaced by itself. */
export function withCollision(rules: UrlRule[], r: UrlRule): UrlRule[] | null {
  if (rules.some((x) => sameScope(x, r) && !x.collision)) return null;
  return withRule(rules, r);
}

/**
 * The rule that tells the existing record from the pages to come: the model's (the id in a parameter or a path part, or a
 * list), when it is valid on the old page and gives the two other keys; else this very address made a list (listRule; none
 * when its key keeps job parameters). With what the call cost (null: no call: a rule made from a collision already decides
 * the address).
 */
export async function collisionRule(old: { url: string; text: string }, newUrl: string, ask: (url: string, text: string) => Promise<UrlIdReply>): Promise<{ rule: UrlRule | null; costUsd: number | null }> {
  // Asked once a scope: a rule made from a collision for this host and first part, or this very path, stops a second call.
  const n0 = hostOf(newUrl) ? new URL(newUrl) : undefined;
  if (!n0 || userRules(n0.hostname).some((r) => r.collision && (r.first?.toLowerCase() === firstPart(n0) || r.pathIs?.toLowerCase() === rulePath(n0))))
    return { rule: null, costUsd: null };
  const a = await ask(old.url, old.text);
  const r = ruleOf(a, old.url);
  const [o, n] = [new URL(old.url), new URL(newUrl)];
  const separates = r && !ruleProblem(r, a, old.url) && (r.kind === 'list' ? !canonicalUrl(newUrl).includes('?') : r.kind !== 'job' && ruleKey(r, o) !== ruleKey(r, n));
  return { rule: r && separates ? { ...r, collision: { costUsd: a.costUsd } } : listRule(newUrl, a.why, a.costUsd), costUsd: a.costUsd };
}

/** The rules with this one first, in place of the one for its scope. */
export const withRule = (rules: UrlRule[], r: UrlRule): UrlRule[] => [{ ...r, changedAt: new Date().toISOString() }, ...rules.filter((x) => !sameScope(x, r))];
