// A vacancy removed from the dashboard (the user's decision): its folder and every analysis of it leave the lists. Nothing
// is erased: they move to `<root>\deleted\<date time> <name>\` (the folder as it was, its duplicates' too, the analyses under `sessions\`), so a
// wrong click can be undone by moving them back; the user empties that folder when they like. Gmail and Telegram are not
// touched: the letters stay where they are. The folder's row of the database goes with it as application.json, with its
// letters' texts (`mail\*.md`) and forms (`forms\`), read in again when the folder is moved back (`importApplications`,
// `importLetters`, `importForms`).
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../../shared/i18n.ts';
import { type ApplicationRef, duplicatesOf, folderStamp, forgetApplication, listApplications, readApplication } from './applications.ts';
import { exportForms } from './forms.ts';
import { exportLetters } from './mail-save.ts';
import { write } from './store.ts';
import { findSession } from './vacancy-match.ts';

const DELETED = 'deleted';

/**
 * Moves the vacancy of `ids` (its analyses and an application's id) out of the way: the application that lists one of
 * them, with every analysis it lists, and the analyses named. The folder goes first: Word may hold its resume open, and
 * then nothing is moved. Returns where they went.
 */
export function removeVacancy(rootDir: string, sessionsDir: string, ids: string[], now = new Date()): { to: string; folder: boolean; sessions: string[] } {
  const ref: ApplicationRef | undefined = listApplications(rootDir).find((a) => a.app.sessionIds.some((id) => ids.includes(id)));
  const all = [...new Set([...ids, ...(ref?.app.sessionIds ?? [])])].filter((id) => id !== ref?.app.manual);
  const dirs = [...new Set(all.map((id) => findSession(sessionsDir, id)).filter((d): d is string => !!d))];
  if (!ref && !dirs.length) throw new Error(tr('Нечего удалять: ни папки, ни анализов этой вакансии не найдено.', 'Nothing to remove: neither a folder nor analyses of this vacancy were found.'));
  const name = ref ? path.basename(ref.folder) : path.basename(dirs[0]!);
  const to = path.join(rootDir, DELETED, `${folderStamp(now)} ${name}`);
  fs.mkdirSync(to, { recursive: true });
  // Its duplicates (join.ts) along, first: the same vacancy. When one cannot move, nothing does.
  const folders = ref ? [...duplicatesOf(ref.folder), ref.folder] : [];
  const moved: string[] = [];
  const made: string[] = [];
  try {
    for (const f of folders) {
      // Its row is there, its folder may not be (deleted by hand): an empty one is made in deleted\, never under its old name.
      if (!fs.existsSync(f)) (fs.mkdirSync(path.join(to, path.basename(f)), { recursive: true }), made.push(f));
      else (fs.renameSync(f, path.join(to, path.basename(f))), moved.push(f));
    }
  } catch (e) {
    // Back as they were; one that cannot come back stays in deleted\ (said), never removed with it.
    const stuck = moved.filter((f) => {
      try {
        fs.renameSync(path.join(to, path.basename(f)), f);
        return false;
      } catch {
        return true;
      }
    });
    // Only the empty folders made here, and `to` when it is empty: what an earlier try left stuck in it stays.
    for (const f of [...made.map((m) => path.join(to, path.basename(m))), to])
      try {
        fs.rmdirSync(f);
      } catch {}
    const busy = ['EBUSY', 'EPERM', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '');
    const why = busy ? tr('Папка вакансии занята: закройте её резюме в Word и окно Проводника и попробуйте ещё раз.', 'The vacancy folder is in use: close its resume in Word and its Explorer window, and try again.') : (e as Error).message;
    const names = stuck.map((f) => path.basename(f)).join(', ');
    throw new Error(stuck.length ? `${why} ${tr(`Папки ${names} не удалось вернуть: они в ${to}, перенесите их обратно вручную.`, `The folders ${names} could not be moved back: they are in ${to}; move them back by hand.`)}` : why);
  }
  // Their rows go along as files, the duplicates' first (they name the other), with their letters' texts and forms.
  for (const f of folders) {
    const into = path.join(to, path.basename(f));
    const app = readApplication(f);
    fs.writeFileSync(path.join(into, 'application.json'), JSON.stringify(app, null, 2));
    exportLetters(into, app?.mail ?? []);
    exportForms(f, into);
  }
  write(() => folders.forEach(forgetApplication));
  if (dirs.length) fs.mkdirSync(path.join(to, 'sessions'), { recursive: true });
  // The rest is moved also when one is held open (a follow-up chat in Claude): it stays as an analysis without a folder.
  const held = dirs.filter((dir) => {
    try {
      fs.renameSync(dir, path.join(to, 'sessions', path.basename(dir)));
      return false;
    } catch {
      return true;
    }
  });
  if (held.length)
    throw new Error(tr(
      `Папка вакансии перенесена в deleted, но ${held.length} анализ(а) не удалось перенести: их папки открыты (чат в Claude?). Закройте их и удалите строку ещё раз.`,
      `The vacancy folder went to deleted, but ${held.length} analysis folder(s) could not be moved: they are open (a chat in Claude?). Close them and remove the row again.`,
    ));
  return { to, folder: !!ref, sessions: dirs.map((d) => path.basename(d)) };
}
