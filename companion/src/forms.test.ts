import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SavedForm } from '../../shared/forms.ts';
import { moveForms, saveForm } from './forms.ts';

let root: string;
beforeEach(() => (root = fs.mkdtempSync(path.join(os.tmpdir(), 'aa-forms-'))));
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const form = (answer: string, pages = {}, owner?: SavedForm['owner']): SavedForm => ({
  record: {
    id: '12345678-aaaa', startedAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:01:00Z', url: 'https://jobs.lever.co/acme/1/apply', pageTitle: 'Apply',
    fields: [{ key: 'k', section: 'About you', question: 'Salary', type: 'text', required: true, answer, byUser: true, attrs: {} }],
  },
  pages,
  owner,
});

const owner = { id: 'c', company: 'Acme', title: 'PM' };
/** The vacancy folders, by the analysis. */
let folders: Record<string, string>;
beforeEach(() => (folders = {}));
const newFolder = (session: string, name = 'Acme (PM) 2026') => fs.mkdirSync((folders[session] = path.join(root, name)));
const folderOf = (id: string) => folders[id] ?? null;
const save = (f: SavedForm, session?: string) => saveForm(root, f, session, folderOf, () => Object.values(folders));
const json = (dir: string) => JSON.parse(fs.readFileSync(path.join(dir, 'form.json'), 'utf8'));
const NAME = /2026-12-01_\d{6}_jobs\.lever\.co_12345678$/;

it('saves a form in its vacancy folder: the last answers and every page, in one folder', () => {
  newFolder('S1');
  const dir = save(form('1', { 1: '<one>' }, owner), 'S1');
  expect(path.dirname(dir)).toBe(path.join(folders.S1!, 'forms'));
  expect(dir).toMatch(NAME);
  expect(save(form('2', { 2: '<two>' }, owner), 'S1')).toBe(dir);
  expect(save(form('3'))).toBe(dir); // the panel was opened again, its analysis is not shown yet
  // Another analysis in the panel since.
  newFolder('S2', 'Other');
  expect(save(form('4', {}, { ...owner, company: 'Other' }), 'S2')).toBe(dir);
  expect(fs.readdirSync(dir).sort()).toEqual(['form.json', 'form.md', 'page-1.html', 'page-2.html']);
  expect(json(dir)).toMatchObject({ sessionId: 'S1', company: 'Acme', fields: [{ answer: '4' }] });
  expect(fs.readFileSync(path.join(dir, 'form.md'), 'utf8')).toContain('## About you\n\n- **Salary** * (text, заполнено пользователем)\n  4\n');
  expect(fs.existsSync(path.join(root, 'forms'))).toBe(false);
});

it('waits for the vacancy folder, never makes one, and goes on in it', () => {
  const dir = save(form('1', { 1: '<one>' }, owner), 'S1');
  expect(path.dirname(dir)).toBe(path.join(root, 'forms'));
  moveForms(root, folderOf);
  expect(fs.readdirSync(root)).toEqual(['forms']);
  newFolder('S1');
  moveForms(root, folderOf);
  expect(fs.readdirSync(root)).toEqual(['Acme (PM) 2026']);
  const moved = save(form('2', {}, owner), 'S1');
  expect(moved).toBe(path.join(folders.S1!, 'forms', path.basename(dir)));
  expect(fs.readdirSync(moved)).toContain('page-1.html');
  expect(json(moved).fields[0].answer).toBe('2');
});

it('moves as soon as its analysis is known; without one it stays', () => {
  newFolder('S1');
  const dir = save(form('1'));
  moveForms(root, folderOf);
  expect(fs.existsSync(dir)).toBe(true);
  expect(path.dirname(save(form('2', {}, owner), 'S1'))).toBe(path.join(folders.S1!, 'forms'));
  expect(fs.existsSync(dir)).toBe(false);
});

