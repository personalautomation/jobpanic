import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { type Application, importApplications, listApplications, writeApplication } from './applications.ts';
import { formsOf, importForms } from './forms.ts';
import { importLetters, readLetter } from './mail-save.ts';
import { store } from './store.ts';
import { removeVacancy } from './remove.ts';
import { scanSessions } from './vacancy-match.ts';

let root: string;
let sessions: string;
const session = (id: string) => {
  fs.mkdirSync(path.join(sessions, id));
  fs.writeFileSync(path.join(sessions, id, 'meta.json'), JSON.stringify({ status: 'ok', url: `https://acme.com/${id}`, createdAt: '2026-12-01T10:00:00Z' }));
  fs.writeFileSync(path.join(sessions, id, 'vacancy.md'), '# PM\n\n## Описание\n\ntext\n');
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-'));
  sessions = path.join(root, 'sessions');
  fs.mkdirSync(sessions);
  ['s1', 's2', 's3', 'other'].forEach(session);
  const folder = path.join(root, 'Acme (PM) 2026-12-02 1000');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'CV.docx'), 'cv');
  writeApplication(folder, {
    createdAt: '', company: 'Acme', title: 'PM', position: 'PM', urls: [], sessionIds: ['s1', 's2'], cvFile: 'CV.docx', status: 'ready',
    mail: [{ id: 'm1', threadId: 't1', url: '', date: '2026-12-02', from: 'hr@acme.com', subject: 'Hi', kind: 'received', file: 'mail/2026-12-02_100000_acme.com_m1.md' }],
  } as unknown as Application);
  store().prepare('INSERT INTO letter_text (message_id, text) VALUES (?, ?)').run('m1', '# Hi\n\nFrom: hr@acme.com\nTo: me\n\nHello\n');
  store().prepare("INSERT INTO form (id, vacancy_id, body) VALUES ('12345678-f', (SELECT id FROM vacancy), ?)").run(JSON.stringify({ id: '12345678-f', url: 'https://acme.com/apply', startedAt: '2026-12-02T10:00:00Z' }));
});

it('moves the folder and every analysis of the vacancy to deleted, and nothing else', () => {
  const r = removeVacancy(root, sessions, ['s1', 's3'], new Date('2026-12-02T12:34:00Z'));
  expect(path.basename(r.to)).toMatch(/^2026-12-02 \d{4} Acme \(PM\) 2026-12-02 1000$/);
  expect(r.sessions.sort()).toEqual(['s1', 's2', 's3']);
  expect(fs.existsSync(path.join(r.to, 'Acme (PM) 2026-12-02 1000', 'CV.docx'))).toBe(true);
  expect(fs.readdirSync(path.join(r.to, 'sessions')).sort()).toEqual(['s1', 's2', 's3']);
  expect(listApplications(root)).toEqual([]);
  expect(scanSessions(sessions).saved.map((s) => s.id)).toEqual(['other']);
  // Its row went along as files, with its letters' texts and forms: moved back, it is read in whole at the next start.
  expect(store().prepare('SELECT count(*) AS n FROM form').get()).toEqual({ n: 0 });
  const back = path.join(root, 'Acme (PM) 2026-12-02 1000');
  fs.renameSync(path.join(r.to, 'Acme (PM) 2026-12-02 1000'), back);
  store().exec('DELETE FROM letter_text');
  importApplications(root);
  importLetters(root, [back]);
  importForms(root, [back]);
  expect(listApplications(root).map((a) => a.app.sessionIds)).toEqual([['s1', 's2']]);
  expect(readLetter({ id: 'm1' })!.text).toBe('Hello');
  expect(formsOf(back)).toEqual([{ url: 'https://acme.com/apply', startedAt: '2026-12-02T10:00:00Z' }]);
  expect(fs.readdirSync(back).sort()).toEqual(['CV.docx']);
});

it('removes an analysis without a folder, and refuses what is not there', () => {
  const r = removeVacancy(root, sessions, ['other']);
  expect(r).toMatchObject({ folder: false, sessions: ['other'] });
  expect(listApplications(root)).toHaveLength(1);
  expect(() => removeVacancy(root, sessions, ['nope'])).toThrow(/Нечего удалять/);
});
