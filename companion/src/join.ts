// "The same vacancy as…" (the user's decision, 2026-12-04): two rows of one vacancy (a LinkedIn copy and the employer's
// page, a recruiter's post) joined by hand. The one without a folder joins the folder of the other: its analyses and
// their addresses go into that application, so every page of it finds that folder and its status. Of two folders (the
// user's decision, 2026-12-16) the one of the page joined becomes a duplicate of the other (`duplicateOf`, in no list):
// what is tracked goes to the other (analyses, addresses and letters move; notes, Telegram, the company's names; marks, a location and a main link by hand the other has not; its
// resume and cover letter copied when the other has none); its forms and files stay with it. Removing the vacancy moves its duplicates' folders along (remove.ts).
import { isNamed, namesGiven, sameCompany } from '../../shared/company.ts';
import { matchAddress } from '../../shared/match.ts';
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../../shared/i18n.ts';
import { canonicalUrl, sameLink } from '../../shared/urls.ts';
import { type Application, type ApplicationRef, hasAddress, listing, masterLines, onDisk, setMasterLines, updateApplication, writeApplication } from './applications.ts';
import { letterFiles } from './cover-letter.ts';
import { store, write } from './store.ts';
import { setMainUrl } from './main-url.ts';
import { savedSessions, vacancyGroup } from './vacancy-match.ts';

/**
 * The folder that lists the analysis or has its address, as the dashboard groups rows: not one found by its text or its
 * group (the page's own lookup), or a row shown without a folder could not be joined.
 */
export function listingFolder(apps: ApplicationRef[], sessionsDir: string, id: string): ApplicationRef | undefined {
  const s = savedSessions(sessionsDir).find((x) => x.id === id);
  const url = s ? canonicalUrl(matchAddress(s)) : ''; // by the rules in effect
  return listing(apps, id) ?? apps.find((a) => hasAddress(a, url));
}

/** The company of the vacancy joined is another name of this one's (the user's decision, 2026-12-30): an employer behind a platform. */
function addName(app: Application, company = '') {
  if (isNamed(company) && !namesGiven(app).some((x) => sameCompany(x, company))) app.companies = [...(app.companies ?? []), company];
}

/** `loose`: the analysis (any of its group) without a folder; `ref`: the folder of the other vacancy; `apps`: all of them. */
export function joinVacancy(ref: ApplicationRef, loose: string, sessionsDir: string, apps: ApplicationRef[]): Application {
  const elsewhere = (id: string, url: string) => apps.some((a) => a.folder !== ref.folder && (a.app.sessionIds.includes(id) || hasAddress(a, canonicalUrl(url))));
  const sessions = vacancyGroup(sessionsDir, [loose]).sessions.filter((s) => !elsewhere(s.id, matchAddress(s))); // by the rules in effect
  if (!sessions.length) throw new Error(tr('Анализы этой вакансии не найдены или уже в другой папке.', 'The analyses of this vacancy were not found, or are in another folder already.'));
  onDisk(ref.folder);
  return updateApplication(ref.folder, (app) => {
    for (const s of sessions) {
      addName(app, s.company);
      if (!app.sessionIds.includes(s.id)) app.sessionIds.push(s.id);
      // Not the address of one kept apart (a collision of ids): another vacancy's too; it may be the main link only.
      const url = matchAddress(s);
      if (url && !app.urls.some((u) => sameLink(u, url))) app.urls.push(url);
    }
    setMainUrl(ref.folder, app, sessionsDir);
  });
}

/** One more page of the vacancy (a repeat the user called its duplicate): kept in its folder as given (it goes into an application: a key in lower case may open nothing), the main link made again. */
export function addAddress(ref: ApplicationRef, url: string, sessionsDir: string): Application {
  return updateApplication(ref.folder, (app) => {
    if (app.urls.some((u) => sameLink(u, url))) return;
    app.urls.push(url);
    setMainUrl(ref.folder, app, sessionsDir);
  });
}

const STATUS_RANK = { prepared: 0, ready: 1, applied: 2 } as const;
/** Each item once (by `key`, else whole). */
const joined = <T,>(a: T[] | undefined, b: T[] | undefined, key: (x: T) => string = (x) => JSON.stringify(x)): T[] | undefined => {
  if (!a?.length && !b?.length) return a ?? b;
  const out = [...(a ?? [])];
  for (const x of b ?? []) if (!out.some((y) => key(y) === key(x))) out.push(x);
  return out;
};

