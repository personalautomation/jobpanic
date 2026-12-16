import fs from 'node:fs';
import path from 'node:path';
import type { CvTemplate } from '../../shared/analysis.ts';
import type { MailRef, ReportedApplication, VacancyEmail } from '../../shared/mail.ts';
import type { Note } from '../../shared/notes.ts';
import { type Mark, type Markable, applyClick, applyMark, sentByProof } from '../../shared/marks.ts';
import { SAME_SIMILARITY } from '../../shared/match.ts';
import { shingleSimilarity, shingles } from '../../shared/similarity.ts';
import type { EmailDraft, TelegramChatLink, TelegramSent } from '../../shared/telegram.ts';
import { type MainUrl, canonicalUrl } from '../../shared/urls.ts';
import { isMissing, savedDescription } from './vacancy-match.ts';
import { indexed, remember, resyncIndex } from './app-index.ts';
import { tr } from '../../shared/i18n.ts';

/** application.json in each vacancy folder: the folder describes itself; app-index.ts keeps a copy to scan quickly. */
export interface Application extends Markable {
  createdAt: string;
  company: string;
  title: string;
  position: string;
  urls: string[];
  /** The one shown everywhere, see main-url.ts; made again where its inputs change, at the start for folders without it. */
  mainUrl?: MainUrl;
  sessionIds: string[];
  /** Name of the tailored copy in the folder (ends with "_" when it has the Position section). */
  cvFile: string;
  /** Analysis session the copy was built from: a newer analysis rebuilds an unaccepted copy. */
  cvSessionId?: string;
  /** Master resume it was made from (older folders: same as cvFile). */
  masterFile?: string;
  /** The template the user switched to in the panel: it wins over the answer to question 8, also of a newer analysis. */
  chosenTemplate?: CvTemplate;
  /** The letters about it, the oldest first; their texts are in `mail`. */
  mail?: MailRef[];
  /** Letters from and to them are linked to it, see mail-contacts.ts. */
  emails?: VacancyEmail[];
  /** Addresses the user unlinked on the vacancy's page (`addressKey`, lower case): never added again from its text or letters. */
  emailsRemoved?: string[];
  notes?: Note[];
  /** Added by hand (sent without JobPanic): this id. It is in `sessionIds` too when there was no analysis, but is never one. */
  manual?: string;
  /**
   * sent: the application in Telegram, to each contact once (telegram-send.ts); contacts, chats: linked by hand (edit.ts);
   * removed: unlinked by hand (lower case), never linked by themselves again (autoTelegram).
   */
  telegram?: { sent?: TelegramSent[]; contacts?: string[]; removed?: string[]; chats?: TelegramChatLink[] };
  /** Gmail drafts of the application (mail-draft.ts); the user sends them. */
  emailDrafts?: EmailDraft[];
}

export interface ApplicationRef {
  folder: string;
  app: Application;
}

/** The folder that lists the analysis. */
export const listing = (apps: ApplicationRef[], id: string) => apps.find((a) => a.app.sessionIds.includes(id));
/** The folder has this canonical address (a list's, '', none). */
export const hasAddress = ({ app }: ApplicationRef, key: string) => !!key && app.urls.some((u) => canonicalUrl(u) === key);

/** The analysis its page is opened by: the one the resume was made from, else the first. */
export const shownSession = (app: Application) => app.cvSessionId ?? app.sessionIds[0] ?? '';
/** The vacancy as reports and the audit journal name it. */
export const reportedOf = (app: Application): ReportedApplication => ({ application: shownSession(app), company: app.company, title: app.title });

const FILE = 'application.json';

/** From the file, which the index then takes (a change made by hand). */
export function readApplication(folder: string): Application | null {
  try {
    const body = fs.readFileSync(path.join(folder, FILE), 'utf8');
    const app = JSON.parse(body) as Application | null;
    remember(folder, body);
    return app;
  } catch {
    return null;
  }
}

export function writeApplication(folder: string, app: Application): void {
  const body = JSON.stringify(app, null, 2) + '\n';
  fs.writeFileSync(path.join(folder, FILE), body);
  remember(folder, body);
}

/** From the index (app-index.ts), read from the disk the first time; throws when the file cannot be read or parsed. */
function readIndexed(folder: string): Application | null {
  let body = indexed(folder);
  if (body === undefined) {
    try {
      body = fs.readFileSync(path.join(folder, FILE), 'utf8');
      JSON.parse(body);
    } catch (e) {
      if (!isMissing(e)) throw e;
      body = null;
    }
    remember(folder, body);
  }
  return body === null ? null : JSON.parse(body);
}

/** At the companion's start: application.json changed by hand. */
export const resyncApplications = (rootDir: string) => resyncIndex(rootDir, FILE);

