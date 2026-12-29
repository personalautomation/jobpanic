// The Hirify queue as the companion and the extension both see it. The companion keeps its master copy on the disk
// (<root>\hirify\): the window's "read" not yet marked so in Telegram, the cursor, and the state of what it prepared
// ahead (the user's decisions, 2026-12-09: the browser's storage is no place for a master copy). Every other decision
// is an attribute of the vacancy (`decisionsOf`).
import type { MailOffer } from './mail.ts';
import type { Later, Outcome } from './marks.ts';
import { canonicalUrl } from './urls.ts';
import type { PageCapture } from './prompt.ts';
import type { HirifyQueueItem } from './telegram.ts';

/** The vacancy as Hirify's API gives it: the fields are not documented, so all are optional. */
export interface HirifyVacancy {
  title?: string;
  company?: string;
  company_masked?: boolean;
  description?: string;
  cities?: string[];
  regions?: { name?: string; name_en?: string }[];
  specializations?: { name?: string; name_en?: string }[];
  work_format?: string[];
  work_type?: string;
  remote_type?: string;
  grades?: string[];
  english_level?: string;
  skills?: string[];
  salary?: { min?: number | null; max?: number | null; currency?: string } | null;
  /** How the salary stands on its market: Hirify's statistics of similar vacancies. */
  salary_stats?: { primary?: { period?: string; currency?: string; median?: number; p25?: number; p75?: number; sufficient?: boolean } | null } | null;
  created_at?: string;
}

/** A vacancy read: from the API (`vacancy`; `original`: the employer's own text), else from Hirify's page (`archived`: closed). */
export interface HirifyRead {
  vacancy?: HirifyVacancy;
  page: PageCapture;
  original?: boolean;
  archived?: boolean;
}

/**
 * `duplicate`: applied to already (the vacancy fits, but there is nothing to do); `seen`: left with ← → once shown (the
 * user's decision: read); `gone`: taken down from Hirify, by itself, not shown; `elsewhere`: its vacancy is decided
 * outside the window (sent, an outcome, the model's "not mine at all": `isDecided`, the user's decision 2026-12-05).
 */
export type Decision = 'duplicate' | 'no' | 'later' | 'revealed' | 'seen' | 'gone' | 'elsewhere';
/** By `itemKey`: one message may name several vacancies. */
export type Decisions = Record<string, Decision>;

/**
 * A vacancy of the queue: Hirify's (its bot's message in Telegram), or a letter offering a job found by the mail check
 * (`mail`, the user's decision 2026-12-07): never a message in Telegram, so it is no part of "read up to".
 */
export type QueueItem = HirifyQueueItem & { mail?: MailOffer };
/** A vacancy of the queue: its message in Telegram and its slug (a letter: 0 and its thread). */
export const itemKey = (i: Pick<HirifyQueueItem, 'messageId' | 'slug'>) => `${i.messageId}:${i.slug}`;
export const messageOfKey = (key: string) => Number(key.split(':')[0]);
export const slugOfKey = (key: string) => key.slice(key.indexOf(':') + 1);
/** How many vacancies left in the window are kept (`passed`). */
export const PASSED_MAX = 2000;
/** `messageId` 0: no message in Telegram. */
export const mailItem = (o: MailOffer): QueueItem => ({ messageId: 0, at: o.at, slug: `mail-${o.threadId}`, title: `${o.subject} · ${o.from}`, mail: o });
/** The letter as the analysis reads it: its thread, with the senders (the address to answer is one of them). */
export const letterPage = (o: MailOffer): PageCapture => ({ url: o.url, pageTitle: o.subject, title: o.subject, company: '', header: o.subject, description: o.text, source: 'page' });

/** The window's state kept by the companion (in its database: companion/src/hirify-prepare.ts): no decision of the vacancy (those are its attributes). */
export interface HirifyDecisions {
  /** The items read in the window ("read" is no attribute of the vacancy), by `itemKey`, until their message is marked read. */
  seen: string[];
  /**
   * The vacancies left in the window, by slug, kept for good (`seen` goes once its message is read): no form is prepared
   * for them (extension/lib/form-prep.ts). The browser keeps a copy (`hirifyPassed`).
   */
  passed?: string[];
  /** The item the window shows (by `itemKey`): the companion prepares it and the next ones (`AHEAD`). */
  cursor?: string;
}

/** How many vacancies after the one shown are prepared ahead (the user's decision, 2026-12-09: not the whole queue). */
export const AHEAD = 10;
/**
 * They are prepared in batches (the user's decision, 2026-12-24): only once no more than this many are ready ahead, the
 * next ones up to `AHEAD` are.
 */
export const AHEAD_LOW = 5;

