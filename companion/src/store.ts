// The companion's data (the user's decision, 2026-12-16): SQLite on the Linux disk, ~/.local/state/jobpanic/jobpanic.db,
// the master copy: the vacancies' applications and texts, the letters with their texts, the recorded forms, the analyses'
// texts and state, the mail check's state and the audit journal, the user's marks without a folder, and the Hirify queue. Files on the Windows disk stay only for what Word, a form or a chat in Claude opens
// (resumes and changes.md, the analyses' other files), and the configuration and the problem log (made to be read and edited). /mnt/c costs 3-4 ms a file from WSL; this is local.
// Only the companion writes it, one process, with the synchronous node:sqlite: a read-change-write is never split.
// A copy goes to the Windows Documents folder (OneDrive backs it up; Downloads is not), a minute after a change, at most once a minute, and
// when the companion stops; a missing database is taken from it at the start.
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { toLinuxPath, WIN_HOME } from './config.ts';
import { tr } from '../../shared/i18n.ts';

export const FILE = process.env.JOBPANIC_DB ?? (process.env.VITEST ? ':memory:' : path.join(os.homedir(), '.local', 'state', 'jobpanic', 'jobpanic.db'));

// The schema's versions, in order (PRAGMA user_version counts those applied): a change is a new one, never an edit.
// What links things is in columns, so the database keeps it right: an analysis and a letter belong to one vacancy each
// (their keys), the audit journal is only added to (triggers). What belongs to one row and links nothing stays JSON (`body`).
export const MIGRATIONS = [
  `CREATE TABLE vacancy (id INTEGER PRIMARY KEY, folder TEXT NOT NULL UNIQUE, duplicate_of INTEGER REFERENCES vacancy(id), body TEXT NOT NULL);
   CREATE TABLE vacancy_session (session_id TEXT PRIMARY KEY, vacancy_id INTEGER NOT NULL REFERENCES vacancy(id) ON DELETE CASCADE, n INTEGER NOT NULL);
   CREATE TABLE vacancy_url (vacancy_id INTEGER NOT NULL REFERENCES vacancy(id) ON DELETE CASCADE, n INTEGER NOT NULL, url TEXT NOT NULL, canonical TEXT NOT NULL, PRIMARY KEY (vacancy_id, n));
   CREATE INDEX vacancy_url_canonical ON vacancy_url (canonical);
   CREATE TABLE vacancy_email (vacancy_id INTEGER NOT NULL REFERENCES vacancy(id) ON DELETE CASCADE, n INTEGER NOT NULL, address TEXT NOT NULL, source TEXT NOT NULL, PRIMARY KEY (vacancy_id, n));
   CREATE INDEX vacancy_email_address ON vacancy_email (address);
   CREATE TABLE letter (message_id TEXT PRIMARY KEY, vacancy_id INTEGER NOT NULL REFERENCES vacancy(id) ON DELETE CASCADE, n INTEGER NOT NULL, thread_id TEXT NOT NULL, date TEXT NOT NULL, body TEXT NOT NULL);
   CREATE INDEX letter_thread ON letter (thread_id);
   CREATE TABLE audit (n INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, channel TEXT NOT NULL, body TEXT NOT NULL);
   CREATE TRIGGER audit_not_changed BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT, 'the audit journal is only added to'); END;
   CREATE TRIGGER audit_not_deleted BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT, 'the audit journal is only added to'); END;
   CREATE TABLE mail_seen (message_id TEXT PRIMARY KEY);
   CREATE TABLE hirify_item (key TEXT PRIMARY KEY, body TEXT NOT NULL);
   CREATE TABLE doc (key TEXT PRIMARY KEY, body TEXT NOT NULL);
   CREATE TABLE session_cache (dir TEXT PRIMARY KEY, body TEXT NOT NULL);`,
  // The letters' texts, as they are (the user's decision, 2026-12-16: denormalized, nothing queries them), by message id
  // alone: a letter not linked (or Hirify's) has one too, and moving a thread never touches them. The recorded forms: the
  // record (`body`, form.json then) and the requests around the presses; waiting ones have no vacancy; their pages gzipped.
  `CREATE TABLE letter_text (message_id TEXT PRIMARY KEY, text TEXT NOT NULL);
   CREATE TABLE form (id TEXT PRIMARY KEY, vacancy_id INTEGER REFERENCES vacancy(id) ON DELETE CASCADE, body TEXT NOT NULL, network TEXT);
   CREATE INDEX form_vacancy ON form (vacancy_id);
   CREATE TABLE form_page (form_id TEXT NOT NULL REFERENCES form(id) ON DELETE CASCADE, name TEXT NOT NULL, html BLOB NOT NULL, PRIMARY KEY (form_id, name));`,
  // The vacancy's addresses and e-mail addresses back into its body: nothing looked them up by SQL (the user's decision,
  // 2026-12-16). The texts of the vacancies and of the analyses (vacancy.md then), as they are. A removed vacancy keeps its
  // row (`removed_at`), out of every list.
  `UPDATE vacancy SET body = json_set(body, '$.urls', json((SELECT json_group_array(url ORDER BY n) FROM vacancy_url WHERE vacancy_id = vacancy.id)));
   UPDATE vacancy SET body = json_set(body, '$.emails', json((SELECT json_group_array(json_object('address', address, 'source', source) ORDER BY n) FROM vacancy_email WHERE vacancy_id = vacancy.id)))
     WHERE json_type(body, '$.emails') IS NOT NULL;
   DROP TABLE vacancy_url;
   DROP TABLE vacancy_email;
   ALTER TABLE vacancy ADD COLUMN removed_at TEXT;
   CREATE TABLE vacancy_text (vacancy_id INTEGER PRIMARY KEY REFERENCES vacancy(id) ON DELETE CASCADE, text TEXT NOT NULL);
   CREATE TABLE session_text (session_id TEXT PRIMARY KEY, text TEXT NOT NULL);`,
  // An analysis's state, under the names its files had (session-docs.ts; the meta's row marks a saved analysis): the
  // cache of the analyses read from the disk is no longer needed. The lines of the template a vacancy's resume copy was
  // made from (its folder's master.json then), to show what the copy changed (cv-diff.ts).
  `CREATE TABLE session_doc (session_id TEXT NOT NULL, name TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (session_id, name));
   DROP TABLE session_cache;
   CREATE TABLE vacancy_master (vacancy_id INTEGER PRIMARY KEY REFERENCES vacancy(id) ON DELETE CASCADE, lines TEXT NOT NULL);`,
  // The forms' pages are files again, by the form's id (forms.ts, the user's decision, 2026-12-16: only to look at, large,
  // and the database is copied a minute after a change, at most once a minute). No database held any yet (this branch never ran on real data): dropped.
  `DROP TABLE form_page;
   DELETE FROM session_doc WHERE name = 'form-prep.json';`,
  // The user's marks of vacancies without a folder, a row each (user-marks.ts; the user's decision, 2026-12-27): before, one
  // document. `value` null: taken away; `seq` counts the changes. The document's last change is kept, for the browsers' first sync.
  `CREATE TABLE user_mark (key TEXT NOT NULL, what TEXT NOT NULL, at TEXT NOT NULL, value TEXT, seq INTEGER NOT NULL, PRIMARY KEY (key, what));
   CREATE INDEX user_mark_seq ON user_mark (seq);
   INSERT INTO user_mark (key, what, at, value, seq)
     SELECT key, what, at, value, row_number() OVER (ORDER BY what, key) FROM (
       SELECT j.key AS key, 'outcomes' AS what, coalesce(j.value ->> '$.at', '') AS at, j.value AS value FROM doc, json_each(doc.body, '$.outcomes') j WHERE doc.key = 'user-marks'
       UNION ALL SELECT j.key, 'rounds', doc.body ->> '$.changedAt', CAST(j.value AS TEXT) FROM doc, json_each(doc.body, '$.rounds') j WHERE doc.key = 'user-marks'
       UNION ALL SELECT j.key, 'later', coalesce(j.value ->> '$.at', ''), j.value FROM doc, json_each(doc.body, '$.later') j WHERE doc.key = 'user-marks');
   INSERT INTO doc (key, body) SELECT 'user-marks-from', json_quote(body ->> '$.changedAt') FROM doc WHERE key = 'user-marks';
   DELETE FROM doc WHERE key = 'user-marks';`,
];

