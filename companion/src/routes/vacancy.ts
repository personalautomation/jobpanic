/** The history list and the vacancy's page: notes, edits by hand, joins, outcomes, deletion, applications added by hand, opening its things. */
import fs from 'node:fs';
import path from 'node:path';
import type { Hono } from 'hono';
import { tr } from '../../../shared/i18n.ts';
import { renderReport } from '../../../shared/analysis.ts';
import { type Application, type ApplicationRef, hasAddress, listApplications, updateApplication, vacancyText } from '../applications.ts';
import { sessionCosts } from '../cost.ts';
import { findSession, parseVacancyMd, vacancyGroup } from '../vacancy-match.ts';
import { allMetas, sessionText } from '../session-docs.ts';
import { canonicalUrl, namesOneJob } from '../../../shared/urls.ts';
import { type SavedTurn, isSavedTurn, savedTurn } from '../../../shared/chat.ts';
import { type ManualChoice, type VacancyEdit, isManual } from '../../../shared/manual.ts';
import { syncUserMarks } from '../user-marks.ts';
import { isHandMeetings, isOutcome, isTurn, isUserMark } from '../../../shared/marks.ts';
import { isNoteChange } from '../../../shared/notes.ts';
import { MIN_TEXT } from '../../../shared/match.ts';
import { sumCosts } from '../../../shared/price.ts';
import { mailQuestions } from '../mail.ts';
import { readLetter } from '../mail-save.ts';
import { autoTelegram } from '../telegram-send.ts';
import { editVacancy } from '../edit.ts';
import { addAddress, joinFolders, joinVacancy, listingFolder, neitherHasFolder } from '../join.ts';
import { removeVacancy } from '../remove.ts';
import { addManual } from '../manual.ts';
import { looseNotes, notesOf, saveNote } from '../notes.ts';
import { toWindowsPath } from '../config.ts';
import { sentCvDiff } from '../cv-diff.ts';
import { openFile, openInExplorer } from '../word.ts';
import type { OpenTarget } from '../../../shared/open.ts';
import { openPath } from '../open.ts';
import { isSessionId, listSessions } from '../sessions.ts';
import { type Folders, rootDirOf, masterCvDirOf, sessionsDirOf, noSessions, savedAnswer, takeForms, inFolderOrder, jsonOr400, withWindowsFolder, withWindowsFolders, folderOfSession, vacancyById, pageFolder, bodyOf } from './common.ts';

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
    const s = await bodyOf<Folders>(c);
    const dir = sessionsDirOf(s);
    if (!fs.existsSync(dir)) return noSessions(c);
    const metas = allMetas(); // each read parses them all
    const costs = sessionCosts(metas);
    const costOf = (id: string) => costs.get(id) ?? null;
    const sessions = listSessions(dir);
    const listed = new Set(sessions.map((m) => m.id));
    // The application's cost: every analysis of the vacancy (repeats, the original posting's tab) and its searches;
    // null when any of them is unknown, so a partial sum never passes for the total.
    const byId = new Map<string, Pick<Application, 'status' | 'mail'> & { folder: string; noFolder?: true; interviewAt: string | null; rejectedAt: string | null; costUsd: number | null }>();
    const applications = listApplications(rootDirOf(s));
    for (const { folder, app } of applications) {
      if (!app.sessionIds.some((id) => listed.has(id))) continue; // not shown: not priced
      const costUsd = sumCosts(app.sessionIds.filter((id) => id !== app.manual).map(costOf));
      const info = { folder: path.basename(folder), noFolder: app.noFolder, status: app.status, interviewAt: app.interviewAt ?? null, rejectedAt: app.rejectedAt ?? null, mail: app.mail, costUsd };
      for (const id of app.sessionIds) byId.set(id, info);
    }
    return c.json({
      applications: withWindowsFolders(applications),
      notes: looseNotes(rootDirOf(s)),
      // Of every analysis, for the dashboard: the rows are only the newest.
      costs: metas.map(({ id, provider }) => ({ id, costUsd: costOf(id), ...(provider === 'subscription' && { approx: true }) })),
      rows: sessions.map((m) => {
        const a = byId.get(m.id);
        return { ...m, costUsd: costOf(m.id), application: a?.folder ?? null, noFolder: a?.noFolder, applicationStatus: a?.status ?? null, interviewAt: a?.interviewAt ?? null, rejectedAt: a?.rejectedAt ?? null, mail: a?.mail, applicationCostUsd: a?.costUsd ?? null };
      }),
    });
  });

  /** An application sent without JobPanic, see manual.ts. */
  app.post('/manual', jsonOr400(async (c) => {
    const { settings, application, choice } = await c.req.json<{ settings: Folders; application: unknown; choice?: ManualChoice }>();
    if (!isManual(application) || (choice !== undefined && choice !== 'existing' && choice !== 'new')) throw new Error(tr('Заполните компанию, позицию и дату, а ссылку укажите целиком.', 'Fill in the company, the position and the date; a link must be a whole one.'));
    const r = addManual({ rootDir: rootDirOf(settings), sessionsDir: sessionsDirOf(settings), masterCvDir: masterCvDirOf(settings) }, application, choice);
    if ('exists' in r) return { exists: withWindowsFolder(r.exists.folder, r.exists.app) };
    takeForms(settings);
    return { application: withWindowsFolder(r.application.folder, r.application.app) };
  }));

  /** Writes, changes or (an empty text) deletes a note of the vacancy. */
  app.post('/sessions/:id/notes', jsonOr400(async (c) => {
    const { note, ...s } = await c.req.json<Folders & { note: unknown }>();
    if (!isNoteChange(note)) throw new Error(tr('Заметка не прочитана.', 'The note was not read.'));
    const { id, ref } = vacancyById(s, c.req.param('id')!);
    if (!ref && !findSession(sessionsDirOf(s), id)) throw new Error(tr('Эта вакансия не найдена.', 'This vacancy was not found.'));
    const ids = idsOfVacancy(s, id, ref);
    saveNote(rootDirOf(s), ref, ids, note);
    return { notes: notesOf(rootDirOf(s), ref, ids), application: ref && withWindowsFolder(ref.folder, ref.app) };
  }));

  /** The vacancy's data changed by hand on its page (edit.ts): once it has an application. */
  app.post('/sessions/:id/edit', jsonOr400(async (c) => {
    const s = await bodyOf<Folders & { edit?: VacancyEdit }>(c);
    const ref = pageFolder(s, c.req.param('id')!);
    const application = await inFolderOrder(ref.folder, async () => editVacancy(ref, sessionsDirOf(s), s.edit ?? {}));
    return { application: withWindowsFolder(ref.folder, application) };
  }));

  /** "The same vacancy as…": the one without a folder joins the other's; of two folders, this page's becomes a duplicate (`join.ts`), but never of one not on the disk (`noFolder`). */
  app.post('/sessions/:id/join', jsonOr400(async (c) => {
    const s = await bodyOf<Folders & { other?: string }>(c);
    if (typeof s.other !== 'string' || !s.other) throw new Error(tr('Не выбрана вакансия, к которой присоединить.', 'No vacancy to join is picked.'));
    const sessionsDir = sessionsDirOf(s);
    const a = vacancyById(s, c.req.param('id')!);
    const b = vacancyById(s, s.other, a.apps);
    const [fa, fb] = [a, b].map((x) => listingFolder(a.apps, sessionsDir, x.id));
    const [ref, dup] = fa && (!fb || (fb.app.noFolder && !fa.app.noFolder)) ? [fa, fb] : [fb, fa];
    if (!ref) throw neitherHasFolder();
    const application =
      !dup ? await inFolderOrder(ref.folder, async () => joinVacancy(ref, fa ? b.id : a.id, sessionsDir, a.apps))
      : ref.folder === dup.folder ? ref.app
      : await inFolderOrder(ref.folder, async () => joinFolders(ref, dup, sessionsDir));
    takeForms(s); // a form of the joined page waits for a folder
    return { application: withWindowsFolder(ref.folder, application) };
  }));

  /** "Дубль" of a repeat in the panel or the Hirify window: the page shown becomes an address of that vacancy's folder. */
  app.post('/sessions/:id/address', jsonOr400(async (c) => {
    const s = await bodyOf<Folders & { url?: string }>(c);
    const { ref, apps } = vacancyById(s, c.req.param('id')!);
    if (!ref) return { application: null };
    const url = typeof s.url === 'string' && namesOneJob(s.url) ? s.url : '';
    // One address finds one folder: two vacancies with it are the user's to join.
    const other = apps.find((a) => a.folder !== ref.folder && hasAddress(a, canonicalUrl(url)));
    if (other) throw new Error(tr(`Эта ссылка уже у другой вакансии: ${other.app.company}, ${other.app.title}. Если это она же, свяжите их: «Та же, что…».`, `Another vacancy has this link already: ${other.app.company}, ${other.app.title}. If it is the same one, join them: “The same as…”.`));
    const application = url ? await inFolderOrder(ref.folder, async () => addAddress(ref, url, sessionsDirOf(s))) : ref.app;
    return { application: withWindowsFolder(ref.folder, application) };
  }));

  /** The dashboard's 🗑: the vacancy's folder and analyses move to <root>\\deleted (remove.ts). */
  app.post('/vacancy/delete', jsonOr400(async (c) => {
    const s = await bodyOf<Folders & { ids?: unknown }>(c);
    const ids = Array.isArray(s.ids) ? s.ids.filter((x): x is string => typeof x === 'string' && !!x) : [];
    if (!ids.length) throw new Error(tr('Не указана вакансия.', 'No vacancy given.'));
    const r = removeVacancy(rootDirOf(s), sessionsDirOf(s), ids);
    return { ...r, to: toWindowsPath(r.to) };
  }));

  /** The position as the user writes it, by hand on the dashboard: the application's title (the folder's name stays). */
  app.post('/sessions/:id/title', jsonOr400(async (c) => {
    const s = await bodyOf<Folders & { title?: unknown }>(c);
    const title = typeof s.title === 'string' ? s.title.replace(/\s+/g, ' ').trim() : '';
    if (!title) throw new Error(tr('Позиция не может быть пустой.', 'The position cannot be empty.'));
    const { folder } = folderOfSession(s, c.req.param('id')!);
    const app = await inFolderOrder(folder, async () => updateApplication(folder, (a) => void (a.title = title)));
    return { application: withWindowsFolder(folder, app) };
  }));

  /** The user's marks of no folder (user-marks.ts): the browser sends what it changed and gets what changed after `since`. */
  app.post('/user-marks', jsonOr400(async (c) => {
    const { settings, changes, since } = await c.req.json<{ settings?: Folders; changes?: unknown; since?: unknown }>();
    if (!changes) return { data: null }; // a page of the build before 2026-12-27, not reloaded yet: it keeps its own copy
    if (!Array.isArray(changes) || !changes.every(isUserMark)) throw new Error(tr('Непонятные отметки.', 'Unknown marks.'));
    rootDirOf(settings); // the database's root
    return syncUserMarks(changes, Number(since) || 0);
  }));

  /** The user's outcome, rounds, whose move, interviews added by hand (the extension's `lib/outcome.ts`); each field given replaces the old, null takes it away. */
  app.post('/sessions/:id/outcome', jsonOr400(async (c) => {
    const s = await bodyOf<Folders & { outcome?: unknown; rounds?: unknown; turn?: unknown; meetings?: unknown }>(c);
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
    return { application: withWindowsFolder(folder, app) };
  }));

  /** Opens something of a vacancy on the computer, see open.ts. */
  app.post('/sessions/:id/open', jsonOr400(async (c) => {
    const s = await bodyOf<Folders & OpenTarget>(c);
    const { id, ref } = vacancyById(s, c.req.param('id')!);
    const dir = isSessionId(id) ? path.join(sessionsDirOf(s), id) : null;
    const open = async () => {
      const target = openPath(s, ref, dir);
      await (fs.statSync(target).isDirectory() ? openInExplorer(target) : openFile(target));
    };
    // As for the folder: not to be shut by a close that is still pending.
    await (ref ? inFolderOrder(ref.folder, open) : open());
    return { ok: true };
  }));

  /** A saved vacancy for its page: its text (the original may be gone), the analysis, and its application, if there is one. */
  app.post('/sessions/:id/vacancy', jsonOr400(async (c) => {
    const s = await bodyOf<Folders>(c);
    const sessionsDir = sessionsDirOf(s);
    const { id, ref, apps } = vacancyById(s, c.req.param('id')!);
    // The folder's text (what the resume was made for); when it is missing or only a scrap (a bad first
    // capture), the newest analysis with a full one. Ids start with the date, so they sort by time.
    const sessions = [...new Set([...(ref?.app.sessionIds ?? []), id])].sort().reverse().filter(isSessionId).map((x) => path.join(sessionsDir, x));
    const own = ref && vacancyText(ref.folder);
    const saved = [...(own ? [own] : []), ...sessions.flatMap((dir) => {
      try {
        return [sessionText(dir)];
      } catch {
        return []; // none saved (an error session)
      }
    })].map(parseVacancyMd);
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
      const letter = readLetter(m);
      return letter ? [[m.id, letter]] : [];
    }));
    return {
      company: ref?.app.company ?? analysis?.data.result.vacancy.company ?? '',
      title: ref?.app.title ?? analysis?.data.result.vacancy.title ?? '',
      ...v,
      analyses: analyses.map(({ createdAt, url, apart, data }) => ({ id: data.sessionId, clientId: data.clientId, createdAt, url, ...(apart && { apart }), sourceFound: data.source?.status === 'found', report: renderReport(data), result: data.result, template: data.template, chat: chatOf(path.join(sessionsDir, data.sessionId)) })), // in the interface language
      letters,
      notes: notesOf(rootDirOf(s), ref, idsOfVacancy(s, id, ref)),
      questions: ref ? mailQuestions(rootDirOf(s), apps).questions.filter((q) => ref.app.sessionIds.includes(q.application)) : [],
      application: ref ? withWindowsFolder(ref.folder, ref.app) : null,
      telegramAuto: ref ? autoTelegram(ref.app, ref.folder, sessionsDir) : [],
      // Nothing to say of a resume not made yet (`noFolder`), unless it was sent without one.
      resume: !ref || (ref.app.noFolder && ref.app.status !== 'applied') ? null : await sentCvDiff(ref, masterCvDirOf(s)),
    };
  }));
}
