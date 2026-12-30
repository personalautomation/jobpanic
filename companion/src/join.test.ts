import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { type Application, listApplications, readApplication, writeApplication } from './applications.ts';
import { addAddress, joinFolders } from './join.ts';
import { readLetter } from './mail-save.ts';
import { store } from './store.ts';

let root: string;
beforeEach(() => (root = fs.mkdtempSync(path.join(os.tmpdir(), 'aa-join-'))));
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it('"Дубль" of a repeat adds the page to the vacancy\'s addresses once, the main link made again', () => {
  const folder = path.join(root, 'Acme (PM)');
  fs.mkdirSync(folder);
  const LI = 'https://www.linkedin.com/jobs/view/4111111111';
  writeApplication(folder, { company: 'Acme', title: 'PM', status: 'prepared', urls: [LI], sessionIds: [] } as unknown as Application);
  const ref = { folder, app: readApplication(folder)! };
  const HIRIFY = 'https://hirify.me/jobs/1360808-senior-engineering-manager';
  expect(addAddress(ref, `${HIRIFY}?utm_source=telegram`, path.join(root, 'sessions')).urls).toEqual([LI, `${HIRIFY}?utm_source=telegram`]);
  expect(addAddress(ref, HIRIFY, path.join(root, 'sessions')).urls).toEqual([LI, `${HIRIFY}?utm_source=telegram`]);
  expect(readApplication(folder)!.mainUrl).toEqual({ url: LI, why: 'first' });
});

it('of two folders of one vacancy, the page\'s becomes a duplicate: what is tracked goes to the other, the letters with their texts', () => {
  const [main, dup] = ['Acme (PM) 2026-12-01 1000', 'Acme (PM) 2026-12-05 1000'].map((n) => path.join(root, n));
  const letter = { id: 'm1', threadId: 't1', url: '', date: '2026-12-06T10:00:00Z', from: 'hr@acme.com', subject: 'Hi', kind: 'received', file: 'mail/m1.md' };
  writeApplication(main, { company: 'Acme', title: 'PM', status: 'prepared', urls: ['https://acme.com/1'], sessionIds: ['s1'], mail: [] } as unknown as Application);
  writeApplication(dup, {
    company: 'Globex', companies: ['globex.com', 'ACME'], location: 'Berlin', mainUrl: { url: 'https://www.linkedin.com/jobs/view/2', why: 'user' }, title: 'PM', status: 'applied', appliedAt: '2026-12-05', appliedChangedAt: '2026-12-05', urls: ['https://www.linkedin.com/jobs/view/2'],
    sessionIds: ['s2'], mail: [letter], emails: [{ address: 'hr@acme.com', source: 'letter' }], notes: [{ id: 'n1', at: 'x', text: 'call' }],
  } as unknown as Application);
  fs.mkdirSync(main);
  store().prepare('INSERT INTO letter_text (message_id, text) VALUES (?, ?)').run('m1', '# Hi\n\nFrom: hr@acme.com\nTo: me\n\nHello');
  const app = joinFolders({ folder: main, app: readApplication(main)! }, { folder: dup, app: readApplication(dup)! }, path.join(root, 'sessions'));
  expect(app).toMatchObject({ sessionIds: ['s1', 's2'], status: 'applied', appliedAt: '2026-12-05', mail: [{ id: 'm1' }], notes: [{ id: 'n1' }], emails: [{ address: 'hr@acme.com' }] });
  // What was set by hand comes along, and its company as another name.
  expect(app).toMatchObject({ company: 'Acme', companies: ['Globex', 'globex.com'], location: 'Berlin', mainUrl: { url: 'https://www.linkedin.com/jobs/view/2', why: 'user' } });
  expect(app.urls).toHaveLength(2);
  expect(readLetter(app.mail![0]!)!.text).toBe('Hello'); // kept by its id: nothing copied
  expect(readApplication(dup)!.duplicateOf).toBe(path.basename(main));
  expect(listApplications(root).map((a) => a.folder)).toEqual([main]);
});

it('a chain of duplicates points at the last one, and removing it moves them all', async () => {
  const { removeVacancy } = await import('./remove.ts');
  const [a, b, c] = ['A (PM) 2026-12-01 1000', 'B (PM) 2026-12-02 1000', 'C (PM) 2026-12-03 1000'].map((n) => path.join(root, n));
  ['sa', 'sb', 'sc'].forEach((id, i) => {
    fs.mkdirSync([a, b, c][i]!);
    writeApplication([a, b, c][i]!, { company: 'Acme', title: 'PM', status: 'prepared', urls: [], sessionIds: [id] } as unknown as Application);
  });
  const ref = (f: string) => ({ folder: f, app: readApplication(f)! });
  joinFolders(ref(b), ref(a), path.join(root, 'sessions'));
  joinFolders(ref(c), ref(b), path.join(root, 'sessions'));
  expect(readApplication(a)!.duplicateOf).toBe(path.basename(c));
  expect(readApplication(c)!.sessionIds).toEqual(['sc', 'sb', 'sa']);
  const r = removeVacancy(root, path.join(root, 'sessions'), ['sc']);
  expect(fs.readdirSync(r.to).sort()).toEqual([a, b, c].map((f) => path.basename(f)));
  expect(listApplications(root)).toEqual([]);
  expect(readApplication(a)).toMatchObject({ duplicateOf: path.basename(c) }); // kept, marked removed
});
