/** The resume copy in Word: building it (q8), "Принять все правки", the folder in Explorer. */
import { config } from '../../../shared/config.ts';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Hono } from 'hono';
import { tr } from '../../../shared/i18n.ts';
import { messageOf } from '../../../shared/problems.ts';
import { type CvTemplate, appTemplate } from '../../../shared/analysis.ts';
import { listApplications, readApplication, setReady, updateApplication } from '../applications.ts';
import { toWindowsPath } from '../config.ts';
import { applyAgain } from '../again.ts';
import { applicationOf, ensureApplication, locateCv, prepareCv, replaceCv } from '../cv.ts';
import { acceptAll, openForReview, openInExplorer, showInFolder } from '../word.ts';
import { sessionDir } from '../sessions.ts';
import { letterFor, writeLetter } from '../cover-letter.ts';
import { settingsOrThrow } from '../saved-settings.ts';
import { fromPhone } from '../phone.ts';
import { type Folders, minKeywordsOf, rootDirOf, masterCvDirOf, sessionsDirOf, takeForms, inFolderOrder, folderOfSession, jsonOr400, withWindowsFolder, bodyOf, sessionIdOf, vacancyById } from './common.ts';

/**
 * The resume's PDF the user approved ("Accept all changes", `readyAt`), or '': only one made after the copy's last change
 * (a failed export leaves an older one under the name).
 */
function approvedPdf(ref: ReturnType<typeof applicationOf> | undefined): string {
  const docx = ref?.app.readyAt && ref.app.cvFile ? path.join(ref.folder, ref.app.cvFile) : '';
  const pdf = /\.docx$/i.test(docx) ? docx.replace(/\.docx$/i, '.pdf') : '';
  return pdf && fs.existsSync(pdf) && !(fs.existsSync(docx) && fs.statSync(pdf).mtimeMs < fs.statSync(docx).mtimeMs) ? pdf : '';
}

/** After an accept that wrote no PDF (held by a viewer): tried again, in seconds after the try before; the panel asks for it meanwhile (`RESUME_AGAIN_S`). */
const PDF_AGAIN_S = [15, 30, 60];
async function pdfAgain(folder: string, file: string, readyAt: string): Promise<void> {
  for (const s of PDF_AGAIN_S) {
    await sleep(s * 1000, undefined, { ref: false });
    const done = await inFolderOrder(folder, async () => {
      // Accepted again, rebuilt or sent meanwhile: not this accept's any more.
      const app = readApplication(folder);
      if (app?.readyAt !== readyAt || app.status === 'applied') return true;
      const { pdf } = await acceptAll(file, 'Unedited');
      if (pdf) updateApplication(folder, (a) => void delete a.noPdf);
      return pdf;
    });
    if (done) return;
  }
}

