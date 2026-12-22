/**
 * Price of the Claude calls behind one analysis, in USD. A guide, not an invoice (the user's decision,
 * 2026-11-25): a repeated source search counting only its last run, or `≈` following the row's provider when a
 * vacancy mixes API and claude -p analyses, or a failed source search (no source-web.json) counting as $0, are
 * left as they are.
 * API: from the usage in the response and the
 * list prices below ($ per 1M tokens; Anthropic first-party, 2026-12). claude -p (subscription): its own
 * total_cost_usd, the API-equivalent estimate (the subscription itself is not charged per call).
 */
interface Price {
  input: number;
  output: number;
  /** Cache read per 1M; default input / 10. Cache write is 1.25 x input (5 min), 2 x (1 hour). */
  cacheRead?: number;
  /** Everything costs `factor` x for prompts over `at` tokens. */
  long?: { at: number; factor: number };
}

// Longest prefix first: "claude-opus-5-5" before "claude-opus-5".
const PRICES: [string, Price][] = [
  ['claude-fable-5-2', { input: 8, output: 40, cacheRead: 0.2 }],
  ['claude-mythos-5-2', { input: 8, output: 40, cacheRead: 0.2 }],
  ['claude-fable-5-1', { input: 10, output: 50 }],
  ['claude-mythos-5-1', { input: 10, output: 50 }],
  ['claude-fable-5', { input: 10, output: 50 }],
  ['claude-opus-5-6', { input: 4, output: 20, cacheRead: 0.2 }],
  ['claude-opus-5-5', { input: 4, output: 20, cacheRead: 0.2 }],
  ['claude-opus-5', { input: 5, output: 25 }],
  // Opus 4.0 (claude-opus-4-2025…) and 4.1 list at $15/$75; 4.5 and later at $5/$25.
  ['claude-opus-4-0', { input: 15, output: 75 }],
  ['claude-opus-4-1', { input: 15, output: 75 }],
  ['claude-opus-4-2025', { input: 15, output: 75 }],
  ['claude-opus-4', { input: 5, output: 25 }],
  ['claude-sonnet-5-6', { input: 2, output: 10, cacheRead: 0.1 }],
  ['claude-sonnet-5-5', { input: 2, output: 10, cacheRead: 0.1 }],
  ['claude-sonnet-5', { input: 2, output: 10 }],
  ['claude-sonnet-4', { input: 3, output: 15 }],
  ['claude-haiku-5-5', { input: 0.1, output: 0.5, long: { at: 100_000, factor: 5 } }],
  ['claude-haiku-4', { input: 1, output: 5 }],
];
const WEB_SEARCH_USD = 0.01;

function priceOf(model: string): Price | null {
  return PRICES.find(([p]) => model.startsWith(p))?.[1] ?? null;
}

interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  /** The part of cache_creation_input_tokens written for an hour (2x input, not 1.25x). */
  cache_creation?: { ephemeral_1h_input_tokens?: number };
  model?: string | null;
}

function usageCost(u: Usage, model: string): number | null {
  const p = priceOf(u.model || model);
  if (!p) return null;
  const input = u.input_tokens ?? 0;
  const write = u.cache_creation_input_tokens ?? 0;
  const hour = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const read = u.cache_read_input_tokens ?? 0;
  const long = p.long && input + write + read > p.long.at ? p.long.factor : 1;
  const usd = input * p.input + (write - hour) * p.input * 1.25 + hour * p.input * 2 + read * (p.cacheRead ?? p.input / 10) + (u.output_tokens ?? 0) * p.output;
  return (usd * long) / 1e6;
}

/** One raw response: an API message (usage) or the claude -p JSON (total_cost_usd). Null when unknown. */
export function rawCost(raw: any): number | null {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.total_cost_usd === 'number') return raw.total_cost_usd;
  const u = raw.usage;
  if (!u || typeof raw.model !== 'string') return null;
  // Iterations carry their own model when a fallback served part of the turn; their sum is the total.
  const parts: Usage[] = Array.isArray(u.iterations) && u.iterations.length ? u.iterations : [u];
  return sumCosts([...parts.map((it) => usageCost(it, raw.model)), (u.server_tool_use?.web_search_requests ?? 0) * WEB_SEARCH_USD]);
}

/** Null when any part is unknown: a partial sum must never pass for the total. */
export const sumCosts = (parts: (number | null | undefined)[]): number | null =>
  parts.reduce<number | null>((sum, p) => (sum === null || p == null ? null : sum + p), 0);

export const usd = (n: number): string => `$${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`;
