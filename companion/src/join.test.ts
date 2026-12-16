import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { type Application, listApplications, readApplication, writeApplication } from './applications.ts';
import { addAddress, joinFolders } from './join.ts';

let root: string;
beforeEach(() => (root = fs.mkdtempSync(path.join(os.tmpdir(), 'aa-join-'))));
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it('"Дубль" of a repeat adds the page to the vacancy\'s addresses once, the main link made again', () => {
  const folder = path.join(root, 'Acme (PM)');
  fs.mkdirSync(folder);
  const LI = 'https://www.linkedin.com/jobs/view/111';
  writeApplication(folder, { company: 'Acme', title: 'PM', status: 'prepared', urls: [LI], sessionIds: [] } as unknown as Application);
  const ref = { folder, app: readApplication(folder)! };
  const HIRIFY = 'https://hirify.me/jobs/1360808-senior-engineering-manager';
  expect(addAddress(ref, `${HIRIFY}?utm_source=telegram`, path.join(root, 'sessions')).urls).toEqual([LI, HIRIFY]);
  expect(addAddress(ref, HIRIFY, path.join(root, 'sessions')).urls).toEqual([LI, HIRIFY]);
  expect(readApplication(folder)!.mainUrl).toEqual({ url: LI, why: 'first' });
});

it('of two folders of one vacancy, the page\'s becomes a duplicate: what is tracked goes to the other, the letters\' texts copied', () => {
  const [main, dup] = ['Acme (PM) 2026-12-01 1000', 'Acme (PM) 2026-12-05 1000'].map((n) => path.join(root, n));
  const letter = { id: 'm1', threadId: 't1', url: '', date: '2026-12-06T10:00:00Z', from: 'hr@acme.com', subject: 'Hi', kind: 'received', file: 'mail/m1.md' };
  writeApplication(main, { company: 'Acme', title: 'PM', status: 'prepared', urls: ['https://acme.com/1'], sessionIds: ['s1'], mail: [] } as unknown as Application);
  writeApplication(dup, {
    company: 'Acme', title: 'PM', status: 'applied', appliedAt: '2026-12-05', appliedChangedAt: '2026-12-05', urls: ['https://www.linkedin.com/jobs/view/2'],
    sessionIds: ['s2'], mail: [letter], emails: [{ address: 'hr@acme.com', source: 'letter' }], notes: [{ id: 'n1', at: 'x', text: 'call' }],
  } as unknown as Application);
  fs.mkdirSync(path.join(dup, 'mail'), { recursive: true });
  fs.mkdirSync(main);
  fs.writeFileSync(path.join(dup, 'mail', 'm1.md'), '# Hi');
  const app = joinFolders({ folder: main, app: readApplication(main)! }, { folder: dup, app: readApplication(dup)! }, path.join(root, 'sessions'));
  expect(app).toMatchObject({ sessionIds: ['s1', 's2'], status: 'applied', appliedAt: '2026-12-05', mail: [{ id: 'm1' }], notes: [{ id: 'n1' }], emails: [{ address: 'hr@acme.com' }] });
  expect(app.urls).toHaveLength(2);
  expect(fs.readFileSync(path.join(main, 'mail', 'm1.md'), 'utf8')).toBe('# Hi');
  expect(readApplication(dup)!.duplicateOf).toBe(path.basename(main));
  expect(listApplications(root).map((a) => a.folder)).toEqual([main]);
});
