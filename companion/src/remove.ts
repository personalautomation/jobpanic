// A vacancy removed from the dashboard (the user's decision): its folder and every analysis of it leave the lists. Nothing
// is erased: they move to `<root>\deleted\<date time> <name>\` (the folder as it was, the analyses under `sessions\`), so a
// wrong click can be undone by moving them back; the user empties that folder when they like. Gmail and Telegram are not
// touched: the letters stay where they are.
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../../shared/i18n.ts';
import { type ApplicationRef, listApplications } from './applications.ts';
import { findSession } from './vacancy-match.ts';

export const DELETED = 'deleted';

const p = (n: number) => String(n).padStart(2, '0');
/** Local time, as the vacancy folders' names. */
const stamp = (d: Date) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}`;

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
  const to = path.join(rootDir, DELETED, `${stamp(now)} ${name}`);
  fs.mkdirSync(to, { recursive: true });
  try {
    if (ref) fs.renameSync(ref.folder, path.join(to, name));
  } catch (e) {
    fs.rmSync(to, { recursive: true, force: true }); // empty: nothing was moved
    const busy = ['EBUSY', 'EPERM', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '');
    throw new Error(busy ? tr('Папка вакансии занята: закройте её резюме в Word и окно Проводника и попробуйте ещё раз.', 'The vacancy folder is in use: close its resume in Word and its Explorer window, and try again.') : (e as Error).message);
  }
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
