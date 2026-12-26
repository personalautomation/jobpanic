// The log of times: where the user waits, to find what to make faster. Written by the companion to <root>/logs/perf.jsonl,
// read with `npm run perf` (companion/scripts/perf.ts). Only fixed words of the code, routes and sites: never a vacancy,
// a company, a prompt, an answer or a letter.

export interface Timing {
  /** When it began (ISO). */
  at: string;
  ms: number;
  /** The extension's page or "background" ("phone " before it there), or "companion". */
  where: string;
  /**
   * wait: what the user saw loading; open: a page from its opening to its first render; ask: a page's question to the
   * background; op: the background's work on it; queue: waited for the background's queue; request: a call to the companion,
   * as the extension sees it; route: the same one inside the companion; step: one slow piece of work (Claude, PowerShell,
   * a site, the browser's memory); freeze: a page or the companion could do nothing else.
   */
  kind: 'wait' | 'open' | 'ask' | 'op' | 'queue' | 'request' | 'route' | 'step' | 'freeze';
  what: string;
  /** Of which, ms by name (those side by side add up to more than the whole). */
  parts?: Record<string, number>;
  failed?: true;
  /** The routes at work during the companion's freeze. */
  during?: string[];
}

/** Asked again and again, or by the logs themselves: in the log only when slow (`SLOW_MS`) or failed. */
export const QUIET = ['/health', '/perf', '/problems', '/mail/progress', '/hirify/item', '/hirify/status', '/form-preps/list', '/fill-on-laptop/status', '/app/*', 'formsStatus', 'formPrep', 'chat'];
export const SLOW_MS = 200;

/** The companion's own time of a request, in its answer. */
export const MS_HEADER = 'x-jobpanic-ms';

const KINDS: readonly string[] = ['wait', 'open', 'ask', 'op', 'queue', 'request', 'route', 'step', 'freeze'] satisfies Timing['kind'][];
const isText = (v: unknown, max: number) => typeof v === 'string' && v.length <= max;

/** Entries from the extension, before they are written to the file. */
export const isTiming = (v: any): v is Timing =>
  !!v && isText(v.at, 40) && isText(v.where, 40) && isText(v.what, 200) && KINDS.includes(v.kind) && Number.isFinite(v.ms) &&
  (v.parts === undefined || (!!v.parts && typeof v.parts === 'object' && Object.values(v.parts).every((x) => Number.isFinite(x))));

/** The site alone, without the company's own name before it: "acme.teamtailor.com" -> "teamtailor.com". */
export const siteName = (url: string): string => (URL.canParse(url) ? new URL(url).hostname.split('.').slice(-2).join('.') : '');

export const rounded = (parts: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, Math.round(v)]));

/** One line of what was going on before a problem. `running`: not over yet. */
export const trailLine = (t: Pick<Timing, 'at' | 'ms' | 'kind' | 'what' | 'failed'>, running = false): string =>
  `${t.at.slice(11, 23)} ${t.kind} ${t.what} ${t.ms} ms${running ? ', still running' : t.failed ? ', failed' : ''}`.slice(0, 300);

/** How many lines of what was over, and of what was still running. */
export const TRAIL = 15;

export interface Summary {
  kind: Timing['kind'];
  where: string;
  what: string;
  count: number;
  failed: number;
  median: number;
  p90: number;
  max: number;
  total: number;
  /** The average of each part over all of them. */
  parts: Record<string, number>;
}

/** The same work put together, the longest in all first. */
export function summarize(list: Timing[]): Summary[] {
  const groups = Map.groupBy(list, (t) => `${t.kind}\0${t.where}\0${t.what}`);
  return [...groups.values()].map((ts): Summary => {
    const ms = ts.map((t) => t.ms).sort((a, b) => a - b);
    const at = (q: number) => ms[Math.ceil(q * ms.length) - 1]!;
    const parts: Record<string, number> = {};
    for (const t of ts) for (const [k, v] of Object.entries(t.parts ?? {})) parts[k] = (parts[k] ?? 0) + v / ts.length;
    const { kind, where, what } = ts[0]!;
    return { kind, where, what, count: ts.length, failed: ts.filter((t) => t.failed).length, median: at(0.5), p90: at(0.9), max: ms.at(-1)!, total: ms.reduce((a, b) => a + b, 0), parts: rounded(parts) };
  }).sort((a, b) => b.total - a.total);
}
