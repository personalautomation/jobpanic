// The PDF follows the copy (the user's decision, 2026-12-18): a copy accepted ("Accept all changes", `readyAt`) and edited
// after it, in Word on the phone through OneDrive (docs/mobile.md) or in Word here, is newer than its PDF; once a minute
// the companion runs "Accept all changes" on it again (Word here: it saves the copy when it changed, then writes the PDF), so
// what goes out is what was edited. Only a copy left alone for 3 minutes: Word on the phone saves as it goes, and two
// writers of one OneDrive file make a conflict. Not after the application went out: that PDF is the one sent.
import fs from 'node:fs';
import path from 'node:path';
import { messageOf } from '../../shared/problems.ts';
import { listApplications } from './applications.ts';
import { inFolderOrder, rootDirOf } from './routes/common.ts';
import { savedSettings } from './saved-settings.ts';
import { acceptAll } from './word.ts';

/** How long a copy stays unchanged before its PDF is made: its editing is over. */
const QUIET = 3 * 60_000;
const mtime = (f: string) => (fs.existsSync(f) ? fs.statSync(f).mtimeMs : 0);
/** The copy's time after the last try: one that Word could not turn into a PDF is tried again only when it changes. */
const tried = new Map<string, number>();

async function follow(): Promise<void> {
  for (const { folder, app } of listApplications(rootDirOf(savedSettings() ?? {}))) {
    if (!app.readyAt || app.status === 'applied' || !/\.docx$/i.test(app.cvFile ?? '')) continue;
    const docx = path.join(folder, app.cvFile);
    const at = mtime(docx);
    if (at <= mtime(docx.replace(/\.docx$/i, '.pdf')) + 2000 || tried.get(docx) === at || Date.now() - at < QUIET) continue;
    try {
      const { pdf } = await inFolderOrder(folder, () => acceptAll(docx));
      if (pdf) console.log(`PDF made again after an edit: ${path.basename(folder)}`);
      else console.error(`PDF not made again after an edit (held open?): ${path.basename(folder)}`);
    } catch (e) {
      console.error(`PDF not made again after an edit: ${messageOf(e)}`);
    }
    tried.set(docx, mtime(docx));
  }
}

export function followPdfs(): void {
  setInterval(() => void follow().catch((e) => console.error(`PDF follow: ${messageOf(e)}`)), 60_000).unref();
}
