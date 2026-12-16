// An index of the vacancy folders' application.json (the user's decision, 2026-12-16): /mnt/c costs 3-4 ms a file from
// WSL, so reading the ~200 of them on every lookup took a second (a stat costs as much as a read, so no check by date).
// The files stay the master copy; the index is SQLite on the Linux disk (~/.local/state/jobpanic/index.db), by folder:
// the text of its application.json, or null when it has none. Every write of the companion goes through it
// (writeApplication); one made by hand is seen after the companion's next start (`resyncIndex`).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const FILE = process.env.JOBPANIC_INDEX ?? (process.env.VITEST ? ':memory:' : path.join(os.homedir(), '.local', 'state', 'jobpanic', 'index.db'));

let db: DatabaseSync | undefined;
function open(): DatabaseSync {
  if (!db) {
    if (FILE !== ':memory:') fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const d = new DatabaseSync(FILE);
    d.exec('CREATE TABLE IF NOT EXISTS applications (folder TEXT PRIMARY KEY, body TEXT)');
    db = d; // only once it can be used: a failure is tried again on the next call
  }
  return db;
}

/** The text of the folder's application.json as last seen: null without one, undefined when not seen yet. */
export function indexed(folder: string): string | null | undefined {
  const row = open().prepare('SELECT body FROM applications WHERE folder = ?').get(folder) as { body: string | null } | undefined;
  return row?.body;
}

export function remember(folder: string, body: string | null): void {
  open().prepare('INSERT INTO applications (folder, body) VALUES (?, ?) ON CONFLICT(folder) DO UPDATE SET body = excluded.body').run(folder, body);
}

const forget = (folder: string) => void open().prepare('DELETE FROM applications WHERE folder = ?').run(folder);

/** Every folder of the root read again from the disk, without blocking the companion: changes made by hand. */
export async function resyncIndex(rootDir: string, file: string): Promise<void> {
  for (const name of await fs.promises.readdir(rootDir).catch(() => [] as string[])) {
    const folder = path.join(rootDir, name);
    const body = await fs.promises.readFile(path.join(folder, file), 'utf8').catch((e: NodeJS.ErrnoException) => (['ENOENT', 'ENOTDIR'].includes(e.code ?? '') ? null : undefined));
    if (body === undefined) continue; // cannot be read now: kept as it was
    try {
      if (body !== null) JSON.parse(body);
      remember(folder, body);
    } catch {
      forget(folder); // damaged: the scan reads the file itself and says so
    }
  }
}