export function cvRoutes(app: Hono) {
  /** The cover letter in the vacancy's folder; `write`: made when there is none (cover-letter.ts). */
  app.post('/sessions/:id/cover', jsonOr400(async (c) => {
    const b = await bodyOf<Folders & { write?: unknown; language?: unknown }>(c);
    // By the extension's id too: a prep made before the session names it.
    const { id, ref } = vacancyById(b, c.req.param('id')!);
    if (!ref) return { letter: null };
    const make = async (language?: string) => {
      const s = settingsOrThrow();
      const { letter } = await writeLetter(s, sessionDir(sessionsDirOf(b), id), masterCvDirOf(b), {
        rules: 'cover-letter.md',
        task: 'You write the cover letter of a job application for the candidate below; it goes with the resume named as chosen.',
        template: appTemplate(ref.app, undefined), // the copy's beside it, whatever a newer analysis says
        language,
      });
      return letter;
    };
    return { letter: await letterFor(ref, b.write === true, String(b.language ?? ''), make) };
  }));

  app.post('/sessions/:id/cv', jsonOr400(async (c) => {
    const s = await bodyOf<Folders & { template?: CvTemplate; again?: boolean }>(c);
    // A template of the configuration only: its folder is a path in masterCV.
    if (s.template !== undefined && !config().templates.some((t) => t.id === s.template)) throw new Error(tr('Неизвестный шаблон резюме.', 'Unknown resume template.'));
    const dir = sessionDir(sessionsDirOf(s), c.req.param('id')!);
    const opts = { sessionDir: dir, rootDir: rootDirOf(s), masterCvDir: masterCvDirOf(s), positionMinKeywords: minKeywordsOf(s), template: s.template };
    // In the folder's queue with accept and the closes: two quick clicks must not build one copy twice.
    let apps = listApplications(opts.rootDir);
    const sent = s.again ? applyAgain({ ...opts, apps }) : null;
    if (sent) apps = listApplications(opts.rootDir);
    const folder = ensureApplication({ ...opts, apps }).folder;
    takeForms(s, apps);
    const r = await inFolderOrder(folder, () => prepareCv(opts));
    // Word opens as its own queued job: the answer does not wait for Word (up to 90 s with a dialog),
    // and a close queued later by "Отклик отправлен" still comes after the open.
    // From the phone (docs/mobile.md) nothing opens on the laptop's screen: the changes are read on the vacancy's page.
    if (r.open && !fromPhone(c)) void inFolderOrder(folder, () => openForReview(r.file));
    return { ok: true, created: r.created, file: toWindowsPath(r.file), note: r.note, application: withWindowsFolder(r.folder, r.app), ...(sent && { sent: withWindowsFolder(sent, readApplication(sent)!) }) };
  }));

  /** The copy edited in Word on the phone, back in its place (docs/mobile.md): the one it replaces goes to old\. */
  app.post('/sessions/:id/cv/upload', jsonOr400(async (c) => {
    const s = await bodyOf<Folders & { data?: string }>(c);
    const bytes = Buffer.from(typeof s.data === 'string' ? s.data : '', 'base64');
    // A .docx is a zip ("PK") naming word/document.xml: a photo, a PDF or a spreadsheet picked by mistake must not take the copy's place.
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || !bytes.includes('word/document.xml')) throw new Error(tr('Это не файл .docx.', 'This is not a .docx file.'));
    const { folder, file } = locateCv({ sessionDir: sessionDir(sessionsDirOf(s), c.req.param('id')!), rootDir: rootDirOf(s) });
    const app = await inFolderOrder(folder, () => replaceCv(folder, file, bytes));
    return { ok: true, application: withWindowsFolder(folder, app) };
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
      const app = setReady(folder, pdf);
      // Not awaited: it waits for this folder's queue, held by this job.
      if (!pdf) void pdfAgain(folder, file, app.readyAt!).catch((e) => console.error(`PDF not made again after the accept: ${messageOf(e)}`));
      // Every click opens it: the click is how the user asks for the file to drag into the form. The PDF, not the copy: that one is
      // open in Word, and Chrome's file dialog refuses it ("This file is in use").
      const toAttach = pdf ? file.replace(/\.docx$/i, '.pdf') : file;
      return { accepted, pdf, app, shown: fromPhone(c) || (await showInFolder(toAttach)), file: toAttach };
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
    const file = approvedPdf(applicationOf(sessionDir(sessionsDir, sessionIdOf(sessionsDir, c.req.param('id'))!), rootDirOf(s)));
    if (!file) return { ok: true, file: null };
    return { ok: true, file: { name: path.basename(file), data: fs.readFileSync(file).toString('base64') } };
  }));

  /** The resume's copy (docx) or, once accepted, its PDF, for the phone to download (docs/mobile.md). */
  app.post('/sessions/:id/cv/file', async (c) => {
    const s = await bodyOf<Folders & { kind?: 'docx' | 'pdf' }>(c);
    const sessionsDir = sessionsDirOf(s);
    const id = sessionIdOf(sessionsDir, c.req.param('id'));
    const ref = id ? applicationOf(sessionDir(sessionsDir, id), rootDirOf(s)) : undefined;
    const docx = ref?.app.cvFile ? path.join(ref.folder, ref.app.cvFile) : '';
    const file = !docx || !fs.existsSync(docx) ? '' : s.kind === 'pdf' ? approvedPdf(ref) : docx;
    if (!file) return c.json({ error: tr('Файла резюме нет: для PDF нажмите «Принять все правки».', 'There is no resume file: for the PDF press “Accept all changes”.') }, 404);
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
