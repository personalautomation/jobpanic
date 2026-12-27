// The PDF follows the copy (the user's decision, 2026-12-18): a copy accepted ("Accept all changes", `readyAt`) and edited
// after it, in Word on the phone through OneDrive (docs/mobile.md) or in Word here, is newer than its PDF; once a minute
// the companion runs "Accept all changes" on it again (Word here: it saves the copy when it changed, then writes the PDF), so
// what goes out is what was edited. Only a copy left alone for 3 minutes: Word on the phone saves as it goes, and two
// writers of one OneDrive file make a conflict. Not after the application went out: that PDF is the one sent.
import fs from 'node:fs';
import path from 'node:path';
import { messageOf } from '../../shared/problems.ts';
import { listApplications, updateApplication } from './applications.ts';
import { inFolderOrder, rootDirOf } from './routes/common.ts';
import { savedSettings } from './saved-settings.ts';
import { acceptAll } from './word.ts';

/** How long a copy stays unchanged before its PDF is made: its editing is over. */
const QUIET = 3 * 60_000;
/** A PDF that failed (held by a viewer) is tried again after this; a copy open in Word, after OPEN. */
const AGAIN = 10 * 60_000;
const OPEN = 2 * 60_000;
// Not the synchronous one: tens of files of the slow disk each minute held up every request for half a second.
const mtime = (f: string) => fs.promises.stat(f).then((s) => s.mtimeMs, () => 0);
/** The last try of a copy: its time then, and until when it is not tried again while unchanged (Infinity: done). */
const tried = new Map<string, { at: number; until: number; open?: boolean }>();

async function follow(): Promise<void> {
  for (const { folder, app } of listApplications(rootDirOf(savedSettings() ?? {}))) {
    if (!app.readyAt || app.status === 'applied' || !/\.docx$/i.test(app.cvFile ?? '')) continue;
    const docx = path.join(folder, app.cvFile);
    const at = await mtime(docx);
    const last = tried.get(docx);
    if (at <= (await mtime(docx.replace(/\.docx$/i, '.pdf'))) + 2000 || Date.now() - at < QUIET) continue;
    if (last?.at === at && Date.now() < last.until) continue;
    const name = path.basename(folder);
    const r = await inFolderOrder(folder, () => acceptAll(docx, 'ClosedOnly')).catch((e) => {
      console.error(`PDF not made again after an edit: ${messageOf(e)}`);
      return { pdf: false, open: false };
    });
    if (r.open) {
      if (!last?.open) console.log(`PDF waits for Word to close the copy: ${name}`);
    } else if (r.pdf) {
      if (app.noPdf) updateApplication(folder, (a) => void delete a.noPdf);
      console.log(`PDF made again after an edit: ${name}`);
    } else console.error(`PDF not made again after an edit (held open?): ${name}`);
    tried.set(docx, { at: await mtime(docx), until: r.pdf ? Infinity : Date.now() + (r.open ? OPEN : AGAIN), open: r.open });
  }
}

export function followPdfs(): void {
  setInterval(() => void follow().catch((e) => console.error(`PDF follow: ${messageOf(e)}`)), 60_000).unref();
}