/** Every application, and the folders whose application.json is there but cannot be read now (a missing root is one). */
export function scanApplications(rootDir: string): { apps: ApplicationRef[]; unreadable: string[] } {
  const apps: ApplicationRef[] = [];
  const unreadable: string[] = [];
  if (!fs.existsSync(rootDir)) return { apps, unreadable: [rootDir] };
  for (const name of fs.readdirSync(rootDir))
    try {
      const folder = path.join(rootDir, name);
      const app = readIndexed(folder);
      if (app) apps.push({ folder, app });
    } catch (e) {
      if (!isMissing(e)) unreadable.push(name);
    }
  return { apps, unreadable };
}

export const listApplications = (rootDir: string) => scanApplications(rootDir).apps;

// application.json comes from the index (app-index.ts), the folder's vacancy.md is kept in memory, as the shingles
// it is compared by (built once, not on every lookup): /mnt/c is slow from WSL, and a stat costs about as much as a read.
// The companion replaces vacancy.md only when it rebuilds the resume copy, and changes cvSessionId right after, so that
// is part of the key.
const savedTexts = new Map<string, Set<string>>();

/** After the folder's vacancy.md was changed by hand (edit.ts). */
export function forgetSavedText(folder: string): void {
  for (const key of savedTexts.keys()) if (key.startsWith(`${folder}|`)) savedTexts.delete(key);
}

/** Shingles of the folder's vacancy text; null without vacancy.md (not remembered: it may appear later). */
function vacancyShingles({ folder, app }: ApplicationRef): Set<string> | null {
  const key = `${folder}|${app.createdAt}|${app.cvSessionId ?? ''}`;
  let text = savedTexts.get(key);
  if (text === undefined) {
    const md = path.join(folder, 'vacancy.md');
    if (!fs.existsSync(md)) return null;
    text = shingles(savedDescription(fs.readFileSync(md, 'utf8')));
    savedTexts.set(key, text);
  }
  return text;
}

/**
 * The application of this vacancy: one that already lists one of the sessions, else one with the same
 * canonical URL or a near-identical vacancy text. `apps`: the list when it has been read already (the disk is slow).
 */
export function findApplication(
  rootDir: string,
  q: { sessionIds: string[]; url: string; description: string },
  apps = listApplications(rootDir),
): ApplicationRef | null {
  const bySession = apps.find((a) => a.app.sessionIds.some((id) => q.sessionIds.includes(id)));
  if (bySession) return bySession;
  const url = canonicalUrl(q.url);
  const byUrl = apps.find((a) => hasAddress(a, url));
  if (byUrl) return byUrl;
  const wanted = shingles(q.description);
  for (const a of apps) {
    const text = vacancyShingles(a);
    if (text && shingleSimilarity(wanted, text) >= SAME_SIMILARITY) return a;
  }
  return null;
}

const p2 = (n: number) => String(n).padStart(2, '0');
/** Local time as in the folders' names: "2026-11-24 1157". */
export const folderStamp = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}${p2(d.getMinutes())}`;

/** Folder name: "<Company> (<Position>) 2026-11-24 1157"; the time keeps two vacancies apart. */
export function applicationFolderName(company: string, title: string, at = new Date()): string {
  const clean = (s: string) => s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  const base = `${clean(company) || 'Компания'} (${clean(title) || 'Позиция'})`.slice(0, 140).replace(/[. ]+$/, '');
  return `${base} ${folderStamp(at)}`;
}

/** A new vacancy folder under this name; another one of the same company and title in the same minute is numbered. */
export function makeFolder(rootDir: string, name: string): string {
  let folder = path.join(rootDir, name);
  for (let n = 2; fs.existsSync(folder); n++) folder = path.join(rootDir, `${name} (${n})`);
  fs.mkdirSync(folder, { recursive: true });
  return folder;
}

export function updateApplication(folder: string, change: (app: Application) => void): Application {
  const app = readApplication(folder);
  if (!app) throw new Error(tr('В папке вакансии нет application.json.', 'The vacancy folder has no application.json.'));
  change(app);
  sentByProof(app); // every change of the letters or of the mark
  writeApplication(folder, app);
  return app;
}

/**
 * A click made now, or (`waited`) earlier in the extension: then a later change made here wins. `when`: the date the user
 * gave it (a click now, of an event of another time).
 */
export const setMark = (folder: string, m: Pick<Mark, 'kind' | 'value' | 'at'>, waited = false, when?: string) =>
  updateApplication(folder, (app) => {
    (waited ? applyMark : applyClick)(app, m);
    if (when && m.value) app[`${m.kind}At`] = when;
  });

/** "Принять все правки" is done. */
export const setReady = (folder: string) =>
  updateApplication(folder, (app) => {
    app.readyAt = new Date().toISOString();
    if (app.status !== 'applied') app.status = 'ready';
  });
