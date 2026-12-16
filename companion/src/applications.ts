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
import { savedDescription } from './vacancy-match.ts';
import { readIn, readInAll, store, write } from './store.ts';
import { tr } from '../../shared/i18n.ts';

/** A vacancy folder's application: a row of the database (store.ts), application.json until 2026-12-16. */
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
  /** The folder (its name) of the same vacancy this one was joined to (join.ts): then this one is in no list. */
  duplicateOf?: string;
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

// Kept in the database (store.ts, docs/storage.md), by the folder's name: the folder is under the root, which may be moved.
// Its analyses and letters are in tables of their own (each of one vacancy only: a second one is refused); the rest of it
// is its `body`; its text is `vacancy_text`. A folder renamed or deleted by hand keeps its row under the old name: said at
// the start (server.ts), never made again (mail-save.ts). A removed vacancy keeps its row, marked (`removeApplication`).
const nameOf = (folder: string) => path.basename(folder);

/** The applications of the vacancies `where` picks (`v` is the vacancy), with what links them, by folder name. */
function load(where: string, ...args: string[]): { name: string; app: Application }[] {
  const d = store();
  const rows = d.prepare(`SELECT v.id, v.folder, m.folder AS main, v.body FROM vacancy v LEFT JOIN vacancy m ON m.id = v.duplicate_of WHERE ${where} ORDER BY v.folder`).all(...args) as { id: number; folder: string; main: string | null; body: string }[];
  // A removed one's body has its analyses and letters (`removeApplication`); the others' are in their tables.
  const byId = new Map(rows.map((r) => [r.id, { name: r.folder, app: { urls: [], sessionIds: [], ...JSON.parse(r.body), ...(r.main && { duplicateOf: r.main }) } as Application }]));
  const children = (table: string, cols: string) =>
    d.prepare(`SELECT vacancy_id AS id, ${cols} FROM ${table} WHERE vacancy_id IN (SELECT id FROM vacancy v WHERE ${where}) ORDER BY vacancy_id, n`).all(...args) as { id: number; [k: string]: string | number }[];
  for (const r of children('vacancy_session', 'session_id')) byId.get(r.id)!.app.sessionIds.push(r.session_id as string);
  for (const r of children('letter', 'body')) (byId.get(r.id)!.app.mail ??= []).push(JSON.parse(r.body as string));
  return [...byId.values()];
}

/** Of a removed vacancy too (its name is taken: makeFolder). */
export const readApplication = (folder: string): Application | null => load('v.folder = ?', nameOf(folder))[0]?.app ?? null;

/** Every application (not those that are a duplicate of another: join.ts, nor a removed one), by folder name. */
export const listApplications = (rootDir: string): ApplicationRef[] =>
  load('v.duplicate_of IS NULL AND v.removed_at IS NULL').map(({ name, app }) => ({ folder: path.join(rootDir, name), app }));

/** Refuses a folder renamed or deleted by hand (the user's decision, 2026-12-16): what is put there would be nowhere. */
export function onDisk(folder: string): void {
  if (!fs.existsSync(folder)) throw new Error(tr(`Папки ${path.basename(folder)} нет на диске: её переименовали или удалили.`, `The folder ${path.basename(folder)} is not on the disk: it was renamed or deleted.`));
}

/** The names of every vacancy's folder, duplicates too. */
export const allFolders = (): string[] => (store().prepare('SELECT folder FROM vacancy WHERE removed_at IS NULL').all() as { folder: string }[]).map((r) => r.folder);

/** The folders joined to this one as its duplicates. */
export const duplicatesOf = (folder: string): string[] =>
  load('v.removed_at IS NULL AND v.duplicate_of = (SELECT id FROM vacancy WHERE folder = ?)', nameOf(folder)).map((r) => path.join(path.dirname(folder), r.name));

const refused = (e: unknown): never => {
  const m = (e as Error)?.message ?? '';
  if (m.includes('vacancy_session.session_id'))
    throw new Error(tr('Этот анализ уже в папке другой вакансии: объедините их («🔗 Дубликат»).', 'This analysis is in another vacancy\'s folder already: join them (“🔗 Duplicate”).'));
  if (m.includes('letter.message_id')) throw new Error(tr('Это письмо уже привязано к другой вакансии.', 'This letter is linked to another vacancy already.'));
  throw e;
};

