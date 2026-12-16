import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import type { MailRef } from '../../shared/mail.ts';
import type { ApplicationRef } from './applications.ts';
import { openPath } from './open.ts';
import { store } from './store.ts';

let root: string;
let ref: ApplicationRef;
let session: string;
const write = (...name: string[]) => {
  const file = path.join(root, ...name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'x');
  return file;
};
const letter = (id: string, file: string) => ({ id, file }) as MailRef;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-'));
  session = path.join(root, 'session');
  write('session', 'vacancy.md');
  for (const f of ['cv.docx', 'changes.md', 'vacancy.md']) write('folder', f);
  store().prepare('INSERT OR REPLACE INTO letter_text (message_id, text) VALUES (?, ?)').run('a', '# Hi');
  ref = { folder: path.join(root, 'folder'), app: { cvFile: 'cv.docx', mail: [letter('a', 'mail/a.md')] } as ApplicationRef['app'] };
});

it('finds each thing', () => {
  const at = (what: Parameters<typeof openPath>[0]['what']) => path.relative(root, openPath({ what, letter: 'a' }, ref, session));
  expect((['folder', 'resume', 'changes', 'vacancy', 'letter', 'analysis'] as const).map(at)).toEqual([
    'folder', 'folder/cv.docx', 'folder/changes.md', 'folder/vacancy.md', 'mail/open/a.md', 'session',
  ]);
  expect(openPath({ what: 'vacancy' }, null, session)).toBe(path.join(session, 'vacancy.md'));
});

it('says when it is not there', () => {
  fs.rmSync(path.join(root, 'folder', 'cv.docx'));
  expect(() => openPath({ what: 'resume' }, ref, session)).toThrow();
  expect(() => openPath({ what: 'letter', letter: 'b' }, ref, session)).toThrow();
  expect(() => openPath({ what: 'folder' }, null, session)).toThrow();
  expect(() => openPath({ what: 'analysis' }, ref, null)).toThrow();
});

it('opens nothing outside the folders, and no other type of file', () => {
  write('secret.md');
  write('folder', 'run.exe');
  ref.app.mail = [letter('out', '../../secret.md'), letter('exe', 'mail/run.exe')];
  write('folder', 'mail', 'run.exe');
  ref.app.cvFile = 'run.exe';
  expect(() => openPath({ what: 'letter', letter: 'out' }, ref, session)).toThrow();
  expect(() => openPath({ what: 'letter', letter: 'exe' }, ref, session)).toThrow();
  expect(() => openPath({ what: 'resume' }, ref, session)).toThrow();
  expect(() => openPath({ what: 'constructor' as any }, ref, session)).toThrow();
});
