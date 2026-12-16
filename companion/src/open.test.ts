import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import type { ApplicationRef } from './applications.ts';
import { openPath } from './open.ts';

let root: string;
let ref: ApplicationRef;
let session: string;
const write = (...name: string[]) => {
  const file = path.join(root, ...name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'x');
  return file;
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'open-'));
  session = path.join(root, 'session');
  fs.mkdirSync(session);
  for (const f of ['cv.docx', 'changes.md']) write('folder', f);
  ref = { folder: path.join(root, 'folder'), app: { cvFile: 'cv.docx' } as ApplicationRef['app'] };
});

it('finds each thing', () => {
  const at = (what: Parameters<typeof openPath>[0]['what']) => path.relative(root, openPath({ what }, ref, session));
  expect((['folder', 'resume', 'changes', 'analysis'] as const).map(at)).toEqual(['folder', 'folder/cv.docx', 'folder/changes.md', 'session']);
});

it('says when it is not there', () => {
  fs.rmSync(path.join(root, 'folder', 'cv.docx'));
  expect(() => openPath({ what: 'resume' }, ref, session)).toThrow();
  expect(() => openPath({ what: 'folder' }, null, session)).toThrow();
  expect(() => openPath({ what: 'analysis' }, ref, null)).toThrow();
});

it('opens nothing outside the folders, and no other type of file', () => {
  write('folder', 'run.exe');
  ref.app.cvFile = '../../secret.docx';
  write('secret.docx');
  expect(() => openPath({ what: 'resume' }, ref, session)).toThrow();
  ref.app.cvFile = 'run.exe';
  expect(() => openPath({ what: 'resume' }, ref, session)).toThrow();
  expect(() => openPath({ what: 'vacancy' as any }, ref, session)).toThrow();
  expect(() => openPath({ what: 'constructor' as any }, ref, session)).toThrow();
});
