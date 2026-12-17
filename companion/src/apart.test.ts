import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { applicationOf, ensureApplication } from './cv.ts';
import { keptApart } from './routes/analysis.ts';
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
  expect(own.app).toMatchObject({ sessionIds: ['B'], urls: [URL_] });
  expect(applicationOf(old, rootDir)?.app.sessionIds).toEqual(['A']);
});
