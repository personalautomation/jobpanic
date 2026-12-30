// The vacancy's data changed by hand on its page (the user's decision, 2026-12-02): its company (and its other names), title,
// position, location, links (the main one too) and text, and what it is linked to: e-mail addresses (as certain as one in its text: letters from them are its letters),
// Telegram contacts (offered for the application as those of the analysis) and Telegram chats (its correspondence).
// Only its application and its text. The folder's name and the resume stay as they are.
import { isNamed, siteOf } from '../../shared/company.ts';
import { tr } from '../../shared/i18n.ts';
import { addressKey } from '../../shared/mail-address.ts';
import type { VacancyEdit } from '../../shared/manual.ts';
import { telegramUsername } from '../../shared/telegram.ts';
import { type Application, type ApplicationRef, readApplication, setVacancyText, updateApplication, vacancyText } from './applications.ts';
import { isContact } from './mail-contacts.ts';
import { refreshMainUrl } from './main-url.ts';
import { autoTelegram } from './telegram-send.ts';

const EMAIL = /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[A-Za-z]{2,}$/;
const line = (s: string) => s.replace(/\s+/g, ' ').trim();

/** The text after «## Описание» replaced, the rest of it kept (one is made when there is none). */
export function withDescription(md: string | null, description: string, app: Pick<Application, 'title' | 'company' | 'urls'>): string {
  // A leading and a trailing line break, so that the heading is found also first or last in the file.
  const text = `\n${(md ?? `# ${app.title}\n\n${app.company}\n\nURL: ${app.urls[0] ?? ''}\n\n## Описание\n`).replace(/\r\n/g, '\n')}\n`;
  const at = text.indexOf('\n## Описание\n');
  const head = at < 0 ? `${text.trimEnd()}\n` : text.slice(0, at + 1);
  return `${head.slice(1)}## Описание\n\n${description.trim()}\n`;
}

