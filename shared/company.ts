// Earlier applications to the same company, found by the companion (with what was changed in each sent
// resume) and, without it, by the extension in its copy of the applications.
import type { Markable } from './marks.ts';

/** A piece of a changed line: what stayed around the change, what was in the template, what is in the sent resume. */
export interface DiffPart {
  kind: 'same' | 'removed' | 'added';
  text: string;
}

export interface CvChange {
  /** The employer, the section or the header it belongs to. */
  where: string;
  parts: DiffPart[];
}

/** The sent resume against its template, without the Position section. */
export interface CvDiff {
  master: string;
  changes: CvChange[];
  /** Compared with today's template, which was edited after the copy was made: some changes may come from that. */
  masterChanged: boolean;
}

export interface SentBefore {
  /** One of its analyses, to open its page. */
  id: string;
  /** '' when it has none on the disk. */
  folder: string;
  company: string;
  title: string;
  appliedAt?: string;
  interviewAt?: string;
  rejectedAt?: string;
  /** Missing when only the companion can compare them, `problem` when it could not. */
  resume?: CvDiff | { problem: string };
}

/** Endings that do not tell two companies apart: legal forms, "Group", "& Company". Never a country: Air France is not Air Portugal. */
const ENDINGS = new Set(
  'inc incorporated llc llp ltd limited plc corp corporation co company gmbh ag kg se sa sas sarl srl spa lda unipessoal bv nv ab as oy aps sl slu group grupo gruppe holding holdings'.split(' '),
);

export const wordsOf = (name: string): string[] =>
  name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[.'’]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * Words of "Не указана", "Our client", "Leading fintech company": with one of them anywhere it may be no name, so it
 * matches nothing. Simple on purpose, the user's decision: not every wording can be covered, and when a match is not
 * certain there must be none. So a real name with such a word (Unknown Worlds) is not a bug, and a wording without
 * one is added only when it is met in a real vacancy. "& Company" is part of a name (McKinsey).
 */
const UNSURE = new RegExp(
  `(?<!\\p{L})(?:${[
    'не|нет|без|нда|наш\\p{L}*|(?:указан|назван|неизвестн|неназванн|скрыт|конфиденциал|аноним)\\p{L}*',
    '(?:компани|клиент|заказчик|работодател|фирм|стартап|агентств|крупн|ведущ|международн)\\p{L}*',
    'not|no|non|nda|n/a|our|via|behalf|undisclosed|unspecified|unnamed|unknown|confidential|anonymous|hidden|withheld|stealth',
    '(?<!&\\s*)company|clients?|employer|firm|startup|agency|recruiter|leading|multinational',
  ].join('|')})(?!\\p{L})`,
  'iu',
);

function plainName(name: string): string {
  if (UNSURE.test(name)) return '';
  const words = wordsOf(name);
  while (words.length > 1 && ENDINGS.has(words[words.length - 1]!)) words.pop();
  return words.join(' ');
}

/** The name ('' when it may be no name), and its own abbreviation from the brackets: "Boston Consulting Group (BCG)". Other notes there are not names. */
function namesOf(company: string): Names {
  let names = known.get(company);
  if (!names) known.set(company, (names = readNames(company)));
  return names;
}

type Names = { main: string; short?: string };
/** Each name is read once: the dashboard compares every company with every other (1.3 s of it for 1200 analyses). */
const known = new Map<string, Names>();

function readNames(company: string): Names {
  const bare = company.replace(/\([^)]*\)/g, ' ');
  const main = plainName(bare);
  const initials = wordsOf(bare).map((w) => w[0]).join('');
  const short = [...company.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]!.trim().toLowerCase()).find((x) => x.length > 1 && x === initials);
  return main ? { main, short } : { main };
}

export const isNamed = (company: string): boolean => !!namesOf(company ?? '').main;

