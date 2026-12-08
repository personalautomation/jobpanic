/** The history list and the vacancy's page: notes, edits by hand, joins, outcomes, deletion, applications added by hand, opening its things. */
import fs from 'node:fs';
import path from 'node:path';
import type { Hono } from 'hono';
import { tr } from '../../../shared/i18n.ts';
import { renderReport } from '../../../shared/analysis.ts';
import { type Application, type ApplicationRef, listApplications, updateApplication } from '../applications.ts';
import { sessionCost } from '../cost.ts';
import { findSession, parseVacancyMd, vacancyGroup } from '../vacancy-match.ts';
import { namesOneJob } from '../../../shared/urls.ts';
import { type SavedTurn, isSavedTurn, savedTurn } from '../../../shared/chat.ts';
import { type ManualChoice, isManual } from '../../../shared/manual.ts';
import { syncUserMarks } from '../user-marks.ts';
import { isHandMeetings, isOutcome, isTurn, isUserMarks } from '../../../shared/marks.ts';
import { isNoteChange } from '../../../shared/notes.ts';
import { MIN_TEXT } from '../../../shared/match.ts';
import { sumCosts } from '../../../shared/price.ts';
import { mailQuestions } from '../mail.ts';
import { readLetter } from '../mail-save.ts';
import { autoTelegram } from '../telegram-send.ts';
import { type VacancyEdit, editVacancy } from '../edit.ts';
import { addAddress, bothHaveFolders, joinVacancy, listingFolder, neitherHasFolder } from '../join.ts';
import { removeVacancy } from '../remove.ts';
import { addManual } from '../manual.ts';
import { looseNotes, notesOf, saveNote } from '../notes.ts';
import { toWindowsPath } from '../config.ts';
import { sentCvDiff } from '../cv-diff.ts';
import { openFile, openInExplorer } from '../word.ts';
import type { OpenTarget } from '../../../shared/open.ts';
import { openPath } from '../open.ts';
import { listSessions, isSessionId } from '../sessions.ts';
import { type Folders, rootDirOf, masterCvDirOf, sessionsDirOf, noSessions, savedAnswer, takeForms, inFolderOrder, jsonOr400, withWindowsFolders, folderOfSession, vacancyById, pageFolder } from './common.ts';

/** Every analysis of the vacancy a page is opened by, the one asked for first: its notes can be under any of them. */
const idsOfVacancy = (s: Folders, id: string, ref: ApplicationRef | null) => [
  ...new Set([id, ...(ref?.app.sessionIds ?? []), ...vacancyGroup(sessionsDirOf(s), [id]).sessions.map((x) => x.id)]),
];

/** The chat in the browser about an analysis, as saved (chat.json); none when it cannot be read: the page goes on without it. */
const chatOf = (dir: string): SavedTurn[] => {
  try {
    const turns: unknown = JSON.parse(fs.readFileSync(path.join(dir, 'chat.json'), 'utf8')).turns;
    return Array.isArray(turns) ? turns.filter(isSavedTurn).map(savedTurn) : [];
  } catch {
    return [];
  }
};