let db: DatabaseSync | undefined;
export function store(): DatabaseSync {
  if (!db) {
    if (FILE !== ':memory:') {
      fs.mkdirSync(path.dirname(FILE), { recursive: true });
      if (!fs.existsSync(FILE)) restore();
    }
    const d = new DatabaseSync(FILE);
    d.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
    const { user_version: at } = d.prepare('PRAGMA user_version').get() as { user_version: number };
    try {
      for (let v = at; v < MIGRATIONS.length; v++) d.exec(`BEGIN; ${MIGRATIONS[v]} PRAGMA user_version = ${v + 1}; COMMIT;`);
    } catch (e) {
      if (d.isTransaction) d.exec('ROLLBACK');
      d.close();
      throw e;
    }
    db = d; // only once it can be used: a failure is tried again on the next call
  }
  return db;
}

/** Tests: every one starts with a new, empty database in memory (vitest.setup.ts). */
export function resetStore(): void {
  db?.close();
  db = undefined;
}

const changes = () => (db!.prepare('SELECT total_changes() AS n').get() as { n: number }).n;

/** In one transaction (or in the one already open); a change is copied to Documents later (nothing changed: no copy). */
export function write<T>(change: () => T): T {
  const d = store();
  if (d.isTransaction) return change();
  const before = changes();
  d.exec('BEGIN IMMEDIATE');
  try {
    const out = change();
    d.exec('COMMIT');
    if (dirty || changes() !== before) backupSoon();
    return out;
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  }
}