/**
 * Whether two names written by the model mean one company. Never by a part of the name (Siemens Energy is not Siemens).
 * An abbreviation counts only as the other's whole name: two companies can have the same one.
 * The user's decision: a match that is missed is fine (as if there was no such company), a wrong one is not. So another
 * spelling of a name (The Adecco Group and Adecco, A/S, sp. z o.o., Keyrus Portugal and Keyrus) is not a bug.
 */
export function sameCompany(a: string, b: string): boolean {
  const x = namesOf(a);
  const y = namesOf(b);
  return !!x.main && !!y.main && (x.main === y.main || x.short === y.main || x.main === y.short);
}

/** A vacancy's company, and its other names the user gave (a platform or an agency and the employer: WhyBrilliant and alteos.com). */
export interface Companies {
  company?: string;
  companies?: string[];
}

/** As given. */
export const namesGiven = ({ company, companies = [] }: Companies): string[] => [company ?? '', ...companies].filter(Boolean);

/** The site's own domain of a name that is a site's address, whatever its page or subdomain: "alteos.com" of https://jobs.alteos.com/en; else ''. */
export function siteOf(name: string): string {
  const parts = /^(?:https?:\/\/)?((?:[\p{L}\p{N}-]+\.)+\p{L}{2,})(?:[/?#:]\S*)?$/iu.exec(name.trim())?.[1]!.toLowerCase().split('.') ?? [];
  return parts.slice(/^(?:com?|org|net)$/.test(parts.at(-2) ?? '') && parts.length > 2 ? -3 : -2).join('.');
}

/** Every name to compare with another company's whole name: a site among the user's is "alteos" too (not a short one: "x" of x.ai). */
export const companiesOf = (of: Companies): string[] =>
  [...namesGiven(of), ...(of.companies ?? []).map((c) => siteOf(c).split('.')[0]!).filter((x) => x.length >= 4)];

/** Whether two vacancies are of one company, by any of their names. */
export const shareCompany = (a: Companies, b: Companies): boolean => {
  const names = companiesOf(b);
  return companiesOf(a).some((x) => names.some((y) => sameCompany(x, y)));
};

/** The last text's words: a letter is asked about every vacancy, one after another, and a long text takes about 0.3 ms. */
let last = { text: '', words: '  ' };

/** Whether the text has these words in this order, whatever is between them: case, accents and punctuation do not count. */
export function mentions(text: string, words: string): boolean {
  const wanted = wordsOf(words).join(' ');
  if (!wanted) return false;
  if (last.text !== text) last = { text, words: ` ${wordsOf(text).join(' ')} ` };
  return last.words.includes(` ${wanted} `);
}

/** "cambium" of Cambium Assessment; '' when it may be no name. Many are ordinary words (Global, First): see companion/src/mail-contacts.ts. */
export const firstWord = (company: string): string => namesOf(company).main.split(' ')[0]!;

/** Whether the text names the company, by its whole name without legal forms, or by its own abbreviation. */
export function mentionsCompany(text: string, company: string): boolean {
  const { main, short } = namesOf(company);
  return mentions(text, main) || (!!short && mentions(text, short));
}

/**
 * Whether the text names the vacancy's company by any name given. A site only whole ("alteos com": the addresses in a letter are
 * read with spaces), never by its first word: "booking" of booking.com is in letters of every company.
 */
export const mentionsAnyName = (text: string, of: Companies): boolean =>
  namesGiven(of).some((c) => mentionsCompany(text, c)) || (of.companies ?? []).some((c) => mentions(text, siteOf(c).replaceAll('.', ' ')));

/**
 * The applications sent to this company, the newest first; also those of these analyses (of the same vacancy in
 * another folder), whatever the company: a sent application must be shown somewhere.
 */
export const sentTo = <T extends Markable & Companies & { sessionIds?: string[] }>(apps: T[], company: Companies, ids: string[] = []): T[] =>
  apps
    .filter((a) => a.status === 'applied' && (shareCompany(a, company) || a.sessionIds?.some((id) => ids.includes(id))))
    .sort((a, b) => (b.appliedAt ?? '').localeCompare(a.appliedAt ?? ''));
