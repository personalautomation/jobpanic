// The vacancy's main link, shown everywhere its link is: kept in the application, since its inputs (each analysis's
// source.json, the forms) are too many to read for every list. Made again for one folder where they change.
import path from 'node:path';
import type { SourceResult } from '../../shared/source.ts';
import { type MainUrl, canonicalUrl, isAtsHost, isLink, namesOneJob, sameLink } from '../../shared/urls.ts';
import { errorText } from '../../shared/problems.ts';
import { type Application, type ApplicationRef, hasAddress, listApplications, readApplication, writeApplication } from './applications.ts';
import { formsOf } from './forms.ts';
import { readSource } from './source.ts';
import { savedSessions } from './vacancy-match.ts';

/** An analysis of the vacancy: its page as captured, the aggregator's analysis it was opened from, its search for the original. */
export interface Page {
  id: string;
  url: string;
  sourceOf?: string;
  source?: SourceResult | null;
  /** Kept apart (a collision of ids): its page is another vacancy's address too, never the original (which is listed). */
  apart?: boolean;
}

/**
 * The confirmed original posting: the page of an analysis opened from an aggregator's (only once the texts matched; not
 * one another original was found from), the original a search confirmed, or a page on an ATS. Else the newest form's page
 * (the application was sent from it), only when it is one of the vacancy's pages (a form's frame or step address is not),
 * else the first page. The original names the job (namesOneJob): never a list's address; the others prefer one that does.
 * Never an unconfirmed candidate.
 */
export function chooseMainUrl(app: Pick<Application, 'urls'>, pages: Page[], forms: { url: string; startedAt: string }[]): MainUrl | undefined {
  // Only an address that names the job: an ATS company's board, where a closed job's link leads, is a list.
  const job = (u: string | undefined): u is string => isLink(u) && namesOneJob(u);
  // A page kept apart is never the original (it would be listed): another vacancy's address too.
  const original =
    pages.find((p) => !p.apart && p.sourceOf && job(p.url) && !pages.some((q) => q.sourceOf === p.id))?.url ??
    pages.map((p) => (p.source?.status === 'found' ? p.source.url : p.source?.status === 'already_source' && !p.apart ? p.url : '')).find(job) ??
    app.urls.find((u) => job(u) && isAtsHost(u));
  if (original) return { url: original, why: 'original' };
  const own = (url: string) => app.urls.find((u) => isLink(u) && sameLink(u, url));
  // An address that names the job before a list's (a closed job's link that led to a board), a list's only when there is no other.
  const applied = [...forms].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).map((f) => own(f.url)).filter(isLink);
  const appliedUrl = applied.find(job) ?? applied[0];
  if (appliedUrl) return { url: appliedUrl, why: 'applied' };
  // Else its analyses' own pages: one kept apart (a collision of ids) is not among the addresses, which find folders.
  const first = app.urls.find(job) ?? app.urls.find(isLink) ?? pages.map((p) => p.url).find(isLink);
  return first ? { url: first, why: 'first' } : undefined;
}


/**
 * Lists the folder's original among its addresses, as a folder is found by them (applicationOf): that page, opened in
 * any way and analysed again, then joins this folder. A confirmed original's text was this vacancy's, so its address
 * is this one vacancy's (as a `sameText` repeat; `namesOneJob` guards only a link whose text differs). Not one another
 * folder has (two folders of one vacancy: the user joins them).
 */
export function listOriginal(folder: string, app: Application, url: string, apps?: ApplicationRef[]): void {
  const key = canonicalUrl(url);
  if (!key || hasAddress({ folder, app }, key) || (apps ?? listApplications(path.dirname(folder))).some((a) => a.folder !== folder && hasAddress(a, key))) return;
  app.urls.push(url);
}

/**
 * Sets `mainUrl` from the folder's analyses and forms; whether it changed. A new original is listed (listOriginal) only
 * when it becomes the main link: one the user took out of the addresses stays out. Reads a file per analysis and per form.
 */
export function setMainUrl(folder: string, app: Application, sessionsDir: string): boolean {
  const pages = savedSessions(sessionsDir)
    .filter((s) => app.sessionIds.includes(s.id))
    .map((s) => ({ id: s.id, url: s.address, sourceOf: s.sourceOf, source: readSource(path.join(sessionsDir, s.id)), apart: s.apart }));
  let main = chooseMainUrl(app, pages, formsOf(folder));
  // The user's pick stays, while it is one of the vacancy's addresses; an original confirmed after it is listed all the same.
  const picked = app.mainUrl?.why === 'user' && app.urls.includes(app.mainUrl.url) ? app.mainUrl : null;
  if (picked) {
    const original = main?.why === 'original' ? main.url : '';
    if (original && picked.original !== undefined && picked.original !== original) listOriginal(folder, app, original);
    main = { url: picked.url, why: 'user', original };
  }
  if (JSON.stringify(main) === JSON.stringify(app.mainUrl)) return false;
  if (main) app.mainUrl = main;
  else delete app.mainUrl;
  if (main?.why === 'original') listOriginal(folder, app, main.url);
  return true;
}

/** For one folder whose analyses, searches or forms changed. Never throws: the link is not worth a failed request. */
export function refreshMainUrl(folder: string, sessionsDir: string): void {
  try {
    const app = readApplication(folder);
    if (app && setMainUrl(folder, app, sessionsDir)) writeApplication(folder, app);
  } catch (e) {
    console.warn(`main link of ${path.basename(folder)} not chosen: ${errorText(e)}`);
  }
}
