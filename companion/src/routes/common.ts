/** Helpers of more than one group of routes. */
import { wordLink } from '../onedrive.ts';
import fs from 'node:fs';
import path from 'node:path';
import type { Context } from 'hono';
import { tr } from '../../../shared/i18n.ts';
import type { PostProcessed } from '../../../shared/analysis.ts';
import { type Application, type ApplicationRef, listApplications, listing, readApplication, setMark } from '../applications.ts';
import { findSession, savedSessions } from '../vacancy-match.ts';
import { apartAddress } from '../../../shared/match.ts';
import { type Mark, inOrder } from '../../../shared/marks.ts';
import { errorText, messageOf } from '../../../shared/problems.ts';
import { moveForms } from '../forms.ts';
import { refreshMainUrl } from '../main-url.ts';
import { readSource } from '../source.ts';
import { ownRoot } from '../store.ts';
import { DEFAULT_ROOT_DIR, DEFAULT_SESSIONS_DIR, toLinuxPath, toWindowsPath } from '../config.ts';
import { applicationOf, ensureApplication } from '../cv.ts';
import { closeDocument, closeFolderWindows } from '../word.ts';
import type { ContinueTarget } from '../launch.ts';
import type { LlmSettings } from '../llm.ts';
import { savedSettings } from '../saved-settings.ts';
import { isSessionId } from '../sessions.ts';
import { metaOf } from '../session-docs.ts';

export interface Folders {
  sessionsDir?: string;
  rootDir?: string;
  masterCvDir?: string;
  positionMinKeywords?: number;
  /** How Claude is called, for what depends on it beside the model: Gmail, the chat in Claude. */
  provider?: LlmSettings['provider'];
}

export interface Settings extends Folders, LlmSettings {
  provider: LlmSettings['provider'];
  /** Model for the web search step (falls back to `model`). */
  sourceModel?: string;
}

/** Position threshold from the settings; 0 is a valid value (added for one missing specific keyword), only a missing one falls back to 15. */
export const minKeywordsOf = (s?: Folders) => {
  const n = Number(s?.positionMinKeywords);
  return s?.positionMinKeywords != null && Number.isFinite(n) ? n : 15;
};

/** The provider of the request; a page of an older build names none: the settings kept. */
export const providerOf = (s?: Folders) => s?.provider ?? savedSettings()?.provider;

/** Where the chat in Claude opens: with `api` never by the subscription. */
export const claudeTarget = (s: Folders & { target?: ContinueTarget }) => (providerOf(s) === 'api' ? 'api' : (s.target ?? 'desktop'));

/** The root of the request, which must be the database's (store.ts, `ownRoot`). */
export const rootDirOf = (s?: Folders) => ownRoot(rootPathOf(s));
/** The root the settings name, whatever the database's. */
export const rootPathOf = (s?: Folders) => (s?.rootDir?.trim() ? toLinuxPath(s.rootDir) : DEFAULT_ROOT_DIR);
export const masterCvDirOf = (s?: Folders) =>
  s?.masterCvDir?.trim() ? toLinuxPath(s.masterCvDir) : path.join(rootPathOf(s), 'masterCV');

/** Session logs: explicit setting, else <root folder>/sessions, else the default under Downloads\\JobPanic. */
export const sessionsDirOf = (s?: Folders) => {
  if (s?.sessionsDir?.trim()) return toLinuxPath(s.sessionsDir);
  if (s?.rootDir?.trim()) return path.join(toLinuxPath(s.rootDir), 'sessions');
  return DEFAULT_SESSIONS_DIR;
};

/** A missing folder (e.g. the Windows disk is not there) is an error: nothing in it counts as deleted. */
export const noSessions = (c: Context) => c.json({ error: tr('Папка сессий не найдена.', 'The sessions folder was not found.') }, 503);

/** Only for showing: damaged files of an analysis must not fail an answer, which may be paid for already. */
export function shownFolder(...args: Parameters<typeof applicationOf>): ApplicationRef | null {
  try {
    return applicationOf(...args);
  } catch (e) {
    console.warn(`the folder of session ${path.basename(args[0])} not found: ${errorText(e)}`);
    return null;
  }
}

