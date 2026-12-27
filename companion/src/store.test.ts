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

it('belongs to one root: a request naming another is refused', async () => {
  const { ownRoot, setRoot } = await import('./store.ts');
  expect(ownRoot('/any')).toBe('/any');
  expect(ownRoot('/real')).toBe('/real'); // no vacancy yet: followed
  writeApplication('/real/A', app({}));
  expect(() => ownRoot('/test')).toThrow(/JOBPANIC_DB/);
  setRoot('/moved'); // npm run root
  expect(ownRoot('/moved')).toBe('/moved');
});

it('moves the addresses of before into the vacancy\'s body', async () => {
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
});

it('makes a row of each of the user\'s marks kept whole before', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { MIGRATIONS } = await import('./store.ts');
  const d = new DatabaseSync(':memory:');
  d.exec(MIGRATIONS.slice(0, 5).join(''));
  const outcome = { kind: 'gone', at: '2026-12-05T10:00:00.000Z' };
  d.prepare('INSERT INTO doc VALUES (?, ?)').run('user-marks', JSON.stringify({ changedAt: '2026-12-27T10:00:00.000Z', outcomes: { 'https://a.com/1': outcome, s1: { kind: 'notMine', at: '' } }, rounds: { s2: 3 }, later: { s3: { at: 'x', title: 'Ж', url: 'u' } } }));
  d.exec(MIGRATIONS[5]!);
  expect((d.prepare('SELECT key, what, at, value FROM user_mark ORDER BY key').all() as { value: string }[]).map((r) => ({ ...r, value: JSON.parse(r.value) }))).toEqual([
    { key: 'https://a.com/1', what: 'outcomes', at: outcome.at, value: outcome },
    { key: 's1', what: 'outcomes', at: '', value: { kind: 'notMine', at: '' } },
    { key: 's2', what: 'rounds', at: '2026-12-27T10:00:00.000Z', value: 3 },
    { key: 's3', what: 'later', at: 'x', value: { at: 'x', title: 'Ж', url: 'u' } },
  ]);
  expect(d.prepare('SELECT * FROM doc').all()).toEqual([{ key: 'user-marks-from', body: '"2026-12-27T10:00:00.000Z"' }]);
});

it('syncs the analyses at each start: a folder deleted by hand is forgotten, a listing that fails forgets nothing', async () => {
  const { syncSessions, setSessionDoc, setSessionText, sessionText } = await import('./session-docs.ts');
  const sessions = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sync-')), 'sessions');
  // No analysis saved yet: the database's folder follows the settings (a root chosen after the first start).
  expect(syncSessions(path.join(path.dirname(sessions), 'first'))).toEqual({ other: false });
  // The first analysis saved names it, whatever the start saw (the wizard's root, chosen after it).
  for (const id of ['a', 'b']) {
    fs.mkdirSync(path.join(sessions, id), { recursive: true });
    setSessionText(path.join(sessions, id), id);
    setSessionDoc(path.join(sessions, id), 'meta.json', { url: `https://${id}.com/1` });
  }
  fs.rmSync(path.join(sessions, 'a'), { recursive: true });
  fs.renameSync(sessions, `${sessions}.away`); // the database's own folder cannot be listed
  expect(syncSessions(sessions)).toEqual({ other: false });
  fs.renameSync(`${sessions}.away`, sessions);
  expect(sessionText(path.join(sessions, 'a'))).toBe('a');
  expect(syncSessions(path.join(path.dirname(sessions), 'first'))).toEqual({ other: true }); // analyses saved: it stays
  syncSessions(sessions);
  expect(() => sessionText(path.join(sessions, 'a'))).toThrow();
  expect(sessionText(path.join(sessions, 'b'))).toBe('b');
});

it('forgets every analysis missing from the database\'s sessions folder, none from another folder', async () => {
  const { syncSessions, setSessionDoc, sessionDoc, setSessionsDir } = await import('./session-docs.ts');
  const sessions = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sync-')), 'sessions');
  setSessionsDir(sessions);
  for (let n = 0; n < 12; n++) setSessionDoc(path.join(sessions, `s${n}`), 'meta.json', { url: `https://a.com/${n}` });
  fs.mkdirSync(path.join(sessions, 'other'), { recursive: true });
  expect(syncSessions(path.join(path.dirname(sessions), 'elsewhere'))).toEqual({ other: true });
  expect(sessionDoc(path.join(sessions, 's5'), 'meta.json')).toEqual({ url: 'https://a.com/5' });
  for (let n = 0; n < 7; n++) fs.mkdirSync(path.join(sessions, `s${n}`), { recursive: true }); // 5 of 12 deleted by hand
  expect(syncSessions(sessions)).toEqual({ other: false });
  expect(sessionDoc(path.join(sessions, 's9'), 'meta.json')).toBeUndefined();
  expect(sessionDoc(path.join(sessions, 's5'), 'meta.json')).toEqual({ url: 'https://a.com/5' });
  for (let n = 0; n < 7; n++) fs.rmSync(path.join(sessions, `s${n}`), { recursive: true }); // all of them, 'other' left
  syncSessions(sessions);
  expect(sessionDoc(path.join(sessions, 's0'), 'meta.json')).toBeUndefined();
});
