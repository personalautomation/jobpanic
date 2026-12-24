import fs from 'node:fs';
import { setSessionDoc, setSessionText } from './session-docs.ts';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { type Application, allFolders, listApplications, readApplication, setVacancyText, vacancyText, writeApplication } from './applications.ts';
import { readLetter } from './mail-save.ts';
import { readDoc, store, writeDoc } from './store.ts';
import { PREPS, removeVacancy } from './remove.ts';
import { savedSessions } from './vacancy-match.ts';

let root: string;
let sessions: string;
const session = (id: string) => {
  fs.mkdirSync(path.join(sessions, id));
  setSessionDoc(path.join(sessions, id), 'meta.json', { status: 'ok', url: `https://acme.com/${id}`, createdAt: '2026-12-01T10:00:00Z' });
  setSessionText(path.join(sessions, id), '# PM\n\n## Описание\n\ntext\n');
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
  setVacancyText(folder, '# PM\n\n## Описание\n\ntext\n');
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
  expect(savedSessions(sessions).map((s) => s.id)).toEqual(['other']); // forgotten in the database
  // Its row stays, marked, out of every list, with its text, letters and forms; nothing is written into deleted\.
  const folder = path.join(root, 'Acme (PM) 2026-12-02 1000');
  expect(allFolders()).toEqual([]);
  expect(readApplication(folder)).toMatchObject({ sessionIds: ['s1', 's2'], mail: [{ id: 'm1' }] });
  expect(store().prepare('SELECT removed_at FROM vacancy').get()).toEqual({ removed_at: '2026-12-02T12:34:00.000Z' });
  expect(vacancyText(folder)).toContain('text');
  expect(readLetter({ id: 'm1' })!.text).toBe('Hello');
  expect(store().prepare('SELECT count(*) AS n FROM form').get()).toEqual({ n: 1 });
  expect(fs.readdirSync(path.join(r.to, 'Acme (PM) 2026-12-02 1000'))).toEqual(['CV.docx']);
  // Its analyses and letters are free: another vacancy may take them.
  writeApplication(path.join(root, 'Other'), { company: 'B', title: 'PM', status: 'prepared', urls: [], sessionIds: ['s1'], mail: [{ id: 'm1', threadId: 't1', date: '2026-12-02' }] } as unknown as Application);
});

it('drops the answers prepared for its forms, by any of its ids', () => {
  setSessionDoc(path.join(sessions, 's1'), 'meta.json', { status: 'ok', url: 'https://acme.com/s1', clientId: 'c1', createdAt: '2026-12-01T10:00:00Z' });
  writeDoc(PREPS, { c1: { id: 'c1' }, s1: { id: 's1' }, c2: { id: 'c2', sessionId: 's2' }, other: { id: 'other' } });
  removeVacancy(root, sessions, ['s1']);
  expect(Object.keys(readDoc(PREPS)!)).toEqual(['other']);
});

it('removes an analysis without a folder, and refuses what is not there', () => {
  const r = removeVacancy(root, sessions, ['other']);
  expect(r).toMatchObject({ folder: false, sessions: ['other'] });
  expect(listApplications(root)).toHaveLength(1);
  expect(() => removeVacancy(root, sessions, ['nope'])).toThrow(/Нечего удалять/);
});
