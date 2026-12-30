// What tells which vacancy a letter is about (all the user's decisions). The e-mail addresses of each vacancy, kept in its
// application (`emails`): those in its text are its own, those only in its letters are its company's. The
// words that only one company has: Cambium Learning writes about a vacancy of Cambium Assessment.
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { companiesOf, firstWord, wordsOf } from '../../shared/company.ts';
import type { VacancyEmail } from '../../shared/mail.ts';
import { NOBODY, addressKey, addressesIn, emailsIn, unmasked } from '../../shared/mail-address.ts';
import { isAtsHost } from '../../shared/urls.ts';
import { type ApplicationRef, updateApplication, vacancyText } from './applications.ts';
import { parseVacancyMd } from './vacancy-match.ts';
import { sessionTextOf } from './session-docs.ts';

/** By the address (see `addressKey`): the applications that have it, and whether it is in the text of their vacancy. */
export type Contacts = Map<string, { ref: ApplicationRef; own: boolean }[]>;

/**
 * Mail of applicant tracking systems (with `isAtsHost`), schedulers and job sites. Not myworkday.com: there the part
 * before the @ is the company (cambiumlearning@).
 */
const SERVICES = /[@.](?:greenhouse-mail\.io|workablemail\.com|teamtailor-mail\.com|jobs2web\.com|calendly\.com|reclaim\.ai|mixmax\.com|goodtime\.io|zoom\.us|linkedin\.com|indeed\.com|indeedemail\.com|glassdoor\.com|wellfound\.com|ziprecruiter\.com|workingnomads\.com)$/i;

export const isContact = (address: string, own: string[]) =>
  !NOBODY.test(address) && !SERVICES.test(address) && !isAtsHost(`https://${address.replace(/^.*@/, '')}`) && !own.some((o) => isOwn(addressKey(address), o));

/**
 * The user's (key `o`): the same, or glued to the words around it in a letter, "Email addressme@gmail.comPhone": letters after
 * the domain, the user's address the end of what is before the @. Not cecilia@gmail.com for ilia@gmail.com, nor x@gmail.com.br.
 * Rarer gluings (digits after the domain, cecilia@gmail.comPhone, an unlinked hr@acme.co against hr@acme.com) are left as they
 * are, the user's decision 2026-12-09: such an address is unlinked by hand.
 */
const isOwn = (key: string, o: string) => {
  if (key === o) return true;
  const [local = '', domain = ''] = key.split('@');
  const [ownLocal = '', ownDomain = ''] = o.split('@');
  return local.endsWith(ownLocal) && domain.startsWith(ownDomain) && /^[a-z]+$/.test(domain.slice(ownDomain.length));
};

/** The list with the addresses of the text; one in the vacancy stays its own. `own`: the user's, never in the list. */
export function addEmails(list: VacancyEmail[], text: string, source: VacancyEmail['source'], own: string[]): VacancyEmail[] {
  const all = new Map(list.map((e) => [addressKey(e.address), e]));
  for (const address of emailsIn(source === 'vacancy' ? unmasked(text) : text)) {
    const known = all.get(addressKey(address));
    if (!known || (source === 'vacancy' && known.source === 'letter')) all.set(addressKey(address), { address: address.toLowerCase(), source });
  }
  return [...all.values()].filter((e) => isContact(e.address, own));
}

/**
 * After letters were taken away: without the addresses that only those had. `gone`: the text of those taken, `left`: of
 * the others (an address a letter brought whose text is not kept stays, unless the taken ones have it).
 */
export function keepEmails(list: VacancyEmail[], gone: string, left: string): VacancyEmail[] {
  const taken = addressesIn(gone);
  const still = addressesIn(left);
  return list.filter((e) => e.source !== 'letter' || !taken.includes(addressKey(e.address)) || still.includes(addressKey(e.address)));
}

/** Of each application: its text and those of all its analyses (its own can be another page of the vacancy). */
export function readTexts(apps: ApplicationRef[], sessionsDir: string): Map<ApplicationRef, string> {
  const texts = new Map<ApplicationRef, string>();
  const words = (md: string | null) => {
    if (md === null) return '';
    const { header, description } = parseVacancyMd(md);
    return `${header}\n${description}`;
  };
  for (const ref of apps) {
    const text = [words(vacancyText(ref.folder)), ...ref.app.sessionIds.map((id) => words(sessionTextOf(path.join(sessionsDir, path.basename(id)))))];
    texts.set(ref, text.join('\n'));
  }
  return texts;
}

/**
 * Saves the addresses of each vacancy's text, and once those of the letters saved before there was such a list
 * (`lettersOf`; later ones are added with their letter). Returns the applications it changed.
 */
export function saveEmails(texts: Map<ApplicationRef, string>, own: string[], lettersOf: (ref: ApplicationRef) => string): ApplicationRef[] {
  return [...texts].flatMap(([ref, text]) => {
    const before = ref.app.emails ?? [];
    const letters = !ref.app.emails && ref.app.mail?.length ? lettersOf(ref) : '';
    // Those the user unlinked are never added again.
    const next = (list: VacancyEmail[], removed: string[] = [], skip = [...own, ...removed]) => addEmails(addEmails(list, letters, 'letter', skip), text, 'vacancy', skip);
    if (isDeepStrictEqual(next(before, ref.app.emailsRemoved), before)) return [];
    ref.app = updateApplication(ref.folder, (a) => void (a.emails = next(a.emails ?? [], a.emailsRemoved)));
    return [ref];
  });
}

export function contactsIn(apps: ApplicationRef[]): Contacts {
  const contacts: Contacts = new Map();
  for (const ref of apps)
    for (const { address, source } of ref.app.emails ?? []) {
      const key = addressKey(address);
      contacts.set(key, [...(contacts.get(key) ?? []), { ref, own: source !== 'letter' }]);
    }
  return contacts;
}

/**
 * The first word of the company's name, when no vacancy of another company has it: "cambium", but not "global" (in half of
 * them) or "siemens" (Siemens Energy and Siemens S.A.). So there is no list of ordinary words to keep.
 */
export function ownWords(texts: Map<ApplicationRef, string>): Map<ApplicationRef, string> {
  const firsts = new Map([...texts.keys()].map((ref) => [ref, firstWord(ref.app.company)] as const).filter(([, word]) => word.length >= 4));
  // Each text is read once (every company against every text held the companion for 40 s at 344 vacancies): the companies whose vacancies have the word.
  const companies = new Map([...firsts.values()].map((word) => [word, new Set<string>()]));
  for (const [{ app }, text] of texts) for (const word of new Set(wordsOf(`${companiesOf(app).join('\n')}\n${text}`))) companies.get(word)?.add(app.company);
  return new Map([...firsts].filter(([ref, word]) => [...companies.get(word)!].every((c) => c === ref.app.company)));
}

/** The applications with one of these addresses; `own`: one of them is in the text of its vacancy. `me`: the user's addresses. */
export function withAddress(contacts: Contacts, addresses: string[], me: string[]): { ref: ApplicationRef; own: boolean }[] {
  const found = new Map<ApplicationRef, boolean>();
  for (const a of addresses.flatMap(addressesIn))
    if (!me.includes(a)) for (const { ref, own } of contacts.get(a) ?? []) found.set(ref, own || !!found.get(ref));
  return [...found].map(([ref, own]) => ({ ref, own }));
}
