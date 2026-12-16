import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { type Application, listApplications, readApplication, writeApplication } from './applications.ts';
import { store } from './store.ts';

const root = '/r';
const app = (o: Partial<Application>): Application =>
  ({ createdAt: 'c', company: 'Acme', title: 'PM', position: 'PM', urls: [], sessionIds: [], cvFile: '', status: 'prepared', ...o }) as Application;
const letter = (id: string, date: string) => ({ id, threadId: `t-${id}`, url: '', date, from: 'hr@acme.com', subject: 's', kind: 'received' as const, file: `mail/${id}.md` });

it('reads an application back as it was written, its lists in their order, an empty list kept', () => {
  const a = app({
    sessionIds: ['s2', 's1'], urls: ['https://b.com/2', 'https://a.com/1'], mail: [letter('m2', '2026-12-02'), letter('m1', '2026-12-01')],
    emails: [{ address: 'hr@acme.com', source: 'letter' }], notes: [{ id: 'n', at: 'x', text: 't' }], telegram: { contacts: ['@x'] },
  });
  writeApplication(path.join(root, 'A'), a);
  expect(readApplication(path.join(root, 'A'))).toEqual(a);
  writeApplication(path.join(root, 'B'), app({ mail: [] }));
  expect(readApplication(path.join(root, 'B'))!.mail).toEqual([]);
  expect(readApplication(path.join(root, 'C'))).toBeNull();
});

it('refuses an analysis or a letter that is another vacancy\'s, and changes nothing then', () => {
  writeApplication(path.join(root, 'A'), app({ sessionIds: ['s1'], mail: [letter('m1', '2026-12-01')] }));
  expect(() => writeApplication(path.join(root, 'B'), app({ sessionIds: ['s1'] }))).toThrow(/другой вакансии/);
  expect(() => writeApplication(path.join(root, 'B'), app({ mail: [letter('m1', '2026-12-01')] }))).toThrow(/другой вакансии/);
  expect(listApplications(root).map((r) => r.folder)).toEqual([path.join(root, 'A')]);
});

it('keeps the audit journal only added to', () => {
  const d = store();
  d.prepare("INSERT INTO audit (at, channel, body) VALUES ('t', 'gmail', '{}')").run();
  expect(() => d.exec('DELETE FROM audit')).toThrow(/only added to/);
  expect(() => d.exec("UPDATE audit SET body = 'x'")).toThrow(/only added to/);
});

it('reads a file of before in once, leaves one it cannot read, and takes back one cut off before it was read in', async () => {
  const { readIn } = await import('./store.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aa-readin-'));
  const file = path.join(dir, 'x.json');
  const got: string[] = [];
  fs.writeFileSync(file, '{"a":1}');
  expect(readIn(file, (t) => got.push(JSON.parse(t).a))).toBe(true);
  expect(readIn(file, (t) => got.push(t))).toBe(false);
  expect(got).toEqual([1]);
  expect(fs.readdirSync(dir)).toEqual([]);
  fs.writeFileSync(file, '{"a":');
  expect(readIn(file, (t) => JSON.parse(t))).toBe(false);
  expect(fs.readdirSync(dir)).toEqual(['x.json']);
  fs.renameSync(file, `${file}.importing`);
  fs.writeFileSync(`${file}.importing`, '{"a":2}');
  expect(readIn(file, (t) => got.push(JSON.parse(t).a))).toBe(true);
  expect(got).toEqual([1, 2]);
});

it('belongs to one root: a request naming another is refused', async () => {
  const { ownRoot, setRoot } = await import('./store.ts');
  expect(ownRoot('/any')).toBe('/any');
  expect(ownRoot('/real')).toBe('/real'); // no vacancy yet: followed
  writeApplication('/real/A', app({}));
  expect(() => ownRoot('/test')).toThrow(/JOBPANIC_DB/);
  setRoot('/moved'); // npm run root
  expect(ownRoot('/moved')).toBe('/moved');
});

