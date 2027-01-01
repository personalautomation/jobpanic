// «Новый отклик» (the user's decision, 2027-01-01): a vacancy applied to before, posted again (or analysed again to apply once
// more), gets a folder of its own. The analyses made after the sending go there with their addresses and forms; the application
// sent keeps its resume, date, letters and notes as they were. Only by the button: an analysis by itself never makes one.
import path from 'node:path';
import { matchAddress } from '../../shared/match.ts';
import { analysedAfterSent } from '../../shared/marks.ts';
import { canonicalUrl } from '../../shared/urls.ts';
import { type Application, type ApplicationRef, applicationFolderName, listing, makeFolder, setVacancyText, updateApplication, vacancyId, writeApplication } from './applications.ts';
import { refreshMainUrl } from './main-url.ts';
import { metaOf, sessionText } from './session-docs.ts';
import { store, write } from './store.ts';
import { savedSessions } from './vacancy-match.ts';

/** The new application's folder is made with its resume (`noFolder`, prepareCv). Returns the folder of the one sent; null when there is nothing to start anew (a second click). */
export function applyAgain(o: { sessionDir: string; rootDir: string; apps: ApplicationRef[] }): string | null {
  const id = path.basename(o.sessionDir);
  const sessionsDir = path.dirname(o.sessionDir);
  const old = listing(o.apps, id);
  const ids = old ? analysedAfterSent(old.app) : [];
  if (!old || !ids.includes(id)) return null;
  const { title } = metaOf(o.sessionDir);
  const addresses = (of: string[]) => savedSessions(sessionsDir).filter((s) => of.includes(s.id)).map(matchAddress).filter((u): u is string => !!u);
  const urls = [...new Map(addresses(ids).map((u) => [canonicalUrl(u) || u, u])).values()];
  const kept = addresses(old.app.sessionIds.filter((x) => !ids.includes(x))).map(canonicalUrl);
  // The same address may be of both: the new one is found first (listApplications).
  const gone = urls.map(canonicalUrl).filter((u) => u && !kept.includes(u));
  const { company, companies, location } = old.app;
  const folder = makeFolder(o.rootDir, applicationFolderName(company, title || old.app.title), false);
  const app: Application = {
    createdAt: new Date().toISOString(), again: true, noFolder: true, company, ...(companies && { companies }), ...(location && { location }),
    title: title || old.app.title, position: title || old.app.title, urls, sessionIds: ids, cvFile: '', status: 'prepared',
  };
  write(() => {
    updateApplication(old.folder, (a) => {
      a.sessionIds = a.sessionIds.filter((x) => !ids.includes(x));
      a.urls = a.urls.filter((u) => !gone.includes(canonicalUrl(u)));
      if (!a.urls.includes(a.pickedUrl ?? '')) delete a.pickedUrl;
    });
    writeApplication(folder, app);
    setVacancyText(folder, sessionText(o.sessionDir));
    const move = store().prepare("UPDATE form SET vacancy_id = ? WHERE vacancy_id = ? AND json_extract(body, '$.sessionId') = ?");
    for (const x of ids) move.run(vacancyId(folder)!, vacancyId(old.folder)!, x);
  });
  for (const f of [old.folder, folder]) refreshMainUrl(f, sessionsDir);
  return old.folder;
}
