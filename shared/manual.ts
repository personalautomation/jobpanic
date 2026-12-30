// What the user writes by hand: an application sent without the extension (the dashboard), a vacancy's data (its page).
import type { TelegramChatLink } from './telegram.ts';

export interface ManualApplication {
  /** Made in the extension (manual-...): sent twice, it is added once. It is also what its page is opened by, as by an analysis's id. */
  id: string;
  company: string;
  title: string;
  /** '' when there is none. */
  url: string;
  /** ISO time it was sent. */
  appliedAt: string;
  /** The text of the vacancy, '' when there is none. */
  text: string;
  /** Any text with e-mail addresses in it. */
  emails: string;
  note: string;
}

/** What to do when there is such an application already: mark that one as sent, or add another one. Without it the user is asked. */
export type ManualChoice = 'existing' | 'new';

export type ManualAdded<App> = { application: App } | { exists: App };

const MAX_TEXT = 200_000;

export function isManual(v: any): v is ManualApplication {
  const texts = [v?.company, v?.title, v?.url, v?.text, v?.emails, v?.note];
  return (
    typeof v?.id === 'string' && /^manual-[\w-]{1,64}$/.test(v.id) &&
    texts.every((t) => typeof t === 'string' && t.length <= MAX_TEXT) &&
    !!v.company.trim() && !!v.title.trim() && (!v.url || /^https?:\/\//i.test(v.url)) &&
    typeof v.appliedAt === 'string' && !Number.isNaN(Date.parse(v.appliedAt))
  );
}

/** The vacancy's data changed by hand on its page: only what changed, lists whole. */
export interface VacancyEdit {
  company?: string;
  /** Its other names (`companiesOf`, shared/company.ts). */
  companies?: string[];
  location?: string;
  /** The main link picked by hand, one of `urls`; '' = chosen by the code again. */
  mainUrl?: string;
  title?: string;
  position?: string;
  urls?: string[];
  description?: string;
  emails?: string[];
  telegram?: string[];
  chats?: TelegramChatLink[];
}
