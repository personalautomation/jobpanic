/** The search for the original posting. */
import fs from 'node:fs';
import path from 'node:path';
import type { Hono } from 'hono';
import { listApplications } from '../applications.ts';
import { findSession } from '../vacancy-match.ts';
import type { BoardRef, SourceResult, WebSearch, WebVacancy } from '../../../shared/source.ts';
import { refreshMainUrl } from '../main-url.ts';
import { saveSource, saveWeb, searchOnce, webCandidates, workdayJobs } from '../source.ts';
import { type Folders, type Settings, rootDirOf, sessionsDirOf, noSessions, listedIn } from './common.ts';

export function sourceRoutes(app: Hono) {
  /**
   * The web search for the original posting by Claude (slow, costs tokens), when the extension cannot make it
   * itself (claude -p, or the API refused the browser). The extension verifies the candidates in tabs.
   */
  app.post('/source/candidates', async (c) => {
    const b = await c.req.json<{
      settings: Settings;
      /** The analysis's stable id: the extension's, else the session's. */
      sessionId: string;
      vacancy: WebVacancy;
    }>();
    try {
      // The web step has its own model (settings: a cheap one is enough to find a company site).
      const llm = { ...b.settings, model: b.settings.sourceModel || b.settings.model };
      const r = await searchOnce(sessionsDirOf(b.settings), b.sessionId, () => webCandidates(llm, b.vacancy));
      return c.json({ candidates: r.candidates, companyWebsite: r.companyWebsite });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e), sessionId: b.sessionId }, 500);
    }
  });

  /** Workday boards that refused the extension's own request; curl may get through. */
  app.post('/source/workday', async (c) => {
    const { boards, title } = await c.req.json<{ boards: BoardRef[]; title: string }>();
    return c.json({ jobs: (await Promise.all(boards.slice(0, 5).map((b) => workdayJobs(b, title).catch(() => [])))).flat() });
  });

  /**
   * The search for the original posting of a session (by its id or the extension's): its result (shown again on
   * repeats without searching) and the web search made in the browser. Each part comes when it is ready, maybe
   * more than once.
   */
  app.post('/sessions/:id/source', async (c) => {
    const b = await c.req.json<Folders & { result?: SourceResult; web?: WebSearch }>();
    const sessionsDir = sessionsDirOf(b);
    if (!fs.existsSync(sessionsDir)) return noSessions(c);
    const dir = findSession(sessionsDir, c.req.param('id'));
    if (!dir) return c.json({ ok: true }); // deleted
    try {
      if (b.result) saveSource(dir, b.result);
      if (b.web) saveWeb(dir, b.web);
      // A result may change the main link of the vacancy that lists it (written only when it does).
      const ref = b.result ? listedIn(listApplications(rootDirOf(b)), path.basename(dir)) : undefined;
      if (ref) refreshMainUrl(ref.folder, sessionsDir);
      return c.json({ ok: true });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });
}
