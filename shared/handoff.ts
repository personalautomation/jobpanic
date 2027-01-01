// What the extension and the companion exchange about analyses the extension makes by itself.
import { type ModelResult, type PostProcessed, answersFromList, postProcess } from './analysis.ts';
import { type UserConfig, config, isConfig } from './config.ts';
import { readAnswer } from './api.ts';
import type { Lang } from './i18n.ts';
import type { Analysed } from './match.ts';
import type { SourceResult, WebSearch } from './source.ts';
import { KNOWN_RULE_FILES, type PageCapture, type Rules } from './prompt.ts';

/** One analysis made in the browser, waiting to be saved by the companion as a session. */
export interface Handoff {
  /** Made by the extension: a repeated sending is recognised by it. */
  clientId: string;
  /** ISO time of the analysis. */
  at: string;
  lang: Lang;
  page: PageCapture;
  system: string;
  user: string;
  rules?: Rules;
  /** The configuration the prompt was built from: its answer is read by its questions, also when the disk's changed since. */
  config?: UserConfig;
  model: string;
  effort: string;
  durationMs: number;
  /** Session, or clientId, of the aggregator page's analysis. */
  sourceOf?: string;
  /** The API message as received. */
  raw?: unknown;
  error?: string;
  /** Another role on a saved analysis's address (a collision of ids, shared/collision.ts): kept apart, its address joining
   * nothing; with what the call about the existing record's id cost (the browser settled its rule). */
  apart?: { costUsd: number | null };
  /** Made ahead for a card of LinkedIn's job search (extension/lib/linkedin-list.ts) and not shown to the user yet. */
  ahead?: boolean;
}

/** A saved analysis as the extension keeps it: enough to find the repeat and show it. */
export interface MemoryEntry extends Analysed {
  /** Made ahead (the Hirify queue, LinkedIn's job search): off the dashboard until shown to the user (`shownAt`). */
  ahead?: boolean;
  shownAt?: string;
  data: PostProcessed & {
    sessionId: string; sessionPath: string; model: string; report: string; source?: SourceResult | null;
    /** The web search made from the browser: never paid for twice, also when the panel was closed before its end. */
    web?: WebSearch;
  };
}

/** The API message into what the panel shows; the same code on both sides. */
export function processRaw(raw: unknown, c: UserConfig = config()): PostProcessed {
  const { result, warnings } = answersFromList(readAnswer<ModelResult>(raw), c);
  return postProcess(result, warnings);
}

/** clientId becomes part of nothing on the disk but meta.json; `rules` names files, so only known names pass. */
export function isHandoff(v: any): v is Handoff {
  return (
    typeof v?.clientId === 'string' && /^[\w-]{8,64}$/.test(v.clientId) && typeof v.at === 'string' && !Number.isNaN(Date.parse(v.at)) &&
    typeof v.page?.url === 'string' && typeof v.page.description === 'string' && typeof v.model === 'string' &&
    typeof v.system === 'string' && typeof v.user === 'string' && (v.raw !== undefined || typeof v.error === 'string') &&
    (v.sourceOf === undefined || typeof v.sourceOf === 'string') && (v.ahead === undefined || typeof v.ahead === 'boolean') &&
    (v.apart === undefined || (!!v.apart && typeof v.apart === 'object' && (v.apart.costUsd === null || typeof v.apart.costUsd === 'number'))) && (v.config === undefined || isConfig(v.config)) &&
    (v.rules === undefined || (typeof v.rules === 'object' && Object.entries(v.rules).every(([f, t]) => KNOWN_RULE_FILES.includes(f) && typeof t === 'string')))
  );
}
