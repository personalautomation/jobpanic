import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { applicationOf, ensureApplication } from './cv.ts';
import { joinVacancy } from './join.ts';
import { allFolders, listApplications, makeDisk, onDisk, updateApplication } from './applications.ts';
import { keptApart } from './routes/analysis.ts';
import { pageVacancy, savedAnswer } from './routes/common.ts';
import { setSessionDoc } from './session-docs.ts';
import { putText } from './test-texts.ts';
import { findMatches, savedSessions, vacancyGroup } from './vacancy-match.ts';

// Another role on an older analysis's address (a collision of ids): it keeps its address, only matching ignores it.
let rootDir: string;
beforeEach(() => void (rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apart-'))));
afterEach(() => fs.rmSync(rootDir, { recursive: true }));

const URL_ = 'https://acme.com/jobs/pm';
const textOf = (word: string) => Array.from({ length: 90 }, (_, i) => word + i).join(' ');
const sessions = () => path.join(rootDir, 'sessions');
const save = (id: string, title: string, word: string, apart?: boolean) => {
  const dir = path.join(sessions(), id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ result: { vacancy: { company: 'Acme', title, position: title } } }));
  fs.writeFileSync(path.join(dir, 'report.md'), '');
  putText(dir, `## Описание\n\n${textOf(word)}`);
  setSessionDoc(dir, 'meta.json', { status: 'ok', createdAt: id, url: URL_, company: 'Acme', title, ...(apart && { apart: true }) });
  return dir;
};
const page = (word: string) => ({ url: URL_, pageTitle: '', title: '', company: 'Acme', header: '', description: textOf(word), source: 'page' as const });

it('/handoff keeps another role apart by its own finding, without the browser saying so', () => {
  save('A', 'Senior Project Manager', 'old');
  expect(keptApart(sessions(), { page: page('new') }, 'Data Engineer')).toBe(true);
  expect(keptApart(sessions(), { page: page('new') }, 'Project Manager')).toBe(false); // the same role joins
  expect(keptApart(sessions(), { page: page('new'), apart: { costUsd: null } }, 'Project Manager')).toBe(true); // the browser's word
});

it('an analysis kept apart keeps its address, finds no old folder, repeat or group by it, and gets its own folder with it', () => {
  const old = save('A', 'Senior Project Manager', 'old');
  const first = ensureApplication({ sessionDir: old, rootDir, masterCvDir: path.join(rootDir, 'none') });
  const apart = save('B', 'Data Engineer', 'new', true);
  expect(savedSessions(sessions()).find((s) => s.id === 'B')).toMatchObject({ address: URL_, apart: true });
  expect(applicationOf(apart, rootDir)).toBeNull();
  expect(vacancyGroup(sessions(), ['A']).sessions.map((s) => s.id)).toEqual(['A']);
  expect(findMatches(sessions(), page('old')).map((m) => m.sessionId)).toEqual(['A']);
  expect(findMatches(sessions(), page('new'), 'B').filter((m) => m.sameUrl)).toEqual([]); // its own page matches by text only
  const own = ensureApplication({ sessionDir: apart, rootDir, masterCvDir: path.join(rootDir, 'none') });
  expect(own.folder).not.toBe(first.folder);
  // Not among its addresses, which find folders: only its main link.
  expect(own.app).toMatchObject({ sessionIds: ['B'], urls: [] });
  expect(applicationOf(old, rootDir)?.app.sessionIds).toEqual(['A']);
  // Another analysis on that address finds the old record's folder, never this one's.
  const later = save('C', 'Senior Project Manager', 'later');
  expect(applicationOf(later, rootDir)?.folder).toBe(first.folder);
  expect(savedAnswer(sessions(), 'B').apart).toBe(URL_); // /handoff and a repeat tell the browser its address
  expect(savedAnswer(sessions(), 'A').apart).toBeUndefined();
});

it('an analysis kept apart joined by hand to another folder gives it no address', () => {
  save('A', 'Senior Project Manager', 'old');
  save('B', 'Data Engineer', 'new', true);
  const dir = save('D', 'Data Engineer', 'copy');
  setSessionDoc(dir, 'meta.json', { status: 'ok', createdAt: 'D', url: 'https://linkedin.com/jobs/view/5', company: 'Acme', title: 'Data Engineer' });
  const f = ensureApplication({ sessionDir: dir, rootDir, masterCvDir: path.join(rootDir, 'none') });
  const app = joinVacancy(f, 'B', sessions(), listApplications(rootDir));
  expect(app.sessionIds).toContain('B');
  expect(app.urls).not.toContain(URL_);
});

it("an analysis kept apart that is its own original posting gives its folder no address", () => {
  const old = save('A', 'Senior Project Manager', 'old');
  const apart = save('B', 'Data Engineer', 'new', true);
  setSessionDoc(apart, 'source.json', { status: 'already_source' });
  const own = ensureApplication({ sessionDir: apart, rootDir, masterCvDir: path.join(rootDir, 'none') });
  expect(own.app.urls).toEqual([]);
  expect(applicationOf(old, rootDir)).toBeNull();
});

it('a letter linked to a vacancy only analysed makes its row, not its folder; the folder comes with the first file', () => {
  save('A', 'Senior Project Manager', 'old');
  const settings = { rootDir, sessionsDir: sessions(), masterCvDir: path.join(rootDir, 'none') };
  const { folder, app } = pageVacancy(settings, 'A');
  expect(app).toMatchObject({ noFolder: true, status: 'prepared', sessionIds: ['A'] });
  expect(fs.existsSync(folder)).toBe(false);
  expect(pageVacancy(settings, 'A').folder).toBe(folder); // the same one again
  expect(allFolders()).toEqual([]); // not said to be missing at the start
  expect(() => onDisk(folder)).not.toThrow();
  makeDisk(folder);
  expect(fs.existsSync(folder)).toBe(true);
  updateApplication(folder, (a) => void delete a.noFolder); // as the write that names the file
  // One deleted by hand is still never made again.
  fs.rmdirSync(folder);
  makeDisk(folder);
  expect(fs.existsSync(folder)).toBe(false);
  expect(() => onDisk(folder)).toThrow();
  expect(() => pageVacancy(settings, 'missing')).toThrow();
});