/** Applies the changes given (the lists are whole: what is missing from one is taken away). Throws on a wrong value, before any write. */
export function editVacancy(ref: ApplicationRef, sessionsDir: string, e: VacancyEdit): Application {
  for (const k of ['company', 'title', 'position'] as const)
    if (e[k] !== undefined && !line(e[k]!)) throw new Error(tr('Компания, позиция и должность для резюме не могут быть пустыми.', 'The company, the title and the position for the resume cannot be empty.'));
  const urls = e.urls?.map((u) => u.trim()).filter(Boolean);
  const bad = urls?.find((u) => !/^https?:\/\/\S+$/.test(u));
  if (bad) throw new Error(tr(`Это не адрес страницы: ${bad}`, `This is not a page address: ${bad}`));
  // A name that may be no name ("our client") matches nothing: said, not kept in vain.
  const companies = e.companies && [...new Set(e.companies.map(line).filter(Boolean).map((c) => (siteOf(c) === c.toLowerCase() ? c : siteOf(c) || c)))]; // of a page's address its site
  const noName = companies?.find((c) => !isNamed(c));
  if (noName) throw new Error(tr(`Не похоже на название компании: ${noName}`, `This does not look like a company's name: ${noName}`));
  const service = companies?.find((c) => siteOf(c) && !isContact(`x@${siteOf(c)}`, []));
  if (service) throw new Error(tr(`${service} — общий сервис (ATS или сайт с вакансиями), а не компания: впишите её название.`, `${service} is a shared service (an ATS or a job site), not the company: give its name.`));
  if (e.mainUrl && !(urls ?? ref.app.urls).includes(e.mainUrl)) throw new Error(tr('Главной может быть только одна из ссылок вакансии.', 'Only one of the vacancy’s links can be the main one.'));
  const emails = e.emails?.map((a) => a.trim().replace(/^mailto:/i, '').toLowerCase()).filter(Boolean);
  // Only those added now: one saved from a letter may look odd and must still be unlinkable.
  const added = emails?.filter((a) => !ref.app.emails?.some((x) => x.address.toLowerCase() === a));
  const badEmail = added?.find((a) => !EMAIL.test(a));
  if (badEmail) throw new Error(tr(`Это не e-mail: ${badEmail}`, `This is not an e-mail address: ${badEmail}`));
  // A no-reply address or a service that writes for many companies would link their letters to this one vacancy.
  const shared = added?.find((a) => !isContact(a, []));
  if (shared) throw new Error(tr(`${shared} — общий адрес (no-reply или сервис вроде ATS): письма многих компаний привязались бы к этой вакансии.`, `${shared} is a shared address (no-reply or a service such as an ATS): letters of many companies would be linked to this vacancy.`));
  const kinds = ['private', 'group', 'channel'];
  if (e.chats?.some((c) => !kinds.includes(c.chat))) throw new Error(tr('Неизвестный вид чата.', 'Unknown kind of chat.'));
  const usernames = e.telegram?.map((t) => t.trim()).filter(Boolean).map((t) => [t, telegramUsername(t)] as const);
  const badName = usernames?.find(([, u]) => !u);
  if (badName) throw new Error(tr(`Это не имя в Telegram: ${badName[0]}`, `This is not a Telegram username: ${badName[0]}`));

  if (e.description !== undefined) setVacancyText(ref.folder, withDescription(vacancyText(ref.folder), e.description, ref.app));
  // Those linked by themselves are in the page's list too: one left out of it is unlinked like one linked by hand.
  const auto = usernames && sessionsDir ? autoTelegram(ref.app, ref.folder, sessionsDir).map((x) => x.username.toLowerCase()) : [];
  const app = updateApplication(ref.folder, (a) => {
    if (e.company !== undefined) a.company = line(e.company);
    if (companies) {
      a.companies = companies;
      if (!companies.length) delete a.companies;
    }
    if (e.location !== undefined) a.location = line(e.location); // '' too: the analysis's was wrong
    if (e.mainUrl) a.mainUrl = { url: e.mainUrl, why: 'user' };
    else if (e.mainUrl === '') delete a.mainUrl;
    if (e.title !== undefined) a.title = line(e.title);
    if (e.position !== undefined) a.position = line(e.position);
    if (urls) a.urls = [...new Set(urls)];
    if (emails) {
      const keys = new Set(emails.map(addressKey));
      const kept = (a.emails ?? []).filter((x) => keys.has(addressKey(x.address)));
      const known = new Set(kept.map((x) => addressKey(x.address)));
      // Unlinked ones are remembered, or the text or the next letter would bring them back (the user's decision).
      const gone = (a.emails ?? []).filter((x) => !keys.has(addressKey(x.address))).map((x) => addressKey(x.address));
      a.emailsRemoved = [...new Set([...(a.emailsRemoved ?? []), ...gone])].filter((x) => !keys.has(x));
      if (!a.emailsRemoved.length) delete a.emailsRemoved;
      a.emails = [...kept, ...emails.filter((x) => !known.has(addressKey(x)) && known.add(addressKey(x))).map((address) => ({ address, source: 'user' as const }))];
    }
    if (usernames || e.chats) {
      a.telegram = { ...a.telegram };
      if (usernames) {
        const list = usernames.map(([, u]) => u!).filter((u, i, all) => all.findIndex((x) => x.toLowerCase() === u.toLowerCase()) === i);
        const keys = list.map((u) => u.toLowerCase());
        const gone = [...(a.telegram.contacts ?? []).map((u) => u.toLowerCase()), ...auto].filter((u) => !keys.includes(u));
        a.telegram.removed = [...new Set([...(a.telegram.removed ?? []), ...gone])].filter((u) => !keys.includes(u));
        if (!a.telegram.removed.length) delete a.telegram.removed;
        // One linked by themselves is not kept as by hand, unless it was so already: it stays when the text loses it.
        const byHand = (a.telegram.contacts ?? []).map((u) => u.toLowerCase());
        a.telegram.contacts = list.filter((u) => !auto.includes(u.toLowerCase()) || byHand.includes(u.toLowerCase()));
      }
      if (e.chats) a.telegram.chats = [...new Map(e.chats.map((c) => [c.chatId, { chatId: Number(c.chatId), title: line(String(c.title)), chat: c.chat }])).values()];
    }
  });
  if (!urls && e.mainUrl === undefined) return app;
  refreshMainUrl(ref.folder, sessionsDir);
  return readApplication(ref.folder) ?? app;
}