it('finds the form again after a restart, also in a renamed vacancy folder', async () => {
  newFolder('S1');
  save(form('1', {}, owner), 'S1');
  fs.renameSync(folders.S1!, path.join(root, 'Renamed'));
  folders.S1 = path.join(root, 'Renamed');
  expect(path.dirname(save(form('2', {}, owner), 'S1'))).toBe(path.join(root, 'Renamed', 'forms'));
  vi.resetModules();
  const again = await import('./forms.ts');
  expect(again.saveForm(root, form('3'), undefined, folderOf, () => Object.values(folders))).toContain('Renamed');
  expect(fs.readdirSync(path.join(root, 'Renamed', 'forms'))).toHaveLength(1);
  expect(fs.readdirSync(root)).toEqual(['Renamed']);
});

it('keeps a form that cannot be moved now where it is, and moves it the next time', () => {
  const dir = save(form('1', {}, owner), 'S1');
  newFolder('S1');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const rename = vi.spyOn(fs, 'renameSync').mockImplementationOnce(() => {
    throw new Error('EACCES');
  });
  moveForms(root, folderOf);
  rename.mockRestore();
  expect(save(form('2', {}, owner), 'S1')).toBe(dir);
  moveForms(root, folderOf);
  expect(json(path.join(folders.S1!, 'forms', path.basename(dir))).fields[0].answer).toBe('2');
  vi.restoreAllMocks();
});

it('says when a form comes into a vacancy folder (its page may be the main link), once', () => {
  const placed: string[] = [];
  const put = (f: SavedForm, session?: string) => saveForm(root, f, session, folderOf, () => Object.values(folders), (x) => placed.push(x));
  put(form('1', {}, owner), 'S1');
  expect(placed).toEqual([]);
  newFolder('S1');
  moveForms(root, folderOf, (x) => placed.push(x));
  put(form('2', {}, owner), 'S1');
  newFolder('S2', 'Other');
  put({ ...form('1', {}, { ...owner, id: 'd' }), record: { ...form('1').record, id: '87654321-bbbb' } }, 'S2');
  put({ ...form('2', {}, { ...owner, id: 'd' }), record: { ...form('2').record, id: '87654321-bbbb' } }, 'S2');
  expect(placed).toEqual([folders.S1, folders.S2]);
});

it('keeps what followed a press: the page gzipped, the requests merged by id, the presses and files in form.md', async () => {
  const zlib = await import('node:zlib');
  newFolder('S1');
  const req = (id: string, status?: number) => ({ id, at: `2026-12-01T10:00:0${id}Z`, method: 'POST', url: 'https://x.com/apply', kind: 'xmlhttprequest', ...(status && { status }) });
  const f = form('1', {}, owner);
  f.record.presses = [{ at: '2026-12-01T10:00:00Z', text: 'Submit', url: 'https://x.com/apply' }];
  f.record.files = [{ at: '2026-12-01T09:59:00Z', name: 'cv.pdf', size: 2048, type: 'application/pdf', lastModified: 1, sha256: 'abcdef0123456789' }];
  const dir = save({ ...f, after: { '1-2': '<thanks>' }, network: [req('1'), req('2')] }, 'S1');
  save({ ...f, after: { '1-10': '<later>' }, network: [req('2', 200), req('3')] }, 'S1');
  expect(zlib.gunzipSync(fs.readFileSync(path.join(dir, 'after-1-2s.html.gz'))).toString()).toBe('<thanks>');
  expect(fs.existsSync(path.join(dir, 'after-1-10s.html.gz'))).toBe(true);
  const net = JSON.parse(fs.readFileSync(path.join(dir, 'network.json'), 'utf8'));
  expect(net.map((r: any) => [r.id, r.status])).toEqual([['1', undefined], ['2', 200], ['3', undefined]]);
  const md = fs.readFileSync(path.join(dir, 'form.md'), 'utf8');
  expect(md).toContain('- cv.pdf (2 KB, sha256 abcdef012345)');
  expect(md).toContain('1. 2026-12-01T10:00:00Z «Submit» https://x.com/apply');
});

