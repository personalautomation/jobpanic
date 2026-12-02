import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { type Application, type ApplicationRef, readApplication, writeApplication } from './applications.ts';
import { notesOf, saveNote } from './notes.ts';

let root: string;
let ref: ApplicationRef;
const at = (n: number) => `2026-12-0${n}T10:00:00.000Z`;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-'));
  const folder = path.join(root, 'folder');
  fs.mkdirSync(folder);
  ref = { folder, app: { createdAt: at(1), company: 'A', title: 'B', sessionIds: ['s1'], status: 'prepared' } as Application };
  writeApplication(folder, ref.app);
});

it('keeps the notes of a vacancy with a folder in its application.json', () => {
  saveNote(root, ref, ['s1'], { id: 'n1', text: 'first' }, at(1));
  saveNote(root, ref, ['s1'], { id: 'n2', text: 'second' }, at(2));
  saveNote(root, ref, ['s1'], { id: 'n2', text: 'second' }, at(3)); // sent again
  expect(notesOf(root, ref, ['s1'])).toEqual([{ id: 'n2', at: at(2), text: 'second' }, { id: 'n1', at: at(1), text: 'first' }]);
  saveNote(root, ref, ['s1'], { id: 'n1', text: 'changed' }, at(4));
  saveNote(root, ref, ['s1'], { id: 'n2', text: ' ' }, at(5));
  expect(readApplication(ref.folder)!.notes).toEqual([{ id: 'n1', at: at(1), changedAt: at(4), text: 'changed' }]);
  expect(fs.existsSync(path.join(root, 'notes.json'))).toBe(false);
});

it('keeps a note made before there was a folder, and changes it where it is', () => {
  saveNote(root, null, ['s1', 's0'], { id: 'n1', text: 'early' }, at(1));
  saveNote(root, ref, ['s2', 's1'], { id: 'n2', text: 'late' }, at(2));
  expect(notesOf(root, ref, ['s2', 's1']).map((n) => n.id)).toEqual(['n2', 'n1']);
  saveNote(root, ref, ['s2', 's1'], { id: 'n1', text: 'early, changed' }, at(3));
  expect(readApplication(ref.folder)!.notes!.map((n) => n.id)).toEqual(['n2']);
  expect(notesOf(root, ref, ['s2', 's1'])[1]).toMatchObject({ text: 'early, changed', at: at(1) });
  expect(notesOf(root, null, ['other', 'constructor'])).toEqual([]);
});

it('never overwrites a damaged file', () => {
  fs.writeFileSync(path.join(root, 'notes.json'), '{"s1": [');
  expect(() => saveNote(root, null, ['s1'], { id: 'n1', text: 'x' })).toThrow();
  expect(fs.readFileSync(path.join(root, 'notes.json'), 'utf8')).toBe('{"s1": [');
});
