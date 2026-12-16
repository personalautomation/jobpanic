// The companion's data as JSON, to read it (the database is its master copy: companion/src/store.ts, docs/storage.md):
// `npm run export > data.json`. Read only: a change goes through the extension. `npm run export -- text <session id>` prints
// that analysis's vacancy text (vacancy.md before the database) as it is, to re-run it (CLAUDE.md, "Session logs").
import { listApplications, readApplication } from '../src/applications.ts';
import { readPrepared, readDecisions } from '../src/hirify-prepare.ts';
import { readState } from '../src/mail-state.ts';
import { store } from '../src/store.ts';

const db = store();
if (process.argv[2] === 'text') {
  const row = db.prepare('SELECT text FROM session_text WHERE session_id = ?').get(process.argv[3] ?? '') as { text: string } | undefined;
  if (!row) throw new Error(`no text of the analysis ${process.argv[3]}`);
  process.stdout.write(row.text);
  process.exit(0);
}
const all = <T,>(sql: string) => db.prepare(sql).all() as T[];
const folders = all<{ folder: string }>('SELECT folder FROM vacancy ORDER BY folder').map((r) => r.folder);
console.log(JSON.stringify({
  applications: Object.fromEntries(folders.map((f) => [f, readApplication(f)])),
  listed: listApplications('').length,
  removed: all<{ folder: string; removed_at: string }>('SELECT folder, removed_at FROM vacancy WHERE removed_at IS NOT NULL ORDER BY folder'),
  mailState: readState(),
  hirify: { prepared: readPrepared(), decisions: readDecisions() },
  docs: Object.fromEntries(all<{ key: string; body: string }>('SELECT key, body FROM doc ORDER BY key').map((r) => [r.key, JSON.parse(r.body)])),
  audit: all<{ body: string }>('SELECT body FROM audit ORDER BY n').map((r) => JSON.parse(r.body)),
  // Each analysis's state (meta.json, source.json… then), by its id; its text with `text <id>`.
  sessions: all<{ session_id: string; name: string; body: string }>('SELECT session_id, name, body FROM session_doc ORDER BY session_id, name')
    .reduce<Record<string, Record<string, unknown>>>((o, r) => (((o[r.session_id] ??= {})[r.name] = JSON.parse(r.body)), o), {}),
  // Without their pages (`form_page`, the markup gzipped) and the letters' texts (`letter_text`): read them in the database.
  forms: all<{ folder: string | null; body: string }>('SELECT v.folder, f.body FROM form f LEFT JOIN vacancy v ON v.id = f.vacancy_id ORDER BY f.id').map((r) => ({ folder: r.folder, ...JSON.parse(r.body) })),
}, null, 2));
