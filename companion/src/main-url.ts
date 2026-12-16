// The vacancy's main link, shown everywhere its link is: kept in application.json, since its inputs (each analysis's
// source.json, the forms) are too many files to read for every list. Made again for one folder where they change.
import fs from 'node:fs';
import path from 'node:path';
import type { SourceResult } from '../../shared/source.ts';
import { type MainUrl, canonicalUrl, isAtsHost, isLink, sameLink } from '../../shared/urls.ts';
import { errorText } from '../../shared/problems.ts';
import { type Application, hasAddress, listApplications, readApplication, writeApplication } from './applications.ts';
import { readSource } from './source.ts';
import { savedSessions } from './vacancy-match.ts';

/** An analysis of the vacancy: its page as captured, the aggregator's analysis it was opened from, its search for the original. */
export interface Page {
  id: string;
  url: string;
  sourceOf?: string;
  source?: SourceResult | null;
}

/**
 * The confirmed original posting: the page of an analysis opened from an aggregator's (only once the texts matched; not
 * one another original was found from), the original a search confirmed, or a page on an ATS. Else the newest form's page
 * (the application was sent from it), only when it is one of the vacancy's pages (a form's frame or step address is not),
 * else the first page.
 * Never an unconfirmed candidate.
 */
export function chooseMainUrl(app: Pick<Application, 'urls'>, pages: Page[], forms: { url: string; startedAt: string }[]): MainUrl | undefined {
  const original =
    pages.find((p) => p.sourceOf && isLink(p.url) && !pages.some((q) => q.sourceOf === p.id))?.url ??
    pages.map((p) => (p.source?.status === 'found' ? p.source.url : p.source?.status === 'already_source' ? p.url : '')).find(isLink) ??
    app.urls.find((u) => isLink(u) && isAtsHost(u));
  if (original) return { url: original, why: 'original' };
  const own = (url: string) => app.urls.find((u) => isLink(u) && sameLink(u, url));
  const applied = [...forms].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).map((f) => own(f.url)).find(isLink);
  if (applied) return { url: applied, why: 'applied' };
  const first = app.urls.find(isLink);
  return first ? { url: first, why: 'first' } : undefined;
}

function formsOf(folder: string): { url: string; startedAt: string }[] {
  const dir = path.join(folder, 'forms');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).flatMap((name) => {
    try {
      const { url, startedAt } = JSON.parse(fs.readFileSync(path.join(dir, name, 'form.json'), 'utf8'));
      return [{ url, startedAt: startedAt ?? '' }];
    } catch {
      return []; // being written, or damaged
    }
  });
}

/**
 * Lists the folder's original among its addresses, as a folder is found by them (applicationOf): that page, opened in
 * any way and analysed again, then joins this folder. A confirmed original's text was this vacancy's, so its address
 * is this one vacancy's (as a `sameText` repeat; `namesOneJob` guards only a link whose text differs). Not one another
 * folder has (two folders of one vacancy: the user joins them); whether it was added.
 */
export function listOriginal(folder: string, app: Application, apps = listApplications(path.dirname(folder))): boolean {
  const url = app.mainUrl?.why === 'original' ? app.mainUrl.url : '';
  const key = canonicalUrl(url);
  if (!key || app.urls.some((u) => canonicalUrl(u) === key)) return false;
  if (apps.some((a) => a.folder !== folder && hasAddress(a, key))) return false;
  app.urls.push(url);
  return true;
}

/**
 * Sets `mainUrl` from the folder's analyses and forms; whether it changed. A new original is listed (listOriginal) only
 * when it becomes the main link: one the user took out of the addresses stays out. Reads a file per analysis and per form.
 */
export function setMainUrl(folder: string, app: Application, sessionsDir: string): boolean {
  const pages = savedSessions(sessionsDir)
    .filter((s) => app.sessionIds.includes(s.id))
    .map((s) => ({ id: s.id, url: s.address, sourceOf: s.sourceOf, source: readSource(path.join(sessionsDir, s.id)) }));
  const main = chooseMainUrl(app, pages, formsOf(folder));
  if (JSON.stringify(main) === JSON.stringify(app.mainUrl)) return false;
  if (main) app.mainUrl = main;
  else delete app.mainUrl;
  if (main?.why === 'original') listOriginal(folder, app);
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
