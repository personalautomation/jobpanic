// LinkedIn's pages as the extension got them from the job search (docs/linkedin-list.md), kept for a while: what its reading
// (extension/lib/linkedin-list.ts, extract.ts) is tuned by when LinkedIn changes its markup. On the Linux disk, not in the
// root folder, which OneDrive copies.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const PAGES_DIR = path.join(os.homedir(), '.cache', 'jobpanic', 'linkedin');
/** The newest are kept. */
const KEEP = 200;

export function savePage(name: string, html: string, dir = PAGES_DIR, keep = KEEP): void {
  fs.mkdirSync(dir, { recursive: true });
  // The time first: the names sort by it.
  fs.writeFileSync(path.join(dir, `${new Date().toISOString().replace(/\D/g, '').slice(0, 17)}_${name.replace(/[^\w-]+/g, '-').slice(0, 80)}.html`), html);
  for (const old of fs.readdirSync(dir).filter((f) => f.endsWith('.html')).sort().slice(0, -keep)) fs.rmSync(path.join(dir, old), { force: true });
}
