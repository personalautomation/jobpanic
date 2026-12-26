// The log of problems: what it takes to find a bug from one entry, and nothing private. Kept by the
// extension, written by the companion to a file. Never in it: the API key, the vacancy, prompts, answers, chats.
import { hostOf } from './urls.ts';

export interface Problem {
  /** First and last time (ISO), and how many times it happened. */
  at: string;
  lastAt: string;
  count: number;
  /** Not a bug: the companion is off, the background is from another build. Not shown in Chrome's error list. */
  expected: boolean;
  where: 'panel' | 'background' | 'chat' | 'options' | 'vacancy' | 'dashboard' | 'hirify' | 'waiting' | 'companion';
  /** Build of the place above. */
  build: string;
  /** What was being done, in fixed words of the code: "memory not synced". */
  what: string;
  /** Name and message of the error, see errorText. */
  error: string;
  /** HTTP status, when there was an answer. */
  status?: number;
  /** Only the frames: the lines before them repeat the message. */
  stack?: string;
  /** What was done just before and what was still on its way (shared/perf.ts), the latest last. */
  trail?: string[];
  sessionId?: string;
  /** Host of the page, without the path. */
  site?: string;
}

/** The message of anything thrown, for the user (not for the log: see errorText). */
export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** An error whose message quotes the page or the model: `log` is the same without the quote, for the log. */
export const withLog = <E extends Error>(e: E, log: string): E => Object.assign(e, { log });

/**
 * Hides keys; of a web address only the site stays (a local one keeps its path, an extension's file its name).
 * Brackets, commas and quotes can be a part of an address: it goes on to the next space, and only those at its
 * very end are the text around it. Chrome's "Cannot access contents of url" quotes a whole address of any kind.
 */
export function redact(text: string): string {
  return text
    .replace(/sk-ant-[\w-]+/g, 'sk-ant-***')
    .replace(/(contents of url ")(.*)"/gis, (_, before: string, url: string) => `${before}${hostOf(url)}"`)
    .replace(/\b(https?:\/\/)([^\s/?#\\"'<>(),;]+)(\S*)/gi, (_, scheme: string, host: string, rest: string) => {
      const site = host.replace(/^.*@/, '');
      const path = /^(?:localhost|127\.0\.0\.1)(?::|$)/i.test(site) ? rest.match(/^(?:\/[\w.%~-]+)*(?::\d+)*/)![0] : '';
      return scheme + site + path + rest.slice(path.length).match(/[)\]}>"'.,:;]*$/)![0];
    })
    .replace(/(chrome-extension:\/\/[^\s?#:)]+)\?[^\s:)]*/g, '$1');
}

/** "TypeError: message" for the log. */
export function errorText(e: unknown): string {
  const log = (e as { log?: unknown } | null)?.log;
  if (typeof log === 'string') return redact(log).slice(0, 500);
  const text = e instanceof Error ? `${e.name}: ${withoutQuotes(e)}` : withoutQuotes({ message: String(e) });
  return redact(text).slice(0, 500);
}

/**
 * The message, unless it quotes what could not be read. With an HTTP status it is the server's reason. Without one:
 * a JSON error quotes the text, whatever its name (the Anthropic SDK rewraps them; "JSON" in capitals, so that a
 * missing meta.json still shows), and the SDK's plain APIError is an error event inside a stream, quoted whole.
 */
function withoutQuotes(e: { name?: string; message: string; status?: unknown; type?: unknown }): string {
  if (typeof e.status === 'number') return e.message;
  if (/JSON/.test(e.message)) return 'not valid JSON';
  if (e.name === 'APIError') return typeof e.type === 'string' && /^[a-z_]{1,40}_error$/.test(e.type) ? e.type : 'unknown error in the stream';
  return e.message;
}

/** The message is cut out first: its own lines can look like frames. */
export function errorStack(e: unknown): string | undefined {
  if (!(e instanceof Error)) return undefined;
  const lines = (e.stack ?? '').replace(`: ${e.message}`, () => '').split('\n').filter((l) => /^\s+at (?:(?:async )?(?:.* \()?(?:(?:[a-z-]+:|\/)\S*:\d+:\d+|<anonymous>|native)\)?|async Promise\.\w+ \(index \d+\))$/.test(l));
  return lines.length ? redact(lines.slice(0, 8).map((l) => l.trim()).join('\n')) : undefined;
}

/** Same place, build, error and session: one entry. */
const sameProblem = (a: Problem, b: Problem) =>
  a.where === b.where && a.build === b.build &&
  a.what === b.what && a.error === b.error && a.status === b.status && a.sessionId === b.sessionId;

/** The list with one more problem, the latest last; the oldest ones are dropped. */
export function addProblem<T extends Problem>(list: T[], p: T, keep = 100): T[] {
  const old = list.find((x) => sameProblem(x, p));
  const merged = old ? { ...p, at: old.at, count: old.count + p.count } : p;
  return [...list.filter((x) => x !== old), merged].slice(-keep);
}

/** "01.12 11:31" in local time, as in the panel's header. */
export const buildTime = (id: string): string => {
  const d = new Date(id);
  const p = (n: number) => String(n).padStart(2, '0');
  return Number.isNaN(d.getTime()) ? id : `${p(d.getDate())}.${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** New and updated entries (same first time) into the saved list; the oldest are dropped. */
export const mergeProblems = (saved: Problem[], list: Problem[], keep = 500): Problem[] =>
  [...saved.filter((x) => !list.some((p) => p.at === x.at && sameProblem(p, x))), ...list].slice(-keep);

/** One line that says which version, where and what: for the console and Chrome's error list. */
export function problemLine(p: Problem): string {
  const details = [p.status && `HTTP ${p.status}`, p.site, p.sessionId && `session ${p.sessionId}`].filter(Boolean).join(', ');
  return `[JobPanic ${buildTime(p.build)} · ${p.where}] ${p.what}: ${p.error}${details ? ` (${details})` : ''}`;
}

/** Entries from the extension, before they are written to the file. */
export const isProblem = (v: any): v is Problem =>
  !!v && ['at', 'lastAt', 'where', 'build', 'what', 'error'].every((k) => typeof v[k] === 'string' && v[k].length <= 1000) &&
  typeof v.count === 'number' && typeof v.expected === 'boolean' &&
  ['sessionId', 'site'].every((k) => v[k] === undefined || (typeof v[k] === 'string' && v[k].length <= 300)) &&
  (v.trail === undefined || (Array.isArray(v.trail) && v.trail.length <= 40 && v.trail.every((x: unknown) => typeof x === 'string' && x.length <= 400))) &&
  (v.status === undefined || typeof v.status === 'number') && (v.stack === undefined || (typeof v.stack === 'string' && v.stack.length <= 5000));
