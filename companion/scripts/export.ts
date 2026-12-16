// The companion's data as JSON, to read it (the database is its master copy: companion/src/store.ts, docs/storage.md):
// `npm run export > data.json`. Read only: a change goes through the extension.
import { listApplications, readApplication } from '../src/applications.ts';
import { readPrepared, readDecisions } from '../src/hirify-prepare.ts';
import { readState } from '../src/mail-state.ts';
import { store } from '../src/store.ts';

const db = store();
const all = <T,>(sql: string) => db.prepare(sql).all() as T[];
const folders = all<{ folder: string }>('SELECT folder FROM vacancy ORDER BY folder').map((r) => r.folder);
console.log(JSON.stringify({
  applications: Object.fromEntries(folders.map((f) => [f, readApplication(f)])),
  listed: listApplications('').length,
  mailState: readState(),
  hirify: { prepared: readPrepared(), decisions: readDecisions() },
  docs: Object.fromEntries(all<{ key: string; body: string }>('SELECT key, body FROM doc ORDER BY key').map((r) => [r.key, JSON.parse(r.body)])),
  audit: all<{ body: string }>('SELECT body FROM audit ORDER BY n').map((r) => JSON.parse(r.body)),
  // Without their pages (`form_page`, the markup gzipped) and the letters' texts (`letter_text`): read them in the database.
  forms: all<{ folder: string | null; body: string }>('SELECT v.folder, f.body FROM form f LEFT JOIN vacancy v ON v.id = f.vacancy_id ORDER BY f.id').map((r) => ({ folder: r.folder, ...JSON.parse(r.body) })),
}, null, 2));
