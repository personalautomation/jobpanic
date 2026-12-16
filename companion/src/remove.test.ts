import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { type Application, importApplications, listApplications, writeApplication } from './applications.ts';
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
  writeApplication(folder, { createdAt: '', company: 'Acme', title: 'PM', position: 'PM', urls: [], sessionIds: ['s1', 's2'], cvFile: 'CV.docx', status: 'ready' } as unknown as Application);
});

it('moves the folder and every analysis of the vacancy to deleted, and nothing else', () => {
  const r = removeVacancy(root, sessions, ['s1', 's3'], new Date('2026-12-02T12:34:00Z'));
  expect(path.basename(r.to)).toMatch(/^2026-12-02 \d{4} Acme \(PM\) 2026-12-02 1000$/);
  expect(r.sessions.sort()).toEqual(['s1', 's2', 's3']);
  expect(fs.existsSync(path.join(r.to, 'Acme (PM) 2026-12-02 1000', 'CV.docx'))).toBe(true);
  expect(fs.readdirSync(path.join(r.to, 'sessions')).sort()).toEqual(['s1', 's2', 's3']);
  expect(listApplications(root)).toEqual([]);
  expect(scanSessions(sessions).saved.map((s) => s.id)).toEqual(['other']);
  // Its row went along as a file: moved back, it is read in at the next start.
  fs.renameSync(path.join(r.to, 'Acme (PM) 2026-12-02 1000'), path.join(root, 'Acme (PM) 2026-12-02 1000'));
  importApplications(root);
  expect(listApplications(root).map((a) => a.app.sessionIds)).toEqual([['s1', 's2']]);
});

it('removes an analysis without a folder, and refuses what is not there', () => {
  const r = removeVacancy(root, sessions, ['other']);
  expect(r).toMatchObject({ folder: false, sessions: ['other'] });
  expect(listApplications(root)).toHaveLength(1);
  expect(() => removeVacancy(root, sessions, ['nope'])).toThrow(/Нечего удалять/);
});
