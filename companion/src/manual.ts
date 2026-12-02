// An application sent without JobPanic, added by the user: a vacancy folder as any other, only without a resume. When the
// vacancy was analysed, it gets the folder of that analysis. Otherwise its own id stands for an analysis's
// (`sessionIds`): everything finds a folder by those (its page, marks, letters, notes).
import fs from 'node:fs';
import path from 'node:path';
import { sameCompany } from '../../shared/company.ts';
import { emailsIn } from '../../shared/mail-address.ts';
import type { ManualAdded, ManualApplication, ManualChoice } from '../../shared/manual.ts';
import { applyClick } from '../../shared/marks.ts';
import { type Application, type ApplicationRef, applicationFolderName, findApplication, scanApplications, updateApplication, writeApplication } from './applications.ts';
import { applicationOf, ensureApplication } from './cv.ts';
import { addEmails } from './mail-contacts.ts';
import { findMatches, mustBeComplete } from './vacancy-match.ts';

const line = (s: string) => s.replace(/\s+/g, ' ').trim();

function newFolder(rootDir: string, company: string, title: string, m: ManualApplication): ApplicationRef {
  const name = applicationFolderName(company, title, new Date(m.appliedAt));
  let folder = path.join(rootDir, name);
  for (let n = 2; fs.existsSync(folder); n++) folder = path.join(rootDir, `${name} (${n})`);
  fs.mkdirSync(folder, { recursive: true });
  // As of an analysis (see saveSession): repeats are found by it, and letters by the addresses in it.
  fs.writeFileSync(path.join(folder, 'vacancy.md'), `# ${title}\n\n${company}\n\nURL: ${m.url}\nИсточник текста: manual\n\n## Шапка\n\n\n\n## Описание\n\n${m.text.trim()}\n`);
  const app: Application = {
    createdAt: new Date().toISOString(), company, title, position: title, urls: m.url ? [m.url] : [], sessionIds: [m.id], cvFile: '', status: 'prepared', manual: m.id,
  };
  return { folder, app };
}

/**
 * `exists`: there is an application of this vacancy (the same address or text, or the same company and title), and the
 * user has not said what to do (`choice`).
 */
export function addManual(o: { rootDir: string; sessionsDir: string; masterCvDir: string }, m: ManualApplication, choice?: ManualChoice): ManualAdded<ApplicationRef> {
  const { apps, unreadable } = scanApplications(o.rootDir);
  const added = apps.find((a) => a.app.manual === m.id);
  if (added) return { application: added };
  mustBeComplete(unreadable); // it may be one of those
  const company = line(m.company);
  const title = line(m.title);
  const page = { url: m.url, description: m.text };
  const analysed = findMatches(o.sessionsDir, page).find((x) => x.same)?.sessionId;
  const sessionDir = analysed && path.join(o.sessionsDir, analysed);
  const existing =
    findApplication(o.rootDir, { sessionIds: [], ...page }, apps) ??
    (sessionDir ? applicationOf(sessionDir, o.rootDir, apps) : null) ??
    // Only asked about, so a name that may be no name (see sameCompany) counts too when it is written the same.
    apps.find((a) => (sameCompany(a.app.company, company) || line(a.app.company).toLowerCase() === company.toLowerCase()) && line(a.app.title).toLowerCase() === title.toLowerCase());
  if (existing && !choice) return { exists: existing };
  const ref =
    existing && choice === 'existing' ? existing
    : sessionDir && !existing ? ensureApplication({ ...o, sessionDir, apps, found: null })
    : newFolder(o.rootDir, company, title, m);
  // The time it was sent, unless it is known already.
  const at = new Date(Math.min(Date.parse(m.appliedAt), Date.now())).toISOString();
  const change = (a: Application) => {
    a.manual ??= m.id;
    // Also over a "sent" only proof set (sentByProof): the user says so now, and their date is the time of
    // sending (a letter's date never is). One the user marked before keeps its time.
    if (a.status !== 'applied' || a.appliedBy) applyClick(a, { kind: 'applied', value: true, at });
    const emails = addEmails(a.emails ?? [], emailsIn(m.emails).join(' '), 'vacancy', []);
    if (emails.length) a.emails = emails;
    if (m.note.trim() && !a.notes?.some((n) => n.id === m.id)) a.notes = [...(a.notes ?? []), { id: m.id, at: new Date().toISOString(), text: m.note.trim() }];
  };
  if (ref.app.sessionIds.includes(m.id)) {
    // A new one: written once, with everything in it.
    change(ref.app);
    writeApplication(ref.folder, ref.app);
  } else ref.app = updateApplication(ref.folder, change);
  return { application: ref };
}
