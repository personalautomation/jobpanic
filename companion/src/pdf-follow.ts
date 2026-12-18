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
/** The last try of a copy: one that failed is tried again when it changes or after AGAIN; one open in Word, every 2 minutes. */
const tried = new Map<string, { at: number; ok: boolean; when: number; open?: boolean }>();
/** A PDF that failed (held by a viewer) is tried again after this. */
const AGAIN = 10 * 60_000;

async function follow(): Promise<void> {
  for (const { folder, app } of listApplications(rootDirOf(savedSettings() ?? {}))) {
    if (!app.readyAt || app.status === 'applied' || !/\.docx$/i.test(app.cvFile ?? '')) continue;
    const docx = path.join(folder, app.cvFile);
    const at = mtime(docx);
    const last = tried.get(docx);
    if (at <= mtime(docx.replace(/\.docx$/i, '.pdf')) + 2000 || Date.now() - at < QUIET) continue;
    if (last?.at === at && (last.ok || Date.now() - last.when < (last.open ? 2 * 60_000 : AGAIN))) continue;
    let ok = false;
    let open = false;
    try {
      const r = await inFolderOrder(folder, () => acceptAll(docx, true));
      ok = r.pdf;
      open = !!r.open;
      if (r.open) {
        if (!last?.open) console.log(`PDF waits for Word to close the copy: ${path.basename(folder)}`);
      }
      else if (ok) console.log(`PDF made again after an edit: ${path.basename(folder)}`);
      else console.error(`PDF not made again after an edit (held open?): ${path.basename(folder)}`);
    } catch (e) {
      console.error(`PDF not made again after an edit: ${messageOf(e)}`);
    }
    tried.set(docx, { at: mtime(docx), ok, when: Date.now(), open });
  }
}

export function followPdfs(): void {
  setInterval(() => void follow().catch((e) => console.error(`PDF follow: ${messageOf(e)}`)), 60_000).unref();
}
