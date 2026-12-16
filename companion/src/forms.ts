// The application forms the user filled in while the panel was open, to learn to fill them in later: in the database
// (store.ts: `form`), each of its vacancy. A form whose vacancy has no folder yet waits with none (it never makes one: an
// application given up would look like a prepared one), as does one filled in without an analysis. `npm run export`
// prints them. Their pages, kept only to look at, are files by the form's id (`<root>\forms\<id>\`, the user's decision,
// 2026-12-16: large, decided by nobody, and the database is copied a minute after a change): linking a form moves no file.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { type FormRecord, type FormRequest, type SavedForm, mergeRequests } from '../../shared/forms.ts';
import { errorText } from '../../shared/problems.ts';
import { store, write } from './store.ts';

/** The vacancy folder of an analysis, null without one. */
type FolderOf = (sessionId: string) => string | null;
/** A form came into this vacancy: its page may be the vacancy's main link. */
type Placed = (folder: string) => void;

/** form.json of before: the analysis it was filled in for (its first), and the record. */
type Body = FormRecord & { sessionId?: string; company?: string; title?: string };

const vacancyOf = (folder: string) => (store().prepare('SELECT id FROM vacancy WHERE folder = ?').get(path.basename(folder)) as { id: number } | undefined)?.id;

/** Into the vacancy of its analysis, when that has a folder now: that folder (for `placed`, called by the caller after its transaction). */
function place(id: string, sessionId: string | undefined, folderOf: FolderOf): string | null {
  const folder = sessionId ? folderOf(sessionId) : null;
  const vacancy = folder && vacancyOf(folder);
  if (!folder || !vacancy) return null;
  write(() => store().prepare('UPDATE form SET vacancy_id = ? WHERE id = ?').run(vacancy, id));
  return folder;
}

/** The forms that wait go to the vacancies that have a folder since. Never throws. */
export function moveForms(folderOf: FolderOf, placed?: Placed): void {
  try {
    for (const r of store().prepare('SELECT id, body FROM form WHERE vacancy_id IS NULL').all() as { id: string; body: string }[]) {
      const folder = place(r.id, (JSON.parse(r.body) as Body).sessionId, folderOf);
      if (folder) placed?.(folder);
    }
  } catch (e) {
    console.warn(`waiting forms not placed: ${errorText(e)}`);
  }
}

/**
 * The form as it is now (sent again with every change): the record with its first analysis, the markup of each step
 * (`page-N`), after a press the page then (`after-<press>-<seconds>s`, when it changed), and the tab's requests around
 * the presses, merged. Once in a vacancy it stays there.
 */
export function saveForm(rootDir: string, { record, pages, after, network, owner }: SavedForm, sessionId: string | undefined, folderOf: FolderOf, placed?: Placed): void {
  const into = write(() => {
    const d = store();
    const old = d.prepare('SELECT vacancy_id, body, network FROM form WHERE id = ?').get(record.id) as { vacancy_id: number | null; body: string; network: string | null } | undefined;
    const was = old ? (JSON.parse(old.body) as Body) : undefined;
    const about = was?.sessionId ? { sessionId: was.sessionId, company: was.company, title: was.title } : { sessionId, company: owner?.company, title: owner?.title };
    const net = network?.length ? JSON.stringify(mergeRequests(old?.network ? (JSON.parse(old.network) as FormRequest[]) : [], network)) : (old?.network ?? null);
    d.prepare('INSERT INTO form (id, vacancy_id, body, network) VALUES (?, NULL, ?, ?) ON CONFLICT (id) DO UPDATE SET body = excluded.body, network = excluded.network')
      .run(record.id, JSON.stringify({ ...about, ...record }), net);
    return old?.vacancy_id ? null : place(record.id, about.sessionId, folderOf);
  });
  if (into) placed?.(into);
  const dir = pagesDir(rootDir, record.id);
  fs.mkdirSync(dir, { recursive: true });
  for (const [n, html] of Object.entries(pages)) fs.writeFileSync(path.join(dir, `page-${n}.html`), html);
  for (const [n, html] of Object.entries(after ?? {})) fs.writeFileSync(path.join(dir, `after-${n}s.html.gz`), zlib.gzipSync(html));
}

/** Where a form's pages are: `page-N.html`, and `after-<press>-<seconds>s.html.gz` gzipped, as before the database. */
export const pagesDir = (rootDir: string, id: string) => path.join(rootDir, 'forms', id.replace(/[^\w.-]/g, '_'));

/** The forms of a vacancy: where each was filled in and when (its main link may be one). */
export const formsOf = (folder: string): { url: string; startedAt: string }[] =>
  (store().prepare('SELECT body FROM form WHERE vacancy_id = (SELECT id FROM vacancy WHERE folder = ?)').all(path.basename(folder)) as { body: string }[])
    .map((r) => JSON.parse(r.body) as Body)
    .map(({ url, startedAt }) => ({ url, startedAt: startedAt ?? '' }));

/**
 * The forms kept as files before the database (`<root>\forms\*` waiting, `<vacancy folder>\forms\*`, each with its
 * form.json): the record read in, the pages moved to `pagesDir`, the old folder removed; one that cannot be read stays
 * (said in the journal). A folder that cannot be removed is renamed `….imported`, so it is not read in again.
 */
export function importForms(rootDir: string, folders: string[]): void {
  for (const [dir, folder] of [[path.join(rootDir, 'forms'), null] as const, ...folders.map((f) => [path.join(f, 'forms'), f] as const)]) {
    let names: string[];
    try {
      names = fs.readdirSync(dir).filter((n) => !n.endsWith('.imported') && fs.existsSync(path.join(dir, n, 'form.json'))); // not the pages kept by id
    } catch {
      continue; // none
    }
    for (const name of names) {
      const form = path.join(dir, name);
      try {
        const files = fs.readdirSync(form);
        const body = JSON.parse(fs.readFileSync(path.join(form, 'form.json'), 'utf8')) as Body;
        const network = files.includes('network.json') ? fs.readFileSync(path.join(form, 'network.json'), 'utf8') : null;
        const pages = pagesDir(rootDir, body.id);
        fs.mkdirSync(pages, { recursive: true });
        for (const f of files.filter((f) => /^(?:page-\d+\.html|after-.+\.html\.gz)$/.test(f))) fs.copyFileSync(path.join(form, f), path.join(pages, f));
        write(() =>
          store().prepare('INSERT OR REPLACE INTO form (id, vacancy_id, body, network) VALUES (?, ?, ?, ?)').run(body.id, (folder && vacancyOf(folder)) ?? null, JSON.stringify(body), network),
        );
      } catch (e) {
        console.warn(`form ${name} not read in: ${errorText(e)}`);
        continue;
      }
      try {
        fs.rmSync(form, { recursive: true });
      } catch (e) {
        console.warn(`form ${name} read in, not removed: ${errorText(e)}`);
        try {
          fs.renameSync(form, `${form}.imported`);
        } catch {}
      }
    }
    try {
      fs.rmdirSync(dir); // when empty
    } catch {}
  }
}
