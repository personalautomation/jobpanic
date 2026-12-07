// "The same vacancy as…" (the user's decision, 2026-12-04): two rows of one vacancy (a LinkedIn copy and the employer's
// page, a recruiter's post) joined by hand. The one without a folder joins the folder of the other: its analyses and
// their addresses go into that application.json, so every page of it finds that folder and its status. Two folders are
// not merged (their resumes, letters and forms would have to be): the user is told to do it by hand.
import { tr } from '../../shared/i18n.ts';
import { canonicalUrl, sameLink } from '../../shared/urls.ts';
import { type Application, type ApplicationRef, hasAddress, listing, updateApplication } from './applications.ts';
import { setMainUrl } from './main-url.ts';
import { savedSessions, vacancyGroup } from './vacancy-match.ts';

/**
 * The folder that lists the analysis or has its address, as the dashboard groups rows: not one found by its text or its
 * group (the page's own lookup), or a row shown without a folder could not be joined.
 */
export function listingFolder(apps: ApplicationRef[], sessionsDir: string, id: string): ApplicationRef | undefined {
  const url = savedSessions(sessionsDir).find((s) => s.id === id)?.url ?? '';
  return listing(apps, id) ?? apps.find((a) => hasAddress(a, url));
}

/** `loose`: the analysis (any of its group) without a folder; `ref`: the folder of the other vacancy; `apps`: all of them. */
export function joinVacancy(ref: ApplicationRef, loose: string, sessionsDir: string, apps: ApplicationRef[]): Application {
  const elsewhere = (id: string, url: string) => apps.some((a) => a.folder !== ref.folder && (a.app.sessionIds.includes(id) || hasAddress(a, canonicalUrl(url))));
  const sessions = vacancyGroup(sessionsDir, [loose]).sessions.filter((s) => !elsewhere(s.id, s.url));
  if (!sessions.length) throw new Error(tr('Анализы этой вакансии не найдены или уже в другой папке.', 'The analyses of this vacancy were not found, or are in another folder already.'));
  return updateApplication(ref.folder, (app) => {
    for (const s of sessions) {
      if (!app.sessionIds.includes(s.id)) app.sessionIds.push(s.id);
      if (s.address && !app.urls.some((u) => sameLink(u, s.address))) app.urls.push(s.address);
    }
    setMainUrl(ref.folder, app, sessionsDir);
  });
}

/** One more page of the vacancy (a repeat the user called its duplicate): kept in its folder, the main link made again. */
export function addAddress(ref: ApplicationRef, url: string, sessionsDir: string): Application {
  return updateApplication(ref.folder, (app) => {
    const key = canonicalUrl(url) || url;
    if (app.urls.some((u) => sameLink(u, key))) return;
    app.urls.push(key);
    setMainUrl(ref.folder, app, sessionsDir);
  });
}

export const bothHaveFolders = () =>
  new Error(tr('У обеих вакансий есть папки отклика: объединить их можно только вручную.', 'Both vacancies have application folders: they can only be merged by hand.'));
export const neitherHasFolder = () =>
  new Error(tr('Ни у одной из вакансий нет папки отклика: сначала «📄 Резюме» или «Отклик отправлен» у одной из них.', 'Neither vacancy has an application folder: first “📄 Resume” or “Application sent” on one of them.'));