/** The row stored, or its other columns changed when one with its key (the first `keys` columns) is there. */
export function put(table: string, row: Record<string, SQLInputValue>, keys = 1): void {
  const cols = Object.keys(row);
  const set = cols.slice(keys).map((c) => `${c} = excluded.${c}`).join(', ');
  write(() =>
    store()
      .prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')}) ON CONFLICT(${cols.slice(0, keys).join(', ')}) DO UPDATE SET ${set}`)
      .run(...Object.values(row)),
  );
}

/** Whether the file is not there (as opposed to one that cannot be read now). */
export const isMissing = (e: unknown) => ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '');

/** A document kept whole (the mail check's state, the Hirify window's decisions): undefined when there is none. */
export function readDoc<T>(key: string): T | undefined {
  const row = store().prepare('SELECT body FROM doc WHERE key = ?').get(key) as { body: string } | undefined;
  return row && (JSON.parse(row.body) as T);
}

/** The same again is no change (each sync sends the prepared forms): no copy to Documents for it. */
export function writeDoc(key: string, value: unknown): void {
  const body = JSON.stringify(value);
  if (!store().prepare('SELECT 1 FROM doc WHERE key = ? AND body = ?').get(key, body)) put('doc', { key, body });
}

// The copy in Documents. Not in tests, nor in a companion with a database of its own (JOBPANIC_DB).
const backups = FILE !== ':memory:' && !process.env.JOBPANIC_DB;
let documents: string | undefined;
const PS = '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';
// UTF-8, not the console's code page: a Cyrillic user name or «Документы».
const PS_ARGS = ['-NoProfile', '-Command', "[Console]::OutputEncoding = [Text.Encoding]::UTF8; [Environment]::GetFolderPath('MyDocuments')"];
const PS_OPTIONS = { encoding: 'utf8', timeout: 20_000 } as const;
const documentsOf = (out: string) => (documents = out.trim() ? toLinuxPath(out.trim()) : path.join(WIN_HOME, 'Documents'));
const fileIn = (dir: string) => path.join(dir, 'JobPanic', 'jobpanic.db');

/** <Documents>\JobPanic\jobpanic.db: the folder as Windows names it (OneDrive moves it), else the usual one. Blocks: the start and the stop only. */
function backupFile(): string {
  if (!documents)
    try {
      documentsOf(execFileSync(PS, PS_ARGS, PS_OPTIONS));
    } catch {
      documentsOf('');
    }
  return fileIn(documents!);
}

/** The same, without blocking the requests (PowerShell takes a second or more). */
const backupFileSoon = (): Promise<string> =>
  documents ? Promise.resolve(fileIn(documents)) : new Promise((done) => execFile(PS, PS_ARGS, PS_OPTIONS, (e, out) => done(fileIn(documentsOf(e ? '' : out)))));