it('moves the addresses of before into the vacancy\'s body, and reads in the texts of the vacancies and analyses once', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { MIGRATIONS } = await import('./store.ts');
  const d = new DatabaseSync(':memory:');
  d.exec(MIGRATIONS[0]! + MIGRATIONS[1]!);
  d.exec(`INSERT INTO vacancy (id, folder, body) VALUES (1, 'A', '{"title":"PM","emails":[]}'), (2, 'B', '{"title":"Dir"}');
    INSERT INTO vacancy_url (vacancy_id, n, url, canonical) VALUES (1, 1, 'https://b.com/2', 'b'), (1, 0, 'https://a.com/1', 'a');
    INSERT INTO vacancy_email (vacancy_id, n, address, source) VALUES (1, 0, 'hr@a.com', 'letter');`);
  d.exec(MIGRATIONS[2]!);
  expect((d.prepare('SELECT body FROM vacancy ORDER BY id').all() as { body: string }[]).map((r) => JSON.parse(r.body))).toEqual([
    { title: 'PM', urls: ['https://a.com/1', 'https://b.com/2'], emails: [{ address: 'hr@a.com', source: 'letter' }] },
    { title: 'Dir', urls: [] },
  ]);
  expect(d.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name IN ('vacancy_url', 'vacancy_email')").get()).toEqual({ n: 0 });

  const { importVacancyTexts, vacancyText } = await import('./applications.ts');
  const { savedSessions } = await import('./vacancy-match.ts');
  const { sessionText } = await import('./session-docs.ts');
  const { syncSessions, sessionDoc } = await import('./session-docs.ts');
  const { masterLines } = await import('./applications.ts');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'texts-'));
  const folder = path.join(root, 'Acme (PM)');
  const session = path.join(root, 'sessions', 's1');
  fs.mkdirSync(folder);
  fs.mkdirSync(session, { recursive: true });
  writeApplication(folder, app({}));
  fs.writeFileSync(path.join(folder, 'vacancy.md'), '## Описание\n\nfolder');
  fs.writeFileSync(path.join(folder, 'master.json'), '[{"text":"PM"}]');
  fs.writeFileSync(path.join(folder, 'analysis-session.txt'), 'Анализ вакансии: C:\\…');
  fs.writeFileSync(path.join(session, 'vacancy.md'), '## Описание\n\nsession');
  fs.writeFileSync(path.join(session, 'meta.json'), '{"status":"ok","url":"https://a.com/1","createdAt":"2026-12-01"}');
  fs.writeFileSync(path.join(session, 'shown.json'), '{"at":"2026-12-02"}');
  fs.writeFileSync(path.join(session, 'report.md'), 'stays'); // what the model gave stays a file
  const half = path.join(root, 'sessions', 's2'); // written up to its meta: not a saved analysis
  fs.mkdirSync(half);
  fs.writeFileSync(path.join(half, 'vacancy.md'), 'half');
  fs.writeFileSync(path.join(root, 'sessions', 'desktop.ini'), '');
  importVacancyTexts([folder]);
  syncSessions(path.join(root, 'sessions'));
  expect(fs.readdirSync(folder)).toEqual([]);
  expect(fs.readdirSync(session)).toEqual(['report.md']);
  expect([vacancyText(folder), sessionText(session)]).toEqual(['## Описание\n\nfolder', '## Описание\n\nsession']);
  expect(masterLines(folder)).toEqual([{ text: 'PM' }]);
  expect(sessionDoc(session, 'shown.json')).toEqual({ at: '2026-12-02' });
  expect(savedSessions(path.join(root, 'sessions')).map((s) => s.id)).toEqual(['s1']); // the meta's row is the marker
  expect(() => sessionText(path.join(root, 'sessions', 'none'))).toThrow();
});

it('syncs the analyses at each start: a folder deleted by hand is forgotten, one whose meta.json cannot be read waits', async () => {
  const { syncSessions, sessionDoc } = await import('./session-docs.ts');
  const { sessionText } = await import('./session-docs.ts');
  const sessions = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sync-')), 'sessions');
  const make = (id: string, meta: string) => {
    fs.mkdirSync(path.join(sessions, id), { recursive: true });
    fs.writeFileSync(path.join(sessions, id, 'vacancy.md'), id);
    fs.writeFileSync(path.join(sessions, id, 'meta.json'), meta);
  };
  syncSessions(sessions); // no folder (the disk not ready): nothing happens
  make('a', '{"url":"https://a.com/1"}');
  make('b', '{"url": broken');
  syncSessions(sessions);
  expect(sessionDoc(path.join(sessions, 'a'), 'meta.json')).toEqual({ url: 'https://a.com/1' });
  expect(sessionDoc(path.join(sessions, 'b'), 'meta.json')).toBeUndefined();
  expect(fs.readdirSync(path.join(sessions, 'b')).sort()).toEqual(['meta.json', 'vacancy.md']); // nothing stored, nothing removed
  // A second start reads nothing of a saved one: a file put there is left alone.
  fs.writeFileSync(path.join(sessions, 'a', 'shown.json'), '{"at":"x"}');
  fs.writeFileSync(path.join(sessions, 'b', 'meta.json'), '{"url":"https://b.com/1"}'); // fixed: read in now
  syncSessions(sessions);
  expect(sessionDoc(path.join(sessions, 'a'), 'shown.json')).toBeUndefined();
  expect(sessionText(path.join(sessions, 'b'))).toBe('b');
  // Deleted by hand: forgotten; a listing that fails forgets nothing.
  fs.rmSync(path.join(sessions, 'a'), { recursive: true });
  syncSessions(path.join(sessions, 'missing'));
  expect(sessionText(path.join(sessions, 'a'))).toBe('a');
  syncSessions(sessions);
  expect(sessionDoc(path.join(sessions, 'a'), 'meta.json')).toBeUndefined();
  expect(() => sessionText(path.join(sessions, 'a'))).toThrow();
});

it('forgets no analysis when many are missing at once (another sessions folder)', async () => {
  const { syncSessions, setSessionDoc, sessionDoc } = await import('./session-docs.ts');
  const sessions = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sync-')), 'sessions');
  for (let n = 0; n < 12; n++) setSessionDoc(path.join(sessions, `s${n}`), 'meta.json', { url: `https://a.com/${n}` });
  fs.mkdirSync(path.join(sessions, 's0'), { recursive: true });
  expect(syncSessions(sessions)).toEqual({ refused: 11 });
  expect(sessionDoc(path.join(sessions, 's5'), 'meta.json')).toEqual({ url: 'https://a.com/5' });
});
