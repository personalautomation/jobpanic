// Repeat detection, shared by the companion (sessions on the disk) and the extension (its copy of them).
import { q, tr } from './i18n.ts';
import type { ApplicationStatus } from './marks.ts';
import { shingleSimilarity, shingles } from './similarity.ts';
import { canonicalUrl, hostOf, leavingLinkedIn, sameLink, vacancyKey } from './urls.ts';

/** Same vacancy: identical canonical URL or at least this text similarity. */
export const SAME_SIMILARITY = 0.85;
/** A repeat by its text this close is shown as sure (the panel's badge); between SAME_SIMILARITY and it, as likely. */
export const SURE_SIMILARITY = 0.95;
/** Similar vacancy (e.g. a reposted or edited ad): shown as a hint, analysis still runs. */
const SIMILAR_SIMILARITY = 0.6;
/** A shorter text (a heading, a stray selection) is not a vacancy. */
export const MIN_TEXT = 200;
/** A short text of Hirify is whole (tooShort), but says too little to tell vacancies apart: found by its address only. */
export const shortOfHirify = (v: { url: string; description: string }) => v.description.length < MIN_TEXT && hostOf(v.url) === 'hirify.me';

/** One successful analysis: what repeats are found by. */
export interface Analysed {
  id: string;
  /** Set when the extension made the analysis itself: its id there. */
  clientId?: string;
  /** Canonical, by the rules of the time it was saved. */
  url: string;
  /** The address as captured (older entries have none): what the model reads when the key collides (shared/collision.ts). */
  address?: string;
  /** Another role on an older analysis's address (a collision of ids, shared/collision.ts): its address finds and joins
   * nothing, only its text; it is kept, as a link and for its own folder. */
  apart?: boolean;
  createdAt: string;
  description: string;
}

export interface Match {
  sessionId: string;
  createdAt: string;
  similarity: number;
  sameUrl: boolean;
  same: boolean;
}

/**
 * The shingles of a saved analysis, kept by its id (the browser reads its rows anew after each change): the companion keeps its sessions between calls and compares every
 * one on each analysis (several times). Built again when its text is not the one they were made of.
 */
const shinglesOf = new Map<string, { text: string; set: Set<string> }>();
function savedShingles(s: Analysed): Set<string> {
  const id = s.clientId ?? s.id;
  let got = shinglesOf.get(id);
  if (got?.text !== s.description) shinglesOf.set(id, (got = { text: s.description, set: shingles(s.description) }));
  return got.set;
}

/** The address an analysis is found by, by the rules in effect (as captured when known); none for one kept apart. */
export const matchAddress = (s: Pick<Analysed, 'url' | 'address' | 'apart'>) => (s.apart ? '' : s.address || s.url);
/** Its inverse: the address of one kept apart, which answers carry as `apart`; none for another. */
export const apartAddress = (s: Pick<Analysed, 'url' | 'address' | 'apart'>) => (s.apart ? s.address || s.url : undefined);
/** The links a vacancy's marks are kept and found by: without the address kept apart (another vacancy's too). */
export const ownLinks = (urls: string[], apart?: string) => (apart ? urls.filter((u) => !sameLink(u, apart)) : urls);

/** What makes two analyses on their way one paid call (`once`): a LinkedIn job by its id (its card's public page and the page open in the browser differ in text), another page by its address and text. */
export const pageKey = (page: { url: string; description: string; source?: string }): string[] => {
  const key = canonicalUrl(page.url);
  return key.startsWith('linkedin:') && page.source !== 'selection' ? [key] : [page.url, page.description];
};

/** Analyses of this vacancy or similar ones, best first. */
export function matchAnalysed(list: Iterable<Analysed>, page: { url: string; description: string; apart?: boolean }): Match[] {
  // A list's address never makes two vacancies one, nor does an analysis kept apart: only the text may.
  const url = page.apart ? '' : vacancyKey(page.url);
  const short = page.description.length < MIN_TEXT;
  const wanted = shingles(short ? '' : page.description);
  const out: Match[] = [];
  for (const s of list) {
    // Never answer a repeat with the analysis of a scrap. A short text of Hirify answers for as short a one: a fuller text
    // (its page on Hirify, the employer's form) is analysed anew, though paid for again (the user's decision, 2026-12-24).
    if (s.description.length < MIN_TEXT && !(short && shortOfHirify(s))) continue;
    // By the rules in effect: from its address as captured when known (a rule may use what its saved key dropped).
    const sameUrl = !!url && !!matchAddress(s) && canonicalUrl(matchAddress(s)) === url;
    const sim = shingleSimilarity(wanted, savedShingles(s));
    if (sameUrl || sim >= SIMILAR_SIMILARITY) {
      out.push({ sessionId: s.id, createdAt: s.createdAt, similarity: sim, sameUrl, same: sameUrl || sim >= SAME_SIMILARITY });
    }
  }
  return out.sort((a, b) => Number(b.same) - Number(a.same) || b.similarity - a.similarity || b.createdAt.localeCompare(a.createdAt));
}

/** How a repeat was found, as the panel says it: the same address, the text's similarity in %. */
export interface RepeatBy { sameUrl: boolean; similarity: number }
export const repeatByOf = (m: Match): RepeatBy => ({ sameUrl: m.sameUrl, similarity: Math.round(m.similarity * 100) });

/** The analysis a repeat is answered with; `since`: not one made before that (an original posting, see openedFrom). */
export const repeatOf = (matches: Match[], since = ''): Match | undefined => matches.find((m) => m.same && m.createdAt >= since);

/** An earlier analysis as the panel names it. */
export interface SeenMatch extends Match {
  title: string;
  company: string;
  /** Of its application, when it has one; `noFolder`: without a folder on the disk. */
  status?: ApplicationStatus;
  noFolder?: true;
  appliedAt?: string;
}

/**
 * Why this page must not be analysed, or null. A heading alone ("About the job") is not a vacancy: analysing
 * it costs money and misleads. A selection is the user's own choice of text, whatever its length; Hirify's API gives the
 * whole text, however short (the user's decision, 2026-12-24).
 */
export function tooShort(page: { source: string; description?: string; url?: string }): string | null {
  const found = page.description?.trim() ?? '';
  if (page.source === 'selection' || (page.source === 'hirify' && found) || found.length >= MIN_TEXT) return null;
  const away = leavingLinkedIn(page.url, found);
  if (away) {
    const telegram = /^https?:\/\/(t\.me|telegram\.me)\//i.test(away);
    return telegram
      ? tr(`Это не вакансия, а страница LinkedIn перед ссылкой на Telegram: ${away}. Вакансия в посте, где была ссылка: выделите его текст там и нажмите ↻.`,
        `This is no vacancy but LinkedIn's page before a link to Telegram: ${away}. The vacancy is in the post with the link: select its text there and press ↻.`)
      : tr(`Это не вакансия, а страница LinkedIn перед внешней ссылкой: ${away}. Откройте её, или выделите текст поста, где была ссылка, и нажмите ↻.`,
        `This is no vacancy but LinkedIn's page before an external link: ${away}. Open it, or select the text of the post with the link and press ↻.`);
  }
  return found
    ? tr(`Нашёл только ${q(found.slice(0, 60))} вместо описания вакансии. Выделите описание мышью и нажмите ↻.`,
      `Found only ${q(found.slice(0, 60))} instead of the job description. Select the description with the mouse and press ↻.`)
    : tr('Не нашёл текст вакансии на странице. Выделите описание мышью и нажмите ↻.',
      'No job description found on the page. Select the description with the mouse and press ↻.');
}

