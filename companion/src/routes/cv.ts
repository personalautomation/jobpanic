/** The resume copy in Word: building it (q8), "Принять все правки", the folder in Explorer. */
import { config } from '../../../shared/config.ts';
import fs from 'node:fs';
import path from 'node:path';
import type { Hono } from 'hono';
import { tr } from '../../../shared/i18n.ts';
import type { CvTemplate } from '../../../shared/analysis.ts';
import { listApplications, readApplication, setReady } from '../applications.ts';
import { toWindowsPath } from '../config.ts';
import { applicationOf, ensureApplication, locateCv, prepareCv } from '../cv.ts';
import { acceptAll, openForReview, openInExplorer, showInFolder } from '../word.ts';
import { sessionDir } from '../sessions.ts';
import { fromPhone } from '../phone.ts';
import { type Folders, minKeywordsOf, rootDirOf, masterCvDirOf, sessionsDirOf, takeForms, inFolderOrder, folderOfSession, jsonOr400, withWindowsFolder, bodyOf, sessionIdOf } from './common.ts';

export function cvRoutes(app: Hono) {
  app.post('/sessions/:id/cv', jsonOr400(async (c) => {
    const s = await bodyOf<Folders & { template?: CvTemplate }>(c);
    // A template of the configuration only: its folder is a path in masterCV.
    if (s.template !== undefined && !config().templates.some((t) => t.id === s.template)) throw new Error(tr('Неизвестный шаблон резюме.', 'Unknown resume template.'));
    const dir = sessionDir(sessionsDirOf(s), c.req.param('id')!);
    const opts = { sessionDir: dir, rootDir: rootDirOf(s), masterCvDir: masterCvDirOf(s), positionMinKeywords: minKeywordsOf(s), template: s.template };
    // In the folder's queue with accept and the closes: two quick clicks must not build one copy twice.
    const apps = listApplications(opts.rootDir);
    const folder = ensureApplication({ ...opts, apps }).folder;
    takeForms(s, apps);
    const r = await inFolderOrder(folder, () => prepareCv(opts));
    // Word opens as its own queued job: the answer does not wait for Word (up to 90 s with a dialog),
    // and a close queued later by "Отклик отправлен" still comes after the open.
    // From the phone (docs/mobile.md) nothing opens on the laptop's screen: the changes are read on the vacancy's page.
    if (r.open && !fromPhone(c)) void inFolderOrder(folder, () => openForReview(r.file));
    return { ok: true, created: r.created, file: toWindowsPath(r.file), note: r.note, application: withWindowsFolder(r.folder, r.app) };
  }));

  app.post('/sessions/:id/cv/accept', jsonOr400(async (c) => {
    const s = await bodyOf<Folders>(c);
    const dir = sessionDir(sessionsDirOf(s), c.req.param('id')!);
    const where = () => locateCv({ sessionDir: dir, rootDir: rootDirOf(s) });
    const { folder, file: seen } = where();
    const { accepted, pdf, app, shown, file } = await inFolderOrder(folder, async () => {
      // A rebuild queued before may have replaced the copy: never accept one the user has not seen.
      const { file } = where();
      if (file !== seen) throw new Error(tr('Копия резюме пересобрана: проверьте её в Word и нажмите ещё раз.', 'The resume copy was rebuilt: check it in Word and press again.'));
      const { accepted, pdf } = await acceptAll(file);
      const app = setReady(folder);
      // Every click opens it: the click is how the user asks for the file to drag into the form.
      return { accepted, pdf, app, shown: fromPhone(c) || (await showInFolder(file)), file };
    });
    return { ok: true, accepted, pdf, shown, file: toWindowsPath(file), application: withWindowsFolder(folder, app) };
  }));

  /**
   * The resume's PDF for the application form (attached by the panel, docs/forms.md): only the one the user approved, made
   * by "Accept all changes" (`readyAt`); none without a folder or before.
   */
  app.post('/sessions/:id/cv/pdf', jsonOr400(async (c) => {
    const s = await bodyOf<Folders>(c);
    // Found as the accept finds it: by the vacancy's other analyses too; a prep made before the session names its clientId.
    const sessionsDir = sessionsDirOf(s);
    const ref = applicationOf(sessionDir(sessionsDir, sessionIdOf(sessionsDir, c.req.param('id'))!), rootDirOf(s));
    const docx = ref?.app.readyAt && ref.app.cvFile ? path.join(ref.folder, ref.app.cvFile) : '';
    const file = docx.replace(/\.docx$/i, '.pdf');
    // Only a PDF made after the copy's last change: a failed export leaves an older one under the name.
    if (!docx || !fs.existsSync(file) || (fs.existsSync(docx) && fs.statSync(file).mtimeMs < fs.statSync(docx).mtimeMs)) return { ok: true, file: null };
    return { ok: true, file: { name: path.basename(file), data: fs.readFileSync(file).toString('base64') } };
  }));

  /** The resume's copy (docx) or, once accepted, its PDF, for the phone to download (docs/mobile.md). */
  app.post('/sessions/:id/cv/file', async (c) => {
    const s = await bodyOf<Folders & { kind?: 'docx' | 'pdf' }>(c);
    const sessionsDir = sessionsDirOf(s);
    const id = sessionIdOf(sessionsDir, c.req.param('id'));
    const ref = id ? applicationOf(sessionDir(sessionsDir, id), rootDirOf(s)) : undefined;
    const docx = ref?.app.cvFile ? path.join(ref.folder, ref.app.cvFile) : '';
    const file = s.kind === 'pdf' && /\.docx$/i.test(docx) ? docx.replace(/\.docx$/i, '.pdf') : s.kind === 'pdf' ? '' : docx;
    // A PDF only as /cv/pdf gives it: made after the copy's last change (a failed export leaves an older one).
    const stale = () => s.kind === 'pdf' && (!ref?.app.readyAt || fs.statSync(file).mtimeMs < fs.statSync(docx).mtimeMs);
    if (!docx || !fs.existsSync(docx) || !fs.existsSync(file) || stale()) return c.json({ error: tr('Файла резюме нет: для PDF нажмите «Принять все правки».', 'There is no resume file: for the PDF press “Accept all changes”.') }, 404);
    const type = s.kind === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    return c.body(fs.readFileSync(file), 200, { 'content-type': type, 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(file))}` });
  });

  /** Opens the vacancy folder in Explorer, with the resume selected when it is there. */
  app.post('/sessions/:id/open-folder', jsonOr400(async (c) => {
    const s = await bodyOf<Folders>(c);
    const { folder } = folderOfSession(s, c.req.param('id')!);
    // In the folder's queue: a close still pending after "Отклик отправлен" must not shut this window.
    await inFolderOrder(folder, () => {
      const cvFile = readApplication(folder)?.cvFile;
      const file = cvFile ? path.join(folder, cvFile) : '';
      return openInExplorer(file && fs.existsSync(file) ? file : folder);
    });
    return { ok: true };
  }));
}
