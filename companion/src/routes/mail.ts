/** Letters in Gmail: the check, its questions and offers, the audit, the search and linking by hand. */
import { matchAddress } from '../../../shared/match.ts';
import { resumeAddresses } from '../prompt.ts';
import type { Hono } from 'hono';
import { tr } from '../../../shared/i18n.ts';
import { sentThere } from '../mail-judge.ts';
import { listApplications, listing } from '../applications.ts';
import { savedSessions } from '../vacancy-match.ts';
import { canonicalUrl, vacancyKey } from '../../../shared/urls.ts';
import { sameCompany } from '../../../shared/company.ts';
import type { Mark } from '../../../shared/marks.ts';
import { answerMail, checkMail, mailDeps, mailProgress, mailQuestions } from '../mail.ts';
import { decideOffer, mailOffers } from '../mail-state.ts';
import { mailAudit } from '../mail-audit.ts';
import { type HirifyApplication, isHirifyApplication } from '../../../shared/telegram.ts';
import { hirifyNotices, readVacancyChats } from '../telegram.ts';
import { linkThread, searchMail, unlinkThread } from '../mail-link.ts';
import { type Folders, type Settings, masterCvDirOf, rootDirOf, sessionsDirOf, applyMarks, jsonOr400, withWindowsFolders, pageFolder, pageVacancy } from './common.ts';
import { messageOf } from '../../../shared/problems.ts';

/**
 * The applications sent through Hirify as marks dated by Hirify, for the vacancies analysed here (by their page on
 * Hirify; the user's decision, 2026-12-03: others are not added). As waiting marks: a later change wins; one set already,
 * or older than the mark's last change (a click, a letter, an earlier one of Hirify), is not sent (nothing to change).
 */
export function hirifyMarks(list: HirifyApplication[], settings: Folders): Mark[] {
  const apps = listApplications(rootDirOf(settings));
  return list.flatMap((h) => {
    const ids = h.sessionIds ?? [];
    const app = sentThere(apps, h)?.app;
    // An analysis of that application: the newest one may be of another, begun anew after this sending (then none is marked).
    const id = app ? (ids.findLast((x) => app.sessionIds.includes(x)) ?? app.sessionIds[0]) : ids.findLast((x) => !listing(apps, x));
    if (!ids.length || !id) return [];
    // A mark set already stays as it is: its time links the letters ("sent"), and the first date stays.
    const set = (k: Mark['kind'], at: string) => (app?.[`${k}ChangedAt`] ?? '') >= at || (k === 'applied' ? app?.status === 'applied' : !!app?.[`${k}At`]);
    const at = (t?: string) => (t && !Number.isNaN(Date.parse(t)) ? t : '');
    return [
      { id, kind: 'applied' as const, value: true, at: at(h.appliedAt) },
      { id, kind: 'interview' as const, value: true, at: at(h.interviewAt) },
      { id, kind: 'rejected' as const, value: true, at: at(h.rejectedAt) },
    ].filter((m) => m.at && !set(m.kind, m.at));
  });
}

export function mailRoutes(app: Hono) {
  /** Reads the new letters in Gmail and links them to the applications (slow: several calls of Claude). */
  app.post('/mail/check', async (c) => {
    const { settings, sentOnSite: given } = await c.req.json<{ settings: Settings; sentOnSite?: unknown }>();
    // Each with this companion's analyses of its page (newest last).
    const sessions = Array.isArray(given) && given.length ? savedSessions(sessionsDirOf(settings)).filter((x) => x.ok) : [];
    const hirify = (Array.isArray(given) ? given.filter(isHirifyApplication) : []).map((h) => ({
      ...h, sessionIds: sessions.filter((x) => !!vacancyKey(h.url) && canonicalUrl(matchAddress(x)) === vacancyKey(h.url)).map((x) => x.id).sort(),
      companyHere: sessions.some((x) => sameCompany(x.company, h.company)),
    }));
    try {
      // Hirify's marks first: then its letters find the folders they make.
      const marked = hirify.length ? applyMarks(hirifyMarks(hirify, settings), settings).applications : [];
      const r = await checkMail(rootDirOf(settings), { ...mailDeps(settings, sessionsDirOf(settings)), hirify, telegram: hirifyNotices, chats: readVacancyChats, addresses: await resumeAddresses(masterCvDirOf(settings)) });
      const applications = withWindowsFolders(r.applications);
      return c.json({ ...r, applications: [...marked.filter((m) => !applications.some((a) => a.folder === m.folder)), ...applications] });
    } catch (e) {
      return c.json({ error: messageOf(e) }, 500);
    }
  });

  /** How far the check on its way is; null without one. */
  app.post('/mail/progress', async (c) => {
    const s = await c.req.json<Folders>();
    return c.json({ progress: mailProgress(rootDirOf(s)) });
  });

  app.post('/mail/answer', jsonOr400(async (c) => {
    const { settings, id, yes } = await c.req.json<{ settings: Settings; id: string; yes: boolean }>();
    const r = await answerMail(rootDirOf(settings), id, yes === true, mailDeps(settings, sessionsDirOf(settings)));
    return { ...r, applications: withWindowsFolders(r.applications) };
  }));

  /** The questions waiting for an answer: no check, nothing is paid. */
  app.post('/mail/questions', async (c) => c.json(mailQuestions(rootDirOf(await c.req.json<Folders>()))));

  /** The letters offering a job found by the mail checks, not decided yet: vacancies of the Hirify window's queue (nothing paid, Gmail not asked). */
  app.post('/mail/offers', async (c) => {
    rootDirOf(await c.req.json<Folders>()); // the database's root
    return c.json({ offers: mailOffers() });
  });
  /** One of them decided in the queue: not offered there again. Gmail is not touched. */
  app.post('/mail/offers/decide', jsonOr400(async (c) => {
    const b = await c.req.json<Folders & { threadId?: unknown }>();
    if (typeof b.threadId !== 'string' || !b.threadId) throw new Error(tr('Нет письма.', 'No letter.'));
    rootDirOf(b); // the database's root
    decideOffer(b.threadId);
    return { decided: true };
  }));

  /** The dashboard's audit page: what was done in Gmail (later Telegram), and what is linked where (nothing paid, Gmail not asked). */
  app.post('/audit', async (c) => c.json(mailAudit(rootDirOf(await c.req.json<Folders>()))));

  app.post('/mail/search', jsonOr400(async (c) => {
    const { settings, query } = await c.req.json<{ settings: Settings; query: string }>();
    return searchMail(rootDirOf(settings), String(query ?? ''), mailDeps(settings, sessionsDirOf(settings)));
  }));

  /** The user links a conversation to the vacancy of this analysis, or takes it away. */
  for (const [route, change, vacancyOf] of [['link', linkThread, pageVacancy], ['unlink', unlinkThread, pageFolder]] as const)
    app.post(`/mail/${route}`, jsonOr400(async (c) => {
      const { settings, id, threadId } = await c.req.json<{ settings: Settings; id: string; threadId: string }>();
      if (typeof id !== 'string' || typeof threadId !== 'string' || !/^\w{1,64}$/.test(threadId)) throw new Error(tr('Неверный запрос.', 'Bad request.'));
      const r = await change(rootDirOf(settings), vacancyOf(settings, id).folder, threadId, mailDeps(settings, sessionsDirOf(settings)));
      return { ...r, applications: withWindowsFolders(r.applications) };
    }));
}