/** The state of the queue prepared ahead, for the settings page (`/hirify/status`). */
export interface AheadStatus {
  /** Nothing is prepared without: the settings sent by the extension; Hirify's key and Telegram (letters are, all the same). */
  settings: boolean;
  hirifyKey: boolean;
  telegram: boolean;
  /** When the queue was last read; absent: not since the companion's start. */
  readAt?: string;
  /** The last try to read it failed. */
  error?: { at: string; text: string };
  /** The vacancy on its way now. */
  now?: { title: string; status: 'reading' | 'analysing' };
  /** Not decided in the whole queue. */
  open: number;
  /** Analysed, of the next `AHEAD` after the one shown (`next`: fewer at the queue's end). */
  ready: number;
  next: number;
  failed: number;
}

/**
 * An item of the queue as the companion prepares it (a row of its database: companion/src/hirify-prepare.ts): only what belongs to the item
 * before it has an analysis. What belongs to the analysis is in its session: made ahead (`ahead`), when, with which
 * prompt and code (meta.json), when shown to the user (shown.json).
 */
export interface Prepared {
  messageId: number;
  slug: string;
  status: 'waiting' | 'reading' | 'analysing' | 'done' | 'failed' | 'gone';
  /** What Hirify gave (a letter: its text). */
  read?: HirifyRead;
  /** The analysis: made here, or an earlier one this vacancy repeats. */
  sessionId?: string;
  error?: string;
  /** Failures in a row, and the last one's time: the next ones are tried again by themselves a few times. */
  tries?: number;
  failedAt?: string;
  /** What failed was an analysis made again (↻, a new prompt): tried by itself again it is no repeat of the old one. */
  again?: boolean;
}

/** The address of a vacancy's page on Hirify. */
export const hirifyPage = (slug: string) => `https://hirify.me/jobs/${slug}`;

/** The vacancy's address: the letter's thread, else its page on Hirify. */
export const pageOf = (i: QueueItem) => i.mail?.url ?? hirifyPage(i.slug);

/**
 * The decision of each item, from where it is kept (the user's decision, 2026-12-09: the vacancy's own attributes, not a
 * list of the window's): its outcome (Не моё, Дубль, Снята), its "Later", its reveal, taken down (the companion found it so),
 * else "read" (`seen`, the only decision the companion keeps for the window, until its message is marked read), else
 * decided outside the window (`pages`, `decidedPages` in dashboard.ts).
 */
export function decisionsOf(items: QueueItem[], k: { seen: Set<string>; outcomes: Record<string, Outcome>; later: Record<string, Later>; revealed: Set<string>; gone: Set<string>; pages: Set<string> }): Decisions {
  const out: Decisions = {};
  for (const i of items) {
    const key = itemKey(i);
    const page = canonicalUrl(pageOf(i));
    const o = k.outcomes[page]?.kind;
    const d: Decision | undefined =
      o === 'notMine' ? 'no' : o === 'duplicate' ? 'duplicate' : o === 'gone' ? 'gone' : o ? 'elsewhere'
      : k.later[page] ? 'later' : k.revealed.has(key) ? 'revealed' : k.seen.has(key) ? 'seen' : k.gone.has(key) ? 'gone' : k.pages.has(page) ? 'elsewhere' : undefined;
    if (d) out[key] = d;
  }
  return out;
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', laquo: '«', raquo: '»', hellip: '…', euro: '€', pound: '£', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', bull: '•', middot: '·' };
const named = (k: string) => (Object.hasOwn(NAMED, k) ? NAMED[k] : undefined);
const codePoint = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ');
const decode = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (_, e: string) => (/^#x/i.test(e) ? codePoint(parseInt(e.slice(2), 16)) : e[0] === '#' ? codePoint(parseInt(e.slice(1), 10)) : (named(e) ?? named(e.toLowerCase()) ?? `&${e};`))); // one not in the table stays as written: the model reads it

/** A text of the API (or a page) as plain text: tags out (a paragraph, item or line break keeps its line), entities decoded. */
export function plain(html: string): string {
  return decode(
    html
      .replace(/<li\b[^>]*>/gi, '\n- ')
      .replace(/<h\d[^>]*>/gi, '\n\n')
      .replace(/<br\s*\/?>|<\/(p|div|h\d|ul|ol|section|article|header|footer|li|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * The employer's own text in the answer of Hirify's `/vacancies/<slug>/original` (Hirify rewrites the one on its page), or
 * null. The name of its field is not documented: the longest text of the answer.
 */
export function originalOf(d: Record<string, unknown>): string | null {
  if (d.available === false) return null;
  const texts = (v: unknown): string[] => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(texts) : []);
  const text = plain(texts(d).sort((a, b) => b.length - a.length)[0] ?? '');
  return text.length >= 200 ? text : null;
}

/** One of the user's profiles on Hirify: an application goes from it. */
export interface HirifyProfile { id: number; title: string }
/**
 * The profile an application goes from, by the resume it goes with (the user's request, 2026-12-27): for PM (`first`, the first template) the
 * one titled a project or program manager's, for Dir the other; none when that does not name exactly one.
 */
export function profileFor(profiles: HirifyProfile[], first: boolean): HirifyProfile | undefined {
  const fit = profiles.length === 1 ? profiles : profiles.filter((p) => /(?:project|program(?:me)?|delivery) manager/i.test(p.title) === first);
  return fit.length === 1 ? fit[0] : undefined;
}
