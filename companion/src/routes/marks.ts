/** Marks: those waiting in the extension, and the user's clicks (sent, interview, refused), the corrections of letters in the timeline. */
import fs from 'node:fs';
import type { Hono } from 'hono';
import { tr } from '../../../shared/i18n.ts';
import { listApplications, setMark, updateApplication } from '../applications.ts';
import { findSession } from '../vacancy-match.ts';
import { isMark } from '../../../shared/marks.ts';
import type { LetterMeeting } from '../../../shared/mail.ts';
import { toWindowsPath } from '../config.ts';
import { ensureApplication } from '../cv.ts';
import { sessionDir } from '../sessions.ts';
import { type Folders, rootDirOf, masterCvDirOf, sessionsDirOf, noSessions, takeForms, applyMarks, inFolderOrder, closeSent, jsonOr400, listedIn, pageFolder } from './common.ts';

/** The date the user gave a mark (the timeline's ✎ and "＋"), else none: the click's time. */
const whenOf = (w: unknown, sent = false): string | undefined => {
  if (w === undefined || w === null || w === '') return undefined;
  if (typeof w !== 'string' || Number.isNaN(Date.parse(w))) throw new Error(tr('Непонятная дата.', 'An unknown date.'));
  // A mark is what happened: never ahead (an interview ahead is added as one; the user's decision, 2026-12-08).
  if (Date.parse(w) > Date.now() + 60_000)
    throw new Error(sent ? tr('Отклик не может быть отправлен в будущем.', 'An application cannot be sent ahead.')
      : tr('Отметка не может быть в будущем: собес впереди добавьте как событие «Собес».', 'A mark cannot be ahead: add an interview ahead as an event “Interview”.'));
  return new Date(w).toISOString();
};

export function marksRoutes(app: Hono) {
  /**
   * Marks made in the extension while the companion was off, with the time of each click: a later change made
   * here wins. Unlike a click now, nothing is closed in Word or Explorer: hours later that could be other work.
   * Returns the applications they went to, and which ones are settled: applied, older than what is here, or never applicable (a deleted vacancy; an
   * interview of one without a folder). The others stay in the extension, also those whose
   * session or folder was not found while one of them cannot be read: it may be that one.
   */
  app.post('/marks', async (c) => {
    const { marks, settings } = await c.req.json<{ marks: unknown[]; settings: Folders }>();
    if (!Array.isArray(marks) || !marks.every(isMark)) return c.json({ error: 'bad marks' }, 400);
    if (!fs.existsSync(sessionsDirOf(settings))) return noSessions(c);
    return c.json(applyMarks(marks, settings));
  });

  /** The user corrects what the model read in letters (the timeline of the vacancy's page): whether one waits for the user's step, an interview's time (null: none), `checked` takes the flag "unsure" away. */
  app.post('/sessions/:id/letters', jsonOr400(async (c) => {
    const s = await c.req.json<Folders & { letters?: unknown; asks?: unknown; meeting?: unknown; checked?: unknown }>().catch(() => ({}) as Folders & { letters?: unknown; asks?: unknown; meeting?: unknown; checked?: unknown });
    const ids = s.letters;
    const m = s.meeting as LetterMeeting | null | undefined;
    if (!Array.isArray(ids) || !ids.length || !ids.every((x) => typeof x === 'string')) throw new Error(tr('Не названы письма.', 'No letters named.'));
    if (s.asks !== undefined && typeof s.asks !== 'boolean') throw new Error(tr('Непонятно, ждёт ли письмо вашего шага.', 'Unknown whether the letter waits for your step.'));
    if (m != null && !(typeof m.at === 'string' && (m.at === '' ? m.held === true : !Number.isNaN(Date.parse(m.at)))))
      throw new Error(tr('Непонятное время собеса.', 'An unknown time of the interview.'));
    const { folder } = pageFolder(s, c.req.param('id')!);
    const app = await inFolderOrder(folder, async () =>
      updateApplication(folder, (a) => {
        const found = (a.mail ?? []).filter((l) => ids.includes(l.id));
        if (found.length !== ids.length) throw new Error(tr('Письма нет у этой вакансии.', 'The letter is not of this vacancy.'));
        for (const l of found) {
          if (typeof s.asks === 'boolean') l.asks = s.asks;
          // Corrected by hand: no more to be checked.
          if (m === null) delete l.meeting;
          else if (m) l.meeting = { at: m.at, ...(m.by && { by: true }), ...(m.held && { held: true }) };
          if (s.checked === true) delete l.meeting?.unsure;
        }
      }));
    return { application: { ...app, folder: toWindowsPath(folder) } };
  }));

  /** The user marks the application as sent (or takes the mark back). Creates the folder if needed. */
  app.post('/sessions/:id/applied', async (c) => {
    const s = await c.req.json<Folders & { applied?: boolean; when?: unknown }>().catch(() => ({}) as Folders & { applied?: boolean; when?: unknown });
    try {
      // Checked before the folder is made: a refused date makes nothing.
      const when = whenOf(s.when, true);
      const id = c.req.param('id');
      const rootDir = rootDirOf(s);
      // Added by hand, or its analysis was deleted: only the folder knows the id.
      // The folder's list first, as vacancyById: a manual id is no session, and an unreadable one must not stop its mark.
      const apps = listApplications(rootDir);
      const listed = listedIn(apps, id);
      const dir = listed ? null : findSession(sessionsDirOf(s), id);
      const ref = listed ?? ensureApplication({ sessionDir: dir ?? sessionDir(sessionsDirOf(s), id), rootDir, masterCvDir: masterCvDirOf(s), apps });
      takeForms(s, apps);
      const app = setMark(ref.folder, { kind: 'applied', value: s.applied !== false, at: new Date().toISOString() }, false, when);
      // Sent now (also "＋" with its default time): Word and Explorer close as on a click; not for a sending of another day.
      if (s.applied !== false && (!when || Math.abs(Date.parse(when) - Date.now()) < 60 * 60_000)) closeSent(ref.folder);
      return c.json({ ok: true, application: { ...app, folder: toWindowsPath(ref.folder) } });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });

  /**
   * The user marks that the company invited them to an interview, or refused (or takes the mark back). Only on a
   * vacancy that has its folder: creating one here would claim a resume that was never prepared.
   */
  for (const kind of ['interview', 'rejected'] as const)
    app.post(`/sessions/:id/${kind}`, async (c) => {
      const s = await c.req.json<Folders & Partial<Record<typeof kind, boolean>> & { when?: unknown }>().catch(() => ({}) as Folders & Partial<Record<typeof kind, boolean>> & { when?: unknown });
      try {
        // Found as the vacancy's page finds it (it marks from there).
        const ref = pageFolder(s, c.req.param('id')!);
        const app = setMark(ref.folder, { kind, value: s[kind] !== false, at: new Date().toISOString() }, false, whenOf(s.when));
        return c.json({ ok: true, application: { ...app, folder: toWindowsPath(ref.folder) } });
      } catch (e) {
        return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
      }
    });
}
