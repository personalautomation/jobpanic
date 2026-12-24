// A vacancy removed from the dashboard (the user's decision): its folder and every analysis of it leave the lists. Nothing
// is erased: they move to `<root>\deleted\<date time> <name>\` (the folder as it was, its duplicates' too, the analyses under
// `sessions\`, forgotten in the database); the user empties that folder when they like. Its row stays in the database, marked removed, with its text,
// letters and forms (`removeApplication`; no undo is offered). Gmail and Telegram are not touched.
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../../shared/i18n.ts';
import { type ApplicationRef, duplicatesOf, folderStamp, listApplications, readApplication, removeApplication } from './applications.ts';
import type { PreparedForm } from '../../shared/form-prep.ts';
import { readDoc, write, writeDoc } from './store.ts';
import { findSession } from './vacancy-match.ts';
import { forgetSession, metaOf } from './session-docs.ts';

const DELETED = 'deleted';
/** The document of the forms prepared ahead, by the analysis's stable id (phone.ts). */
export const PREPS = 'form-preps';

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
      if (!fs.existsSync(f) && readApplication(f)?.noFolder) continue; // it never had one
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
  write(() => {
    folders.forEach((f) => removeApplication(f, now.toISOString()));
    // The answers of its form go too (the browser drops its own at the next sync).
    const gone = new Set([...all, ...dirs.map((d) => metaOf(d).clientId)]); // one prepared before its session has the clientId only
    const preps = Object.entries(readDoc<Record<string, PreparedForm>>(PREPS) ?? {});
    writeDoc(PREPS, Object.fromEntries(preps.filter(([id, p]) => !gone.has(id) && !(p.sessionId && gone.has(p.sessionId)))));
  });
  if (dirs.length) fs.mkdirSync(path.join(to, 'sessions'), { recursive: true });
  // The rest is moved also when one is held open (a follow-up chat in Claude): it stays as an analysis without a folder.
  const held = dirs.filter((dir) => {
    try {
      fs.renameSync(dir, path.join(to, 'sessions', path.basename(dir)));
      forgetSession(dir); // its state and text in the database go with it: the files left are what the model got and gave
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
