// The Hirify queue as the companion and the extension both see it. The companion keeps its master copy on the disk
// (<root>\hirify\): the decisions not yet marked read in Telegram, the vacancies shown, and what it prepared ahead
// (the user's decisions, 2026-12-09: the browser's storage is no place for a master copy).
import type { MailOffer } from './mail.ts';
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
/** `messageId` 0: no message in Telegram. */
export const mailItem = (o: MailOffer): QueueItem => ({ messageId: 0, at: o.at, slug: `mail-${o.threadId}`, title: `${o.subject} · ${o.from}`, mail: o });
/** The letter as the analysis reads it: its thread, with the senders (the address to answer is one of them). */
export const letterPage = (o: MailOffer): PageCapture => ({ url: o.url, pageTitle: o.subject, title: o.subject, company: '', header: o.subject, description: o.text, source: 'page' });

/** What the user did in the window: kept by the companion (`<root>\hirify\decisions.json`). */
export interface HirifyDecisions {
  /** Until their message is marked read in Telegram. */
  decided: Decisions;
  /** The item the window shows (by `itemKey`): the companion prepares it and the next ones (`AHEAD`). */
  cursor?: string;
}

/** How many vacancies after the one shown are prepared ahead (the user's decision, 2026-12-09: not the whole queue). */
export const AHEAD = 10;

/**
 * An item of the queue as the companion prepares it (`<root>\hirify\prepared.json`): only what belongs to the item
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
  /** When the work on it started (status reading or analysing). */
  startedAt?: string;
}