/** `dup`'s folder becomes a duplicate of `main`'s: what is tracked goes there (see the top). */
export function joinFolders(main: ApplicationRef, dup: ApplicationRef, sessionsDir: string): Application {
  onDisk(main.folder); // what is tracked would name files that are nowhere (one with `noFolder` gets only another such: routes/vacancy.ts)
  // Its resume, when the other has none (a folder made by a "sent" mark): sending it needs one. Only when it is there
  // (one copied by an earlier try that failed later is kept).
  const resume = !main.app.cvFile && dup.app.cvFile ? path.join(dup.folder, dup.app.cvFile) : '';
  const copied = !!resume && fs.existsSync(resume);
  // With the cover letter written for it.
  if (copied) for (const f of [dup.app.cvFile!, ...letterFiles(dup.folder)]) if (!fs.existsSync(path.join(main.folder, f))) fs.copyFileSync(path.join(dup.folder, f), path.join(main.folder, f));
  return write(() => {
    // Its analyses, addresses and letters leave it first: an analysis and a letter belong to one vacancy (store.ts).
    const d = dup.app;
    writeApplication(dup.folder, { ...d, sessionIds: [], urls: [], ...(d.mail && { mail: [] }), ...(d.emails && { emails: [] }), duplicateOf: path.basename(main.folder) });
    // Those joined to it before are the other's duplicates now.
    store()
      .prepare('UPDATE vacancy SET duplicate_of = (SELECT id FROM vacancy WHERE folder = ?) WHERE duplicate_of = (SELECT id FROM vacancy WHERE folder = ?)')
      .run(path.basename(main.folder), path.basename(dup.folder));
    // The resume's template lines go with it: the differences of earlier applications are read against them.
    const lines = copied ? masterLines(dup.folder) : null;
    if (lines) setMasterLines(main.folder, lines);
    return updateApplication(main.folder, (a) => {
      if (copied) Object.assign(a, { cvFile: d.cvFile, cvSessionId: d.cvSessionId, masterFile: d.masterFile, chosenTemplate: d.chosenTemplate });
      for (const k of ['cvSessionId', 'masterFile', 'chosenTemplate'] as const) if (a[k] === undefined) delete a[k];
      a.manual ??= d.manual;
      if (a.manual === undefined) delete a.manual;
      a.sessionIds = joined(a.sessionIds, d.sessionIds)!;
      if (a.location === undefined && d.location !== undefined) a.location = d.location;
      if (d.mainUrl?.why === 'user' && a.mainUrl?.why !== 'user') a.mainUrl = d.mainUrl;
      for (const c of namesGiven(d)) addName(a, c);
      a.urls = joined(a.urls, d.urls, (u) => canonicalUrl(u) || u)!;
      a.mail = joined(a.mail, d.mail, (m) => m.id)?.sort((x, y) => x.date.localeCompare(y.date));
      a.emails = joined(a.emails, d.emails, (e) => e.address.toLowerCase());
      a.emailsRemoved = joined(a.emailsRemoved, d.emailsRemoved);
      a.notes = joined(a.notes, d.notes, (n) => n.id);
      a.emailDrafts = joined(a.emailDrafts, d.emailDrafts);
      a.meetings = joined(a.meetings, d.meetings);
      if (d.telegram) {
        const t = (a.telegram ??= {});
        for (const k of ['sent', 'contacts', 'removed', 'chats'] as const) (t as Record<string, unknown[] | undefined>)[k] = joined(t[k] as unknown[], d.telegram[k] as unknown[]);
      }
      // A mark only the duplicate has: as it is there.
      for (const k of ['applied', 'interview', 'rejected'] as const)
        if (d[`${k}At`] && !a[`${k}At`]) {
          a[`${k}At`] = d[`${k}At`];
          a[`${k}ChangedAt`] = d[`${k}ChangedAt`];
          if (k === 'applied') a.appliedBy = d.appliedBy;
        }
      if (STATUS_RANK[d.status] > STATUS_RANK[a.status]) a.status = d.status;
      a.readyAt ??= d.readyAt;
      a.outcome ??= d.outcome;
      a.turn ??= d.turn;
      a.interviewRounds ??= d.interviewRounds;
      for (const k of ['mail', 'emails', 'emailsRemoved', 'notes', 'emailDrafts', 'meetings'] as const) if (a[k] === undefined) delete a[k];
      setMainUrl(main.folder, a, sessionsDir);
    });
  });
}

export const neitherHasFolder = () =>
  new Error(tr('Ни у одной из вакансий нет папки отклика: сначала «📄 Резюме» или «Отклик отправлен» у одной из них.', 'Neither vacancy has an application folder: first “📄 Resume” or “Application sent” on one of them.'));