export function writeApplication(folder: string, app: Application): void {
  const { sessionIds, mail, duplicateOf, ...rest } = app;
  // An empty list stays a list (`mail: []` is not "never checked").
  const body = JSON.stringify({ ...rest, ...(mail && { mail: [] }) });
  try {
    write(() => {
      const d = store();
      const main = duplicateOf ? (d.prepare('SELECT id FROM vacancy WHERE folder = ?').get(duplicateOf) as { id: number } | undefined)?.id : null;
      if (main === undefined) throw new Error(`${duplicateOf}: ${tr('папка, дублем которой это помечено, не найдена', 'the folder this is marked a duplicate of was not found')}`);
      const { id } = d
        .prepare('INSERT INTO vacancy (folder, duplicate_of, body) VALUES (?, ?, ?) ON CONFLICT(folder) DO UPDATE SET duplicate_of = excluded.duplicate_of, body = excluded.body RETURNING id')
        .get(nameOf(folder), main, body) as { id: number };
      for (const t of ['vacancy_session', 'letter']) d.prepare(`DELETE FROM ${t} WHERE vacancy_id = ?`).run(id);
      const session = d.prepare('INSERT INTO vacancy_session (session_id, vacancy_id, n) VALUES (?, ?, ?)');
      sessionIds?.forEach((x, n) => session.run(x, id, n));
      const letter = d.prepare('INSERT INTO letter (message_id, vacancy_id, n, thread_id, date, body) VALUES (?, ?, ?, ?, ?, ?)');
      mail?.forEach((x, n) => letter.run(x.id, id, n, x.threadId, x.date, JSON.stringify(x)));
    });
  } catch (e) {
    refused(e);
  }
}

/**
 * A removed vacancy (remove.ts): its row stays, marked, out of every list, with its text and forms; its analyses and
 * letters go into its body, so that each may belong to another vacancy later (a thread linked again by hand).
 */
export function removeApplication(folder: string, at: string): void {
  const app = readApplication(folder);
  if (!app) return;
  const { duplicateOf: _, ...body } = app;
  write(() => {
    const d = store();
    const { id } = d.prepare('SELECT id FROM vacancy WHERE folder = ?').get(nameOf(folder)) as { id: number };
    for (const t of ['vacancy_session', 'letter']) d.prepare(`DELETE FROM ${t} WHERE vacancy_id = ?`).run(id);
    d.prepare('UPDATE vacancy SET removed_at = ?, body = ? WHERE id = ?').run(at, JSON.stringify(body), id);
  });
}

const FILE = 'application.json';

/**
 * At the start: application.json found in a folder of the root (one made before the database) is read in, replacing its
 * row, and removed. Synchronous: nothing must look for a folder meanwhile.
 * One that cannot be read, or whose analysis or letter is another vacancy's, is left and said in the journal.
 */
export function importApplications(rootDir: string): void {
  let names: string[];
  try {
    names = fs.readdirSync(rootDir);
  } catch {
    return; // no root (yet)
  }
  const files = names.map((name) => ({ name, file: path.join(rootDir, name, FILE) })).filter(({ file }) => fs.existsSync(file) || fs.existsSync(`${file}.importing`));
  // A duplicate after the folder it names.
  const isDup = (f: { file: string }) => {
    try {
      return !!JSON.parse(fs.readFileSync(fs.existsSync(f.file) ? f.file : `${f.file}.importing`, 'utf8')).duplicateOf;
    } catch {
      return false;
    }
  };
  for (const { name, file } of files.sort((a, b) => Number(isDup(a)) - Number(isDup(b))))
    readIn(file, (text) => writeApplication(path.join(rootDir, name), JSON.parse(text)));
}

const FOLDER_TEXT = 'vacancy.md'; // where the text was before the database, read in at the start (`importVacancyTexts`)