export function vacancyRoutes(app: Hono) {
  /** The history list, and every application's status (the list has only the newest analyses). */
  app.post('/history', async (c) => {
    const s = await c.req.json<Folders>().catch(() => ({}) as Folders);
    const dir = sessionsDirOf(s);
    if (!fs.existsSync(dir)) return noSessions(c);
    const costs = new Map<string, number | null>();
    const costOf = (id: string, meta?: { costUsd?: number }) => {
      if (!costs.has(id)) costs.set(id, isSessionId(id) ? sessionCost(path.join(dir, id), meta) : null);
      return costs.get(id)!;
    };
    const sessions = listSessions(dir);
    for (const m of sessions) costOf(m.id, m);
    const listed = new Set(sessions.map((m) => m.id));
    // The application's cost: every analysis of the vacancy (repeats, the original posting's tab) and its searches;
    // null when any of them is unknown, so a partial sum never passes for the total.
    const byId = new Map<string, Pick<Application, 'status' | 'mail'> & { folder: string; interviewAt: string | null; rejectedAt: string | null; costUsd: number | null }>();
    const applications = listApplications(rootDirOf(s));
    for (const { folder, app } of applications) {
      if (!app.sessionIds.some((id) => listed.has(id))) continue; // not shown: not priced
      const costUsd = sumCosts(app.sessionIds.filter((id) => id !== app.manual).map((id) => costOf(id)));
      const info = { folder: path.basename(folder), status: app.status, interviewAt: app.interviewAt ?? null, rejectedAt: app.rejectedAt ?? null, mail: app.mail, costUsd };
      for (const id of app.sessionIds) byId.set(id, info);
    }
    return c.json({
      applications: withWindowsFolders(applications),
      notes: looseNotes(rootDirOf(s)),
      rows: sessions.map((m) => {
        const a = byId.get(m.id);
        return { ...m, costUsd: costOf(m.id, m), application: a?.folder ?? null, applicationStatus: a?.status ?? null, interviewAt: a?.interviewAt ?? null, rejectedAt: a?.rejectedAt ?? null, mail: a?.mail, applicationCostUsd: a?.costUsd ?? null };
      }),
    });
  });

  /** An application sent without JobPanic, see manual.ts. */
  app.post('/manual', async (c) => {
    const { settings, application, choice } = await c.req.json<{ settings: Folders; application: unknown; choice?: ManualChoice }>();
    if (!isManual(application) || (choice !== undefined && choice !== 'existing' && choice !== 'new')) return c.json({ error: tr('Заполните компанию, позицию и дату, а ссылку укажите целиком.', 'Fill in the company, the position and the date; a link must be a whole one.') }, 400);
    try {
      const r = addManual({ rootDir: rootDirOf(settings), sessionsDir: sessionsDirOf(settings), masterCvDir: masterCvDirOf(settings) }, application, choice);
      if ('exists' in r) return c.json({ exists: withWindowsFolders([r.exists])[0] });
      takeForms(settings);
      return c.json({ application: withWindowsFolders([r.application])[0] });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });

  /** Writes, changes or (an empty text) deletes a note of the vacancy. */
  app.post('/sessions/:id/notes', async (c) => {
    const { note, ...s } = await c.req.json<Folders & { note: unknown }>();
    if (!isNoteChange(note)) return c.json({ error: tr('Заметка не прочитана.', 'The note was not read.') }, 400);
    try {
      const { id, ref } = vacancyById(s, c.req.param('id'));
      if (!ref && !findSession(sessionsDirOf(s), id)) throw new Error(tr('Эта вакансия не найдена.', 'This vacancy was not found.'));
      const ids = idsOfVacancy(s, id, ref);
      saveNote(rootDirOf(s), ref, ids, note);
      return c.json({ notes: notesOf(rootDirOf(s), ref, ids), application: ref && withWindowsFolders([ref])[0] });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });

  /** The vacancy's data changed by hand on its page (edit.ts): only in its folder. */
  app.post('/sessions/:id/edit', jsonOr400(async (c) => {
    const s = await c.req.json<Folders & { edit?: VacancyEdit }>().catch(() => ({}) as Folders & { edit?: VacancyEdit });
    const ref = pageFolder(s, c.req.param('id')!);
    const application = await inFolderOrder(ref.folder, async () => editVacancy(ref, sessionsDirOf(s), s.edit ?? {}));
    return { application: { ...application, folder: toWindowsPath(ref.folder) } };
  }));

  /** "The same vacancy as…": the one without a folder joins the other's (`join.ts`). */
  app.post('/sessions/:id/join', jsonOr400(async (c) => {
    const s = await c.req.json<Folders & { other?: string }>().catch(() => ({}) as Folders & { other?: string });
    if (typeof s.other !== 'string' || !s.other) throw new Error(tr('Не выбрана вакансия, к которой присоединить.', 'No vacancy to join is picked.'));
    const sessionsDir = sessionsDirOf(s);
    const a = vacancyById(s, c.req.param('id')!);
    const b = vacancyById(s, s.other, a.apps);
    const [fa, fb] = [a, b].map((x) => listingFolder(a.apps, sessionsDir, x.id));
    if (fa && fb && fa.folder !== fb.folder) throw bothHaveFolders();
    const ref = fa ?? fb;
    if (!ref) throw neitherHasFolder();
    const application = fa && fb ? fa.app : await inFolderOrder(ref.folder, async () => joinVacancy(ref, fa ? b.id : a.id, sessionsDir, a.apps));
    takeForms(s); // a form of the joined page waits for a folder
    return { application: { ...application, folder: toWindowsPath(ref.folder) } };
  }));

  /** "Дубль" of a repeat in the panel or the Hirify window: the page shown becomes an address of that vacancy's folder. */
  app.post('/sessions/:id/address', jsonOr400(async (c) => {
    const s = await c.req.json<Folders & { url?: string }>().catch(() => ({}) as Folders & { url?: string });
    const { ref } = vacancyById(s, c.req.param('id')!);
    if (!ref) return { application: null };
    const application = typeof s.url === 'string' && namesOneJob(s.url) ? await inFolderOrder(ref.folder, async () => addAddress(ref, s.url!, sessionsDirOf(s))) : ref.app;
    return { application: { ...application, folder: toWindowsPath(ref.folder) } };
  }));

  /** The dashboard's 🗑: the vacancy's folder and analyses move to <root>\\deleted (remove.ts). */
  app.post('/vacancy/delete', jsonOr400(async (c) => {
    const s = await c.req.json<Folders & { ids?: unknown }>().catch(() => ({}) as Folders & { ids?: unknown });
    const ids = Array.isArray(s.ids) ? s.ids.filter((x): x is string => typeof x === 'string' && !!x) : [];
    if (!ids.length) throw new Error(tr('Не указана вакансия.', 'No vacancy given.'));
    const r = removeVacancy(rootDirOf(s), sessionsDirOf(s), ids);
    return { ...r, to: toWindowsPath(r.to) };
  }));

  /** The position as the user writes it, by hand on the dashboard: the application's title (the folder's name stays). */
  app.post('/sessions/:id/title', jsonOr400(async (c) => {
    const s = await c.req.json<Folders & { title?: unknown }>().catch(() => ({}) as Folders & { title?: unknown });
    const title = typeof s.title === 'string' ? s.title.replace(/\s+/g, ' ').trim() : '';
    if (!title) throw new Error(tr('Позиция не может быть пустой.', 'The position cannot be empty.'));
    const { folder } = folderOfSession(s, c.req.param('id')!);
    const app = await inFolderOrder(folder, async () => updateApplication(folder, (a) => void (a.title = title)));
    return { application: { ...app, folder: toWindowsPath(folder) } };
  }));

  /** The user's marks of no folder (user-marks.ts): the browser sends its copy, the newer one is kept and given back. */
  app.post('/user-marks', jsonOr400(async (c) => {
    const { settings, data } = await c.req.json<{ settings?: Folders; data?: unknown }>();
    if (data !== undefined && !isUserMarks(data)) throw new Error(tr('Непонятные отметки.', 'Unknown marks.'));
    return { data: syncUserMarks(rootDirOf(settings), data) };
  }));

  /** The user's outcome, rounds, whose move, interviews added by hand (the extension's `lib/outcome.ts`); each field given replaces the old, null takes it away. */
  app.post('/sessions/:id/outcome', jsonOr400(async (c) => {
    const s = await c.req.json<Folders & { outcome?: unknown; rounds?: unknown; turn?: unknown; meetings?: unknown }>().catch(() => ({}) as Folders & { outcome?: unknown; rounds?: unknown; turn?: unknown; meetings?: unknown });
    const o = s.outcome;
    if (o !== undefined && o !== null && !isOutcome(o))
      throw new Error(tr('Непонятный исход вакансии.', 'An unknown outcome of the vacancy.'));
    const turn = s.turn;
    if (turn !== undefined && turn !== null && !isTurn(turn)) throw new Error(tr('Непонятно, чей ход.', 'Unknown whose move it is.'));
    const meetings = s.meetings;
    if (meetings !== undefined && !isHandMeetings(meetings)) throw new Error(tr('Непонятные собесы.', 'Unknown interviews.'));
    const rounds = s.rounds;
    if (rounds !== undefined && rounds !== null && !(Number.isInteger(rounds) && (rounds as number) > 0 && (rounds as number) <= 50))
      throw new Error(tr('Число раундов должно быть от 1 до 50.', 'The rounds must be from 1 to 50.'));
    // Found as the vacancy's page finds it (by its address or group too), not only by the analyses it lists.
    const { folder } = pageFolder(s, c.req.param('id')!);
    const app = await inFolderOrder(folder, async () =>
      updateApplication(folder, (a) => {
        if (o === null) delete a.outcome;
        else if (o) a.outcome = { kind: o.kind, at: o.at };
        if (rounds === null) delete a.interviewRounds;
        else if (rounds !== undefined) a.interviewRounds = rounds as number;
        if (turn === null) delete a.turn;
        else if (turn) a.turn = { kind: turn.kind, at: turn.at };
        if (meetings && !meetings.length) delete a.meetings;
        else if (meetings) a.meetings = meetings.map(({ id, at, addedAt }) => ({ id, at, ...(addedAt && { addedAt }) }));
      }));
    return { application: { ...app, folder: toWindowsPath(folder) } };
  }));

  /** Opens something of a vacancy on the computer, see open.ts. */
  app.post('/sessions/:id/open', async (c) => {
    const s = await c.req.json<Folders & OpenTarget>().catch(() => ({}) as Folders & OpenTarget);
    try {
      const { id, ref } = vacancyById(s, c.req.param('id'));
      const dir = isSessionId(id) ? path.join(sessionsDirOf(s), id) : null;
      const open = async () => {
        const target = openPath(s, ref, dir);
        await (fs.statSync(target).isDirectory() ? openInExplorer(target) : openFile(target));
      };
      // As for the folder: not to be shut by a close that is still pending.
      await (ref ? inFolderOrder(ref.folder, open) : open());
      return c.json({ ok: true });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });

  /** A saved vacancy for its page: its text (the original may be gone), the analysis, and its application, if there is one. */
  app.post('/sessions/:id/vacancy', async (c) => {
    const s = await c.req.json<Folders>().catch(() => ({}) as Folders);
    try {
      const sessionsDir = sessionsDirOf(s);
      const { id, ref, apps } = vacancyById(s, c.req.param('id'));
      // The folder's text (what the resume was made for); when it is missing or only a scrap (a bad first
      // capture), the newest analysis with a full one. Ids start with the date, so they sort by time.
      const sessions = [...new Set([...(ref?.app.sessionIds ?? []), id])].sort().reverse().filter(isSessionId).map((x) => path.join(sessionsDir, x));
      const saved = [...(ref ? [ref.folder] : []), ...sessions]
        .map((dir) => path.join(dir, 'vacancy.md'))
        .filter((f) => fs.existsSync(f))
        .map((f) => parseVacancyMd(fs.readFileSync(f, 'utf8')));
      const v = saved.find((x) => x.description.length >= MIN_TEXT) ?? saved[0];
      if (!v) throw new Error(tr('Сохранённого описания этой вакансии нет.', 'There is no saved description of this vacancy.'));
      // Those that can be read; the main one first: the one asked for, else the newest.
      const analyses = [...new Set([path.join(sessionsDir, id), ...sessions])].filter((d) => sessions.includes(d)).flatMap((d) => {
        try {
          return [savedAnswer(sessionsDir, path.basename(d))];
        } catch {
          return [];
        }
      });
      const [analysis] = analyses;
      const letters = ref && Object.fromEntries((ref.app.mail ?? []).flatMap((m) => {
        const letter = readLetter(ref.folder, m);
        return letter ? [[m.id, letter]] : [];
      }));
      return c.json({
        company: ref?.app.company ?? analysis?.data.result.vacancy.company ?? '',
        title: ref?.app.title ?? analysis?.data.result.vacancy.title ?? '',
        ...v,
        analyses: analyses.map(({ createdAt, url, data }) => ({ id: data.sessionId, clientId: data.clientId, createdAt, url, sourceFound: data.source?.status === 'found', report: renderReport(data), chat: chatOf(path.join(sessionsDir, data.sessionId)) })), // in the interface language
        letters,
        notes: notesOf(rootDirOf(s), ref, idsOfVacancy(s, id, ref)),
        questions: ref ? mailQuestions(rootDirOf(s), apps).questions.filter((q) => ref.app.sessionIds.includes(q.application)) : [],
        application: ref ? { ...ref.app, folder: toWindowsPath(ref.folder) } : null,
        telegramAuto: ref ? autoTelegram(ref.app, ref.folder, sessionsDir) : [],
        resume: ref && (await sentCvDiff(ref, masterCvDirOf(s))),
      });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });
}
