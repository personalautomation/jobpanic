import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { type ManualApplication, isManual } from '../../shared/manual.ts';
import { findApplication, listApplications, readApplication, updateApplication } from './applications.ts';
import { applicationOf, ensureApplication } from './cv.ts';
import { addManual } from './manual.ts';
import { putText } from './test-texts.ts';

let o: { rootDir: string; sessionsDir: string; masterCvDir: string };
const words = (p: string) => Array.from({ length: 80 }, (_, i) => `${p}${i}`).join(' ');
const sentAt = '2026-11-20T09:00:00.000Z';
const manual = (more: Partial<ManualApplication> = {}): ManualApplication => ({ id: 'manual-1', company: 'Acme', title: 'Project Manager', url: '', appliedAt: sentAt, text: '', emails: '', note: '', ...more });

function session(id: string, url: string, text = words(id)): string {
  const dir = path.join(o.sessionsDir, id);
  fs.mkdirSync(dir, { recursive: true });
  const answer = { answer: 'yes', confidence: 90, justification: '', quotes: [] };
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ result: { vacancy: { title: 'PM', company: 'Analysed', location: '' }, answers: { q8: answer } } }));
  putText(dir, `# PM\n\n## Описание\n\n${text}\n`);
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ id, url, status: 'ok', createdAt: '2026-11-19T09:00:00.000Z', company: 'Analysed', title: 'PM' }));
  return dir;
}

beforeEach(() => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aa-hand-'));
  o = { rootDir, sessionsDir: path.join(rootDir, 'sessions'), masterCvDir: path.join(rootDir, 'none') };
  fs.mkdirSync(o.sessionsDir);
});

it('makes a vacancy folder found by its id, address and text, once', () => {
  const m = manual({ company: ' Acme:\nGroup ', url: 'https://acme.com/jobs/1', text: words('text'), emails: 'Anna <Anna@acme.com>, no-reply@acme.com', note: ' By a friend ' });
  const r = addManual(o, m);
  if (!('application' in r)) throw new Error();
  const { folder, app } = r.application;
  expect(path.basename(folder)).toMatch(/^Acme Group \(Project Manager\) 2026-11-20 /);
  expect(readApplication(folder)).toEqual(app);
  expect(app).toMatchObject({
    company: 'Acme: Group', status: 'applied', appliedAt: sentAt, sessionIds: ['manual-1'], manual: 'manual-1', urls: [m.url], cvFile: '',
    emails: [{ address: 'anna@acme.com', source: 'vacancy' }], notes: [{ id: 'manual-1', text: 'By a friend' }],
  });
  expect(addManual(o, m)).toMatchObject({ application: { folder } });
  expect(listApplications(o.rootDir)).toHaveLength(1);
  for (const q of [{ url: m.url, description: '' }, { url: '', description: m.text }]) expect(findApplication(o.rootDir, { sessionIds: [], ...q })?.folder).toBe(folder);
});

it('is joined by a later analysis, and its own id is never listed as one', () => {
  const r = addManual(o, manual({ url: 'https://acme.com/jobs/1' }));
  if (!('application' in r)) throw new Error();
  const { folder } = r.application;
  const dir = session('s1', 'https://acme.com/jobs/1');
  ensureApplication({ sessionDir: dir, ...o });
  expect(readApplication(folder)!.sessionIds).toEqual(['manual-1', 's1']);
  const listed = fs.readFileSync(path.join(folder, 'analysis-session.txt'), 'utf8');
  expect(listed).toContain('s1');
  expect(listed).not.toContain('manual-1');
});

it('takes the analysis of the vacancy when there is one', () => {
  const dir = session('s1', 'https://acme.com/jobs/1');
  const r = addManual(o, manual({ url: 'https://acme.com/jobs/1?utm_source=x' }));
  expect(r).toMatchObject({ application: { app: { company: 'Analysed', sessionIds: ['s1'], manual: 'manual-1', status: 'applied', appliedAt: sentAt } } });
  expect(applicationOf(dir, o.rootDir)?.app.manual).toBe('manual-1');
});

it('asks when there is such an application, and does what the user says', () => {
  const dir = session('s1', 'https://acme.com/jobs/1');
  const { folder } = ensureApplication({ sessionDir: dir, ...o });
  const m = manual({ url: 'https://acme.com/jobs/1' });
  expect(addManual(o, m)).toMatchObject({ exists: { folder } });
  expect(readApplication(folder)!.status).toBe('prepared');
  expect(addManual(o, m, 'existing')).toMatchObject({ application: { folder, app: { status: 'applied', appliedAt: sentAt } } });
  // The same company and title without an address; the time it was sent is known already.
  const again = manual({ id: 'manual-2', company: 'Analysed GmbH', title: 'pm', appliedAt: '2026-11-25T09:00:00.000Z', note: 'n' });
  expect(addManual(o, again)).toMatchObject({ exists: { folder } });
  expect(addManual(o, again, 'existing')).toMatchObject({ application: { folder, app: { appliedAt: sentAt, notes: [{ text: 'n' }] } } });
  expect(addManual(o, { ...again, id: 'manual-3' }, 'new')).toMatchObject({ application: { app: { sessionIds: ['manual-3'] } } });
  expect(listApplications(o.rootDir)).toHaveLength(2);
  // A name that may be no name: only when it is the same.
  expect(addManual(o, manual({ id: 'manual-4', company: 'Our Client' }))).toHaveProperty('application');
  expect(addManual(o, manual({ id: 'manual-5', company: 'our client' }))).toHaveProperty('exists');
});

it('never sets a time in the future, and checks what it is given', () => {
  const r = addManual(o, manual({ appliedAt: '2999-01-01T00:00:00.000Z' }));
  if (!('application' in r)) throw new Error();
  expect(Date.parse(r.application.app.appliedAt!)).toBeLessThanOrEqual(Date.now());
  expect(isManual(manual())).toBe(true);
  for (const bad of [{ id: '../x' }, { id: 's1' }, { company: ' ' }, { title: '' }, { url: 'javascript:alert(1)' }, { appliedAt: '' }, { note: 5 as any }]) expect(isManual(manual(bad))).toBe(false);
});

it('"it is this one" confirms a "sent" only the letters set, with the date the user gives', () => {
  const dir = session('s1', 'https://acme.com/jobs/1');
  const { folder } = ensureApplication({ sessionDir: dir, ...o });
  updateApplication(folder, (a) => Object.assign(a, { status: 'applied', appliedAt: '2026-11-20T08:00:00.000Z', appliedBy: 'letter' }));
  const r = addManual(o, manual({ url: 'https://acme.com/jobs/1' }), 'existing');
  expect(r).toMatchObject({ application: { app: { status: 'applied', appliedAt: sentAt } } });
  expect(readApplication(folder)).not.toHaveProperty('appliedBy');
});
