// A collision of ids (the user's idea, 2026-12-17): a new page has a saved analysis's key, but another text, and after its
// analysis another role (the two models' titles: the user's decision, the model tells the vacancy's title, not the page's
// heading). The address then does not tell the two apart: the model is asked about the EXISTING record (its own address and
// text, nothing else: CLAUDE.md) where its id is, the rule it gives is added to the configuration by itself, and the new
// analysis is kept apart, never joined by the shared key (docs/vacancies.md).
import { type Match, SAME_SIMILARITY } from './match.ts';
import { type UrlIdReply, ownKeyed, ruleOf, ruleProblem, sameScope } from './url-id.ts';
import { type UrlRule, canonicalUrl, hostOf, ownRule, ruleKey, rulePath, sharedAtsHost } from './urls.ts';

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
 * The rule that tells the existing record from the new page: the model's (the id in a parameter or a path part, or a list),
 * when it is valid on the old page and gives the two other keys; 'repeat' when it gives them the same one (the record's id is
 * the shared one: the new analysis is of the same vacancy, it joins); else this very address made a list (listRule). Null:
 * no rule (asked before, or the address keeps job parameters).
 */
export async function collisionRule(old: { url: string; text: string }, newUrl: string, ask: (url: string, text: string) => Promise<UrlIdReply>): Promise<UrlRule | 'repeat' | null> {
  // Asked once: a rule made from a collision already decides this address (an older record keeps the key it was saved with).
  if (!hostOf(newUrl) || ownRule(new URL(newUrl))?.collision) return null;
  const a = await ask(old.url, old.text);
  const r = ruleOf(a, old.url);
  if (r && !ruleProblem(r, a, old.url)) {
    const [o, n] = [new URL(old.url), new URL(newUrl)];
    if (r.kind === 'idParam' || r.kind === 'idPath') return ruleKey(r, o) === ruleKey(r, n) ? 'repeat' : { ...r, collision: { costUsd: a.costUsd } };
    if (r.kind === 'list') return canonicalUrl(newUrl).includes('?') ? null : { ...r, collision: { costUsd: a.costUsd } };
  }
  return listRule(newUrl, a.why, a.costUsd);
}

/** The rules with this one first, in place of the one for its scope. */
export const withRule = (rules: UrlRule[], r: UrlRule): UrlRule[] => [{ ...r, changedAt: new Date().toISOString() }, ...rules.filter((x) => !sameScope(x, r))];