function restore(): void {
  if (!backups) return;
  const copy = backupFile();
  if (fs.existsSync(copy)) {
    fs.copyFileSync(copy, FILE);
    console.log(`database restored from ${copy}`);
  }
}

/** The copy made on the Linux disk first: the only part that blocks. */
function vacuumLocal(): string {
  const local = `${FILE}.backup`;
  fs.rmSync(local, { force: true });
  db!.prepare('VACUUM INTO ?').run(local);
  return local;
}

/** Whole or not at all: made here, then copied beside the old copy and renamed over it (OneDrive never sees half of it). */
export function backup(): void {
  if (!backups || !db) return;
  const local = vacuumLocal();
  const copy = backupFile();
  fs.mkdirSync(path.dirname(copy), { recursive: true });
  fs.copyFileSync(local, `${copy}.tmp`);
  fs.renameSync(`${copy}.tmp`, copy);
  fs.rmSync(local, { force: true });
}

/** The same while the companion runs: only `VACUUM INTO` on the Linux disk blocks; the copy to /mnt/c does not. */
async function backupInBackground(): Promise<void> {
  const local = vacuumLocal();
  const copy = await backupFileSoon();
  await fs.promises.mkdir(path.dirname(copy), { recursive: true });
  await fs.promises.copyFile(local, `${copy}.tmp`);
  await fs.promises.rename(`${copy}.tmp`, copy);
  await fs.promises.rm(local, { force: true });
}

let timer: NodeJS.Timeout | undefined;
/** Changed since the last copy made (a change during a copy waits for the next one); at the start too: the process before may have been killed before its copy. */
let dirty = true;
/** A copy on its way: never two at once. */
let copying = false;
function backupSoon(): void {
  if (!backups) return;
  dirty = true;
  if (timer) return; // a minute after the first change, not the last: a companion always busy still copies
  timer = setTimeout(() => {
    timer = undefined;
    if (copying) return backupSoon(); // the next minute
    if (!db) return;
    copying = true;
    dirty = false;
    backupInBackground()
      .catch((e) => {
        dirty = true; // tried again with the next write
        console.warn(`database not copied to Documents: ${(e as Error)?.message}`);
      })
      .finally(() => (copying = false));
  }, 60_000).unref();
}

/** systemd stops the companion with SIGTERM: the last changes are copied first. */
export function backupOnExit(): void {
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const)
    process.once(signal, () => {
      try {
        if (dirty) backup();
      } catch (e) {
        console.warn(`database not copied to Documents: ${(e as Error)?.message}`);
      }
      process.exit(0);
    });
}

// The root the database belongs to (the user's decision, 2026-12-16: a simple check): its rows name folders under it.
// Written by the first request (or start) that names one, and followed while the database holds no vacancy (a new
// install, before the wizard's root); then a request naming another root is refused, nothing else is: a second companion
// (tests) needs a database of its own, JOBPANIC_DB. A moved root is set with `npm run root -- <folder>` (scripts/root.ts).
const ROOT = 'root';
// One folder however it was written (a trailing separator; the letters' case on a Windows disk).
export const folderKey = (rootDir: string) => (/^\/mnt\/[a-z](?:\/|$)/i.test(rootDir) ? path.resolve(rootDir).toLowerCase() : path.resolve(rootDir));
export const setRoot = (rootDir: string) => writeDoc(ROOT, path.resolve(rootDir));
export function ownRoot(rootDir: string): string {
  const mine = readDoc<string>(ROOT);
  if (mine && folderKey(mine) === folderKey(rootDir)) return mine; // one spelling: the checks in progress are kept by it
  if (mine && store().prepare('SELECT 1 FROM vacancy LIMIT 1').get())
    throw new Error(tr(
      `База companion относится к папке ${mine}, а запрос — к ${rootDir}. Если вы перенесли папку: cd ~/jobpanic/companion && npm run root -- "${rootDir}"; второму companion нужна своя база (JOBPANIC_DB).`,
      `The companion's database belongs to the folder ${mine}, the request to ${rootDir}. If you moved the folder: cd ~/jobpanic/companion && npm run root -- "${rootDir}"; a second companion needs a database of its own (JOBPANIC_DB).`,
    ));
  setRoot(rootDir);
  return path.resolve(rootDir); // the spelling stored, as later calls return
}