/** The vacancy's text (as vacancy.md had it: «## Описание» is what the readers split on), null when it has none. */
export function vacancyText(folder: string): string | null {
  const row = store().prepare('SELECT t.text FROM vacancy_text t JOIN vacancy v ON v.id = t.vacancy_id WHERE v.folder = ?').get(nameOf(folder)) as { text: string } | undefined;
  return row?.text ?? null;
}

/** Of a vacancy whose row is written. */
export function setVacancyText(folder: string, text: string): void {
  const row = store().prepare('SELECT id FROM vacancy WHERE folder = ?').get(nameOf(folder)) as { id: number } | undefined;
  if (!row) throw new Error(`${nameOf(folder)}: ${tr('вакансия не найдена', 'the vacancy was not found')}`);
  write(() => store().prepare('INSERT INTO vacancy_text (vacancy_id, text) VALUES (?, ?) ON CONFLICT(vacancy_id) DO UPDATE SET text = excluded.text').run(row.id, text));
  savedTexts.delete(folder);
}

/** The lines of the template the folder's resume copy was made from (`CvLine[]`, cv-diff.ts), null when not kept. */
export function masterLines<T>(folder: string): T | null {
  const row = store().prepare('SELECT m.lines FROM vacancy_master m JOIN vacancy v ON v.id = m.vacancy_id WHERE v.folder = ?').get(nameOf(folder)) as { lines: string } | undefined;
  return row ? (JSON.parse(row.lines) as T) : null;
}

/** Of a vacancy whose row is written. */
export function setMasterLines(folder: string, lines: unknown): void {
  const row = store().prepare('SELECT id FROM vacancy WHERE folder = ?').get(nameOf(folder)) as { id: number } | undefined;
  if (!row) throw new Error(`${nameOf(folder)}: ${tr('вакансия не найдена', 'the vacancy was not found')}`);
  write(() => store().prepare('INSERT INTO vacancy_master (vacancy_id, lines) VALUES (?, ?) ON CONFLICT(vacancy_id) DO UPDATE SET lines = excluded.lines').run(row.id, JSON.stringify(lines)));
}

/**
 * At each start, of the folders whose vacancy has no text yet (one made before the database, or whose application.json
 * was just read in; the others cost nothing on the slow disk): vacancy.md and master.json read in and removed;
 * analysis-session.txt, which only listed the analyses (the vacancy's page lists them), removed.
 */
export function importVacancyTexts(all: string[]): void {
  const texted = new Set((store().prepare('SELECT v.folder FROM vacancy v JOIN vacancy_text t ON t.vacancy_id = v.id').all() as { folder: string }[]).map((r) => r.folder));
  const folders = all.filter((f) => !texted.has(nameOf(f)));
  readInAll(folders.map((f) => path.join(f, FOLDER_TEXT)), (file, text) => setVacancyText(path.dirname(file), text));
  readInAll(folders.map((f) => path.join(f, 'master.json')), (file, text) => setMasterLines(path.dirname(file), JSON.parse(text)));
  for (const f of folders)
    try {
      fs.rmSync(path.join(f, 'analysis-session.txt'), { force: true });
    } catch {} // held: harmless, nothing reads it
}

// The shingles each text is compared by, built once (not on every lookup); a text set anew forgets them.
const savedTexts = new Map<string, Set<string> | null>();

function vacancyShingles({ folder }: ApplicationRef): Set<string> | null {
  if (!savedTexts.has(folder)) {
    const text = vacancyText(folder);
    savedTexts.set(folder, text === null ? null : shingles(savedDescription(text)));
  }
  return savedTexts.get(folder)!;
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
  // Nor the name of a row whose folder is gone (renamed by hand): it would be taken for this one.
  for (let n = 2; fs.existsSync(folder) || readApplication(folder); n++) folder = path.join(rootDir, `${name} (${n})`);
  fs.mkdirSync(folder, { recursive: true });
  return folder;
}

export function updateApplication(folder: string, change: (app: Application) => void): Application {
  const app = readApplication(folder);
  if (!app) throw new Error(tr('Отклик этой папки не найден.', 'The application of this folder was not found.'));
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