/** The answer of an earlier session, as its log has it. */
export function savedAnswer(sessionsDir: string, id: string) {
  const dir = path.join(sessionsDir, id);
  const processed = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8')) as PostProcessed;
  const meta = metaOf(dir);
  return {
    createdAt: meta.createdAt as string,
    url: meta.url as string,
    /** Kept apart (a collision of ids): its own address, which marks and finds nothing; else none. */
    apart: apartAddress({ url: meta.url as string, apart: meta.apart === true }),
    data: {
      sessionId: id,
      sessionPath: toWindowsPath(dir),
      clientId: meta.clientId as string | undefined,
      model: meta.model as string,
      ...processed,
      report: fs.readFileSync(path.join(dir, 'report.md'), 'utf8').trimEnd(),
      source: readSource(dir),
    },
  };
}

/** A source tab can name the aggregator's analysis by the extension's id: here it has the session's. */
export const sessionIdOf = (sessionsDir: string, id?: string) => (id ? (savedSessions(sessionsDir).find((s) => s.clientId === id)?.id ?? id) : undefined);

/** The vacancy folder of an analysis, for its forms; read once for all that are asked about. */
export function folderOfForms(settings: Folders, apps?: ApplicationRef[]) {
  const rootDir = rootDirOf(settings);
  return (id: string): string | null => {
    apps ??= listApplications(rootDir);
    const dir = path.join(sessionsDirOf(settings), id);
    const ref = listing(apps, id) ?? (isSessionId(id) && fs.existsSync(dir) ? shownFolder(dir, rootDir, apps) : null);
    return ref?.folder ?? null;
  };
}

/** A form's page may be the vacancy's main link. */
export const formPlaced = (settings: Folders) => (folder: string) => refreshMainUrl(folder, sessionsDirOf(settings));

/** After a vacancy folder was made, or got another analysis: the forms filled in before that. */
export const takeForms = (settings: Folders, apps?: ApplicationRef[]) => moveForms(folderOfForms(settings, apps), formPlaced(settings));

export function applyMarks(marks: Mark[], settings: Folders): { settled: Mark[]; applications: (Application & { folder: string })[] } {
  const sessionsDir = sessionsDirOf(settings);
  const rootDir = rootDirOf(settings);
  const now = Date.now();
  const settled: Mark[] = [];
  const marked = new Set<ApplicationRef>();
  let sentFailed = false;
  // Read once for all of them (the disk is slow), when the first one needs it; kept as the marks change it.
  let scan: ReturnType<typeof listApplications> | undefined;
  for (const m of inOrder(marks)) {
    try {
      const dir = findSession(sessionsDir, m.id);
      const apps = (scan ??= listApplications(rootDir));
      let ref = dir ? applicationOf(dir, rootDir, apps) : listing(apps, m.id);
      // As a direct click does: the analysis joins its folder, or the browser would not find the mark by it.
      if (dir && (ref || (m.kind === 'applied' && m.value))) ref = ensureApplication({ sessionDir: dir, rootDir, masterCvDir: masterCvDirOf(settings), apps, found: ref ?? null });
      if (ref) {
        ref.app = setMark(ref.folder, { kind: m.kind, value: m.value, at: new Date(Math.min(Date.parse(m.at), now)).toISOString() }, true);
        marked.add(ref);
      }
      // The folder may still come with the sent mark.
      else if (dir && m.kind !== 'applied' && sentFailed) throw new Error('no application folder yet');
      else if (m.value) console.warn(`mark ${m.kind} of ${m.id} dropped: ${dir ? 'no application folder' : 'the session was deleted'}`);
      settled.push(m);
    } catch (e) {
      sentFailed ||= m.kind === 'applied' && m.value;
      console.warn(`mark ${m.kind} of ${m.id} not applied: ${errorText(e)}`);
    }
  }
  if (marked.size) takeForms(settings, scan);
  return { settled, applications: withWindowsFolders([...marked]) };
}

/**
 * Explorer work on a vacancy folder (accept: Word + open the folder; applied: close its windows) runs one
 * job at a time in click order, so a close never misses or shuts the window an accept is opening.
 */
const folderQueue = new Map<string, Promise<unknown>>();
export function inFolderOrder<T>(folder: string, job: () => Promise<T>): Promise<T> {
  const run = (folderQueue.get(folder) ?? Promise.resolve()).then(job, job);
  const tail = run.catch(() => {});
  folderQueue.set(folder, tail);
  void tail.then(() => folderQueue.get(folder) === tail && folderQueue.delete(folder));
  return run;
}

