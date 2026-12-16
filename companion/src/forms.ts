// The application forms the user filled in while the panel was open, to learn to fill them in later: one folder per
// form in `forms` of its vacancy folder. A form whose vacancy has none yet waits in <root>/forms (it never makes one:
// an application given up would look like a prepared one), as does one filled in without an analysis.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { tr } from '../../shared/i18n.ts';
import { type FormRequest, type SavedForm, answerText, mergeRequests } from '../../shared/forms.ts';
import { errorText } from '../../shared/problems.ts';
import { hostOf } from '../../shared/urls.ts';
import { stamp } from './sessions.ts';

/** The vacancy folder of an analysis, null without one. */
type FolderOf = (sessionId: string) => string | null;

interface About {
  sessionId?: string;
  company?: string;
  title?: string;
}

// Where each form is: it is saved with every answer, and to look through all the folders is slow.
const places = new Map<string, string>();

const formsIn = (folder: string) => path.join(folder, 'forms');
const isWaiting = (rootDir: string, dir: string) => path.dirname(dir) === formsIn(rootDir);
const placeKey = (rootDir: string, dirName: string) => `${rootDir}|${dirName.slice(-8)}`;

function readAbout(dir: string): About {
  try {
    const { sessionId, company, title } = JSON.parse(fs.readFileSync(path.join(dir, 'form.json'), 'utf8'));
    return { sessionId, company, title };
  } catch {
    return {}; // not saved yet, or damaged: it is written again now
  }
}

/** Into the vacancy folder. When it cannot be moved now (Windows keeps open files), it waits for the next time. */
function moveTo(folder: string, dir: string): string {
  const target = path.join(formsIn(folder), path.basename(dir));
  if (!fs.existsSync(folder)) return dir; // renamed or deleted by hand: not made again, the form waits where it is
  try {
    fs.mkdirSync(formsIn(folder), { recursive: true });
    fs.renameSync(dir, target);
    return target;
  } catch (e) {
    console.warn(`form ${path.basename(dir)} not moved to its vacancy folder: ${errorText(e)}`);
    return dir;
  }
}

/** A form came into this vacancy folder: its page may be the vacancy's main link. */
type Placed = (folder: string) => void;

/** Moves the forms that wait to the vacancy folders that have appeared since. Never throws. */
export function moveForms(rootDir: string, folderOf: FolderOf, placed?: Placed): void {
  try {
    const waiting = formsIn(rootDir);
    if (!fs.existsSync(waiting)) return;
    for (const name of fs.readdirSync(waiting)) {
      const dir = path.join(waiting, name);
      const { sessionId } = readAbout(dir);
      const folder = sessionId ? folderOf(sessionId) : null;
      if (!folder) continue;
      const moved = moveTo(folder, dir);
      places.set(placeKey(rootDir, name), moved);
      if (moved !== dir) placed?.(folder);
    }
    if (!fs.readdirSync(waiting).length) fs.rmdirSync(waiting);
  } catch (e) {
    console.warn(`waiting forms not moved: ${errorText(e)}`);
  }
}

/**
 * `<date_time>_<site>_<id>`: form.json, form.md (the same to read) and page-N.html, the markup of each step; after a
 * press, after-<press>-<seconds>s.html.gz (the page then, when it changed) and network.json (the tab's requests around
 * the presses). It keeps
 * its first analysis. Once in a vacancy folder it stays there. `vacancyFolders`: all of them, asked for only when it is not known where the form is.
 */
export function saveForm(
  rootDir: string,
  { record, pages, after, network, owner }: SavedForm,
  sessionId: string | undefined,
  folderOf: FolderOf,
  vacancyFolders: () => string[],
  placed?: Placed,
): string {
  const end = `_${record.id.slice(0, 8)}`;
  const key = placeKey(rootDir, end);
  const find = () => {
    for (const forms of [rootDir, ...vacancyFolders()].map(formsIn)) {
      const name = fs.existsSync(forms) ? fs.readdirSync(forms).find((f) => f.endsWith(end)) : undefined;
      if (name) return path.join(forms, name);
    }
  };
  const known = places.get(key);
  let dir = known && fs.existsSync(known) ? known : find(); // the user can rename or delete a vacancy folder
  const old = dir ? readAbout(dir) : {};
  const about: About = old.sessionId ? old : { sessionId, company: owner?.company, title: owner?.title };
  let into: string | null = null;
  if (!dir || (isWaiting(rootDir, dir) && (!known || about.sessionId !== old.sessionId))) {
    const folder = about.sessionId ? folderOf(about.sessionId) : null;
    if (dir) dir = folder ? moveTo(folder, dir) : dir;
    // A folder renamed or deleted by hand is not made again: the form waits in the root's.
    else dir = path.join(formsIn(folder && fs.existsSync(folder) ? folder : rootDir), `${stamp(new Date(record.startedAt))}_${hostOf(record.url).replace(/[^\w.-]/g, '')}${end}`);
    if (folder && !isWaiting(rootDir, dir)) into = folder;
  }
  fs.mkdirSync(dir, { recursive: true });
  places.set(key, dir);
  const write = (f: string, data: string | Buffer) => {
    fs.writeFileSync(path.join(dir, `${f}.tmp`), data);
    fs.renameSync(path.join(dir, `${f}.tmp`), path.join(dir, f));
  };
  for (const [n, html] of Object.entries(pages)) write(`page-${n}.html`, html);
  for (const [n, html] of Object.entries(after ?? {})) write(`after-${n}s.html.gz`, zlib.gzipSync(html));
  if (network?.length) {
    let old: FormRequest[] = [];
    try {
      old = JSON.parse(fs.readFileSync(path.join(dir, 'network.json'), 'utf8'));
    } catch {} // the first ones, or damaged: written again now
    write('network.json', JSON.stringify(mergeRequests(old, network), null, 1));
  }
  write('form.json', JSON.stringify({ ...about, ...record }, null, 2));
  const lines = [`# ${[about.company, about.title].filter(Boolean).join(' · ') || record.pageTitle}`, '', `URL: ${record.url}`, `${tr('Анализ', 'Analysis')}: ${about.sessionId ?? tr('нет', 'none')}`];
  let section = '';
  for (const f of record.fields) {
    if (f.section !== section) lines.push('', `## ${(section = f.section) || '…'}`);
    const answer = answerText(f.answer).replace(/\n/g, '\n  ');
    lines.push('', `- **${f.question || f.attrs?.name || '?'}**${f.required ? ' *' : ''} (${f.type}${f.byUser ? `, ${tr('заполнено пользователем', 'filled in by the user')}` : ''})`, `  ${answer || '—'}`);
  }
  if (record.files?.length) lines.push('', `## ${tr('Файлы', 'Files')}`, '', ...record.files.map((f) => `- ${f.name} (${Math.round(f.size / 1024)} KB, sha256 ${f.sha256.slice(0, 12) || '—'})`));
  if (record.presses?.length) lines.push('', `## ${tr('Нажатия', 'Presses')}`, '', ...record.presses.map((p, i) => `${i + 1}. ${p.at} «${p.text}» ${p.url}`));
  write('form.md', lines.join('\n') + '\n');
  if (into) placed?.(into); // after form.json, which it reads
  return dir;
}
