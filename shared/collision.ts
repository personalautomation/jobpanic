// A collision of ids (the user's idea, 2026-12-17): a new page has a saved analysis's key, but another role and another
// text. The address then does not tell the two apart: the model is asked about the EXISTING record (its own address and
// text, nothing else: CLAUDE.md) where its id is, the rule it gives is added to the configuration by itself, and the new
// page is analysed anew, never answered with the old one's analysis (docs/vacancies.md).
import { type Match, SAME_SIMILARITY } from './match.ts';
import { type UrlIdReply, ownKeyed, ruleOf, ruleProblem, sameScope } from './url-id.ts';
import { type UrlRule, hostOf, ownRule, ruleKey, rulePath, sharedAtsHost } from './urls.ts';

const words = (t: string) => new Set(t.toLowerCase().normalize('NFKC').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1));
/** Two titles of one role: every word of one is in the other ("Project Manager" and "Project Manager IT"; the user's rule,
 * 2026-12-17). An unknown one is not the same (the text decides). */
export function sameTitle(a: string, b: string): boolean {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return false;
  const [small, big] = x.size <= y.size ? [x, y] : [y, x];
  return [...small].every((w) => big.has(w));
}

/** A repeat found by its address alone (its text is not the same vacancy's) whose role is another one. */
export const collides = (m: Match, title: string, savedTitle: string) => m.sameUrl && m.similarity < SAME_SIMILARITY && !sameTitle(title, savedTitle);

/**
 * The rule that tells the existing record from the new page: the model's (the id in a parameter or a path part, or a list),
 * when it is valid on the old page and gives the two other keys; else this very address made a list (it does not change
 * from one vacancy to another: it joins nothing, only texts do). Null where no rule may be (LinkedIn, Gmail, an ATS of many
 * companies): the new page is analysed anew all the same.
 */
export async function collisionRule(old: { url: string; text: string }, newUrl: string, ask: (url: string, text: string) => Promise<UrlIdReply>): Promise<UrlRule | null> {
  // Asked once: a rule made from a collision already decides this address (an older record keeps the key it was saved with).
  if (ownKeyed(newUrl) || sharedAtsHost(newUrl) || !hostOf(newUrl) || ownRule(new URL(newUrl))?.collision) return null;
  const a = await ask(old.url, old.text);
  const collision = { costUsd: a.costUsd };
  const r = ruleOf(a, old.url);
  const [o, n] = [new URL(old.url), new URL(newUrl)];
  if (r && !ruleProblem(r, a, old.url) && (r.kind === 'list' || ((r.kind === 'idParam' || r.kind === 'idPath') && ruleKey(r, o) !== ruleKey(r, n))))
    return { ...r, collision };
  return { host: hostOf(newUrl), pathIs: rulePath(n), kind: 'list', note: a.why, collision };
}

/** The rules with this one first, in place of the one for its scope. */
export const withRule = (rules: UrlRule[], r: UrlRule): UrlRule[] => [{ ...r, changedAt: new Date().toISOString() }, ...rules.filter((x) => !sameScope(x, r))];
