/** The resume copy in Word: building it (q8), "Принять все правки", the folder in Explorer. */
import fs from 'node:fs';
import path from 'node:path';
import type { Hono } from 'hono';
import { tr } from '../../../shared/i18n.ts';
import type { CvTemplate } from '../../../shared/analysis.ts';
import { readApplication, setReady } from '../applications.ts';
import { toWindowsPath } from '../config.ts';
import { ensureApplication, locateCv, prepareCv } from '../cv.ts';
import { acceptAll, openForReview, openInExplorer, showInFolder } from '../word.ts';
import { sessionDir } from '../sessions.ts';
import { type Folders, minKeywordsOf, rootDirOf, masterCvDirOf, sessionsDirOf, takeForms, inFolderOrder, folderOfSession } from './common.ts';

export function cvRoutes(app: Hono) {
  app.post('/sessions/:id/cv', async (c) => {
    const s = await c.req.json<Folders & { template?: CvTemplate }>().catch(() => ({}) as Folders & { template?: CvTemplate });
    if (s.template !== undefined && s.template !== 'standard' && s.template !== 'pmo') return c.json({ error: tr('Неизвестный шаблон резюме.', 'Unknown resume template.') }, 400);
    try {
      const dir = sessionDir(sessionsDirOf(s), c.req.param('id'));
      const opts = { sessionDir: dir, rootDir: rootDirOf(s), masterCvDir: masterCvDirOf(s), positionMinKeywords: minKeywordsOf(s), template: s.template };
      // In the folder's queue with accept and the closes: two quick clicks must not build one copy twice.
      const folder = ensureApplication(opts).folder;
      takeForms(s);
      const r = await inFolderOrder(folder, () => prepareCv(opts));
      // Word opens as its own queued job: the answer does not wait for Word (up to 90 s with a dialog),
      // and a close queued later by "Отклик отправлен" still comes after the open.
      if (r.open) void inFolderOrder(folder, () => openForReview(r.file));
      return c.json({ ok: true, created: r.created, file: toWindowsPath(r.file), note: r.note, application: { ...r.app, folder: toWindowsPath(r.folder) } });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });

  app.post('/sessions/:id/cv/accept', async (c) => {
    const s = await c.req.json<Folders>().catch(() => ({}) as Folders);
    try {
      const dir = sessionDir(sessionsDirOf(s), c.req.param('id'));
      const where = () => locateCv({ sessionDir: dir, rootDir: rootDirOf(s) });
      const { folder, file: seen } = where();
      const { accepted, pdf, app, shown, file } = await inFolderOrder(folder, async () => {
        // A rebuild queued before may have replaced the copy: never accept one the user has not seen.
        const { file } = where();
        if (file !== seen) throw new Error(tr('Копия резюме пересобрана: проверьте её в Word и нажмите ещё раз.', 'The resume copy was rebuilt: check it in Word and press again.'));
        const { accepted, pdf } = await acceptAll(file);
        const app = setReady(folder);
        // Every click opens it: the click is how the user asks for the file to drag into the form.
        return { accepted, pdf, app, shown: await showInFolder(file), file };
      });
      return c.json({ ok: true, accepted, pdf, shown, file: toWindowsPath(file), application: { ...app, folder: toWindowsPath(folder) } });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });

  /** Opens the vacancy folder in Explorer, with the resume selected when it is there. */
  app.post('/sessions/:id/open-folder', async (c) => {
    const s = await c.req.json<Folders>().catch(() => ({}) as Folders);
    try {
      const { folder } = folderOfSession(s, c.req.param('id'));
      // In the folder's queue: a close still pending after "Отклик отправлен" must not shut this window.
      await inFolderOrder(folder, () => {
        const cvFile = readApplication(folder)?.cvFile;
        const file = cvFile ? path.join(folder, cvFile) : '';
        return openInExplorer(file && fs.existsSync(file) ? file : folder);
      });
      return c.json({ ok: true });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });
}
