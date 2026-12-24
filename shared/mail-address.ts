// E-mail addresses in letters, for the companion (which vacancy a letter is about) and the extension (who wrote it).

// Most texts have none, and the search in them is slow (the dashboard reads every analysis's).
export const emailsIn = (text: string): string[] => !text.includes('@') ? [] : [...new Set(text.toLowerCase().match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? [])];

/** Addresses written against spam robots as they are: "jobs (at) acme.com", "jobs[at]acme[dot]com" (only in brackets: a bare "at" is a word). */
export const unmasked = (text: string): string =>
  text.replace(/(?<!\s)\s*[[({<]\s*(?:at|@|arroba|собака)\s*[\])}>]\s*/giu, '@').replace(/(?<!\s)\s*[[({<]\s*(?:dot|\.|ponto|точка)\s*[\])}>]\s*/giu, '.');

/**
 * To compare addresses: in lower case (every address is, the user's decision), without the dots before the @. Gmail's list
 * of letters leaves them out (samlee@ for sam.lee@), the letters themselves do not.
 */
export const addressKey = (address: string) => address.trim().toLowerCase().replace(/\.(?=.*@)/g, '');
export const addressesIn = (text: string): string[] => [...new Set(emailsIn(text).map(addressKey))];

/** Nobody in particular: a service writes for many companies from one, and nobody reads the answers. */
export const NOBODY = /^(?:[\w.+-]*(?:no|not)[-_.]?reply|notifications?|notify|calendar-notification|alerts?|mailer(?:-daemon)?|postmaster|unsubscribe)[\w.+-]*@/i;

/** The user's own address, from links to letters in Gmail. It can be in a vacancy (a letter analysed in Gmail), and is in every letter. */
export const ownAddresses = (urls: string[]): string[] => addressesIn(authusers(urls).join(' '));

/** The user's mailbox as Gmail's links name it (for `?authuser=`: the address as it is, dots and all), '' when unknown. */
export const mailboxOf = (urls: string[]): string => authusers(urls).find((a) => a.includes('@')) ?? ''; // never an account's number

const authusers = (urls: string[]) => urls.map((u) => decoded(u.match(/[?&]authuser=([^&#]+)/)?.[1] ?? ''));

/** A broken escape is left as it is: every write of the folder reads these. */
const decoded = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** Who wrote a saved letter: the user, a person (or a mailbox that is read), or nobody (an automatic letter that cannot be answered). */
export function writerOf({ from, url }: { from: string; url: string }): 'me' | 'person' | 'nobody' {
  const own = ownAddresses([url]);
  if (addressesIn(from).some((a) => own.includes(a))) return 'me';
  // Workday writes from the company's name (acme@myworkday.com): a contact of the company, but no person.
  return emailsIn(from).some((a) => !NOBODY.test(a) && !a.endsWith('@myworkday.com')) ? 'person' : 'nobody';
}

/** Whether a letter waits for the user's step: the model's word, else (letters judged before it was asked) a person's letter, never a receipt. */
export const asksOf = (m: { from: string; url: string; kind: string; asks?: boolean }): boolean => m.asks ?? (m.kind !== 'received' && writerOf(m) === 'person');