/**
 * The resume went out: its folder window (opened by "Принять все правки") and the copy in Word are done.
 * Not awaited: PowerShell takes seconds, the answer must not wait for a best-effort cleanup.
 * Checked again when its turn comes: an un-mark sent meanwhile cancels the close.
 */
export function closeSent(folder: string): void {
  void inFolderOrder(folder, async () => {
    const applied = () => {
      const a = readApplication(folder);
      return a?.status === 'applied' ? a : null;
    };
    if (!applied()) return;
    await closeFolderWindows(folder);
    const now = applied(); // again: the Explorer close takes seconds
    if (now?.cvFile) await closeDocument(path.join(folder, now.cvFile));
  });
}

/** The request's JSON; none, or not JSON, is an empty object: every field is checked where it is used. */
export const bodyOf = <T extends object>(c: Context) => c.req.json<T>().catch(() => ({}) as T);

/** A JSON answer, or the error's text with 400 (it goes to the journal: an error here must never quote what the user typed, such as a phone, code or password). */
export const jsonOr400 = (run: (c: Context) => Promise<unknown>) => async (c: Context) => {
  try {
    return c.json(await run(c));
  } catch (e) {
    return c.json({ error: messageOf(e) }, 400);
  }
};

/** Rejects with `error` after `ms`: the panel waits for the answer. */
const brief = <T,>(p: Promise<T>, ms: number, error: string) => {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([p, new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error(error)), ms)))]).finally(() => clearTimeout(timer));
};

/** Telegram's answer, or an error after `ms`: the panel waits for it. */
export const fromTelegram = <T,>(p: Promise<T>, ms = 60_000) => brief(p, ms, tr('Telegram отвечает слишком долго.', 'Telegram answers too slowly.'));

/** An application as the extension gets it: with its folder as Windows shows it. */
/** The application as the extension gets it: its folder as Windows names it, and the copy's link for Word on the phone (onedrive.ts). */
export const withWindowsFolder = (folder: string, app: Application) => {
  const cvWordLink = app.cvFile ? wordLink(path.join(folder, app.cvFile)) : undefined;
  return { ...app, folder: toWindowsPath(folder), ...(cvWordLink && { cvWordLink }) };
};
export const withWindowsFolders = (refs: ApplicationRef[]) => refs.map(({ folder, app }) => withWindowsFolder(folder, app));

const noFolder = () => new Error(tr('У этой вакансии ещё нет папки отклика.', 'This vacancy has no application folder yet.'));

/** The vacancy folder that lists this session (history rows are joined to folders the same way). */
export function folderOfSession(s: Folders, id: string) {
  const ref = listing(listApplications(rootDirOf(s)), id);
  if (!ref) throw noFolder();
  return ref;
}

/** The analysis and the application a page is opened by: by the extension's id too. An application can list an analysis that was deleted. */
export function vacancyById(s: Folders, given: string, apps = listApplications(rootDirOf(s))): { id: string; ref: ApplicationRef | null; apps: ApplicationRef[] } {
  const sessionsDir = sessionsDirOf(s);
  const dir = listing(apps, given) ? null : findSession(sessionsDir, given);
  const id = dir ? path.basename(dir) : given;
  return { id, ref: (dir ? shownFolder(dir, rootDirOf(s), apps) : listing(apps, id)) ?? null, apps };
}

/** As pageFolder; a vacancy only analysed gets its row, without a folder on the disk (the user's decision, 2026-12-24: a letter needs only the database). */
export function pageVacancy(s: Folders, given: string): ApplicationRef {
  const { id, ref, apps } = vacancyById(s, given);
  if (ref) return ref;
  const dir = findSession(sessionsDirOf(s), id);
  if (!dir) throw noFolder();
  const made = ensureApplication({ sessionDir: dir, rootDir: rootDirOf(s), masterCvDir: masterCvDirOf(s), apps, noFolder: true });
  takeForms(s, apps);
  return made;
}

/** The folder of the vacancy's page, found as the page finds it (by any analysis of it, not only one it lists). */
export function pageFolder(s: Folders, id: string): ApplicationRef {
  const { ref } = vacancyById(s, id);
  if (!ref) throw noFolder();
  return ref;
}
