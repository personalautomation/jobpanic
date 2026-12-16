import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { SavedForm } from '../../shared/forms.ts';
import { type Application, writeApplication } from './applications.ts';
import { formsOf, importForms, moveForms, pagesDir, saveForm } from './forms.ts';
import { store } from './store.ts';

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
const newFolder = (session: string, name = 'Acme (PM) 2026') => writeApplication((folders[session] = path.join(root, name)), { createdAt: 'c', company: 'Acme', title: 'PM', urls: [], sessionIds: [session], cvFile: '' } as unknown as Application);
const folderOf = (id: string) => folders[id] ?? null;
const save = (f: SavedForm, session?: string, placed?: (x: string) => void) => saveForm(root, f, session, folderOf, placed);
const row = () => store().prepare('SELECT v.folder, f.body, f.network FROM form f LEFT JOIN vacancy v ON v.id = f.vacancy_id').get() as { folder: string | null; body: string; network: string | null };
/** The pages of the form, files by its id: [name, markup]. */
const pages = (id = '12345678-aaaa') =>
  fs.readdirSync(pagesDir(root, id)).sort().map((f) => [f.replace(/\.html(?:\.gz)?$/, ''), f.endsWith('.gz') ? zlib.gunzipSync(fs.readFileSync(path.join(pagesDir(root, id), f))).toString() : fs.readFileSync(path.join(pagesDir(root, id), f), 'utf8')]);

it('keeps a form with its vacancy: the last answers and every page, its first analysis', () => {
  newFolder('S1');
  save(form('1', { 1: '<one>' }, owner), 'S1');
  save(form('2', { 2: '<two>' }, owner), 'S1');
  save(form('3')); // the panel was opened again, its analysis is not shown yet
  newFolder('S2', 'Other'); // another analysis in the panel since
  save(form('4', {}, { ...owner, company: 'Other' }), 'S2');
  expect(row().folder).toBe('Acme (PM) 2026');
  expect(JSON.parse(row().body)).toMatchObject({ sessionId: 'S1', company: 'Acme', fields: [{ answer: '4' }] });
  expect(pages()).toEqual([['page-1', '<one>'], ['page-2', '<two>']]);
});

it('waits for the vacancy folder, never makes one, and goes on in it; says so once', () => {
  const placed: string[] = [];
  save(form('1', { 1: '<one>' }, owner), 'S1', (x) => placed.push(x));
  moveForms(folderOf);
  expect(row().folder).toBeNull();
  expect(fs.readdirSync(root)).toEqual(['forms']); // its pages, by its id: no vacancy folder
  newFolder('S1');
  moveForms(folderOf, (x) => placed.push(x));
  expect(row().folder).toBe('Acme (PM) 2026');
  save(form('2', {}, owner), 'S1', (x) => placed.push(x));
  expect(placed).toEqual([folders.S1]);
  expect(formsOf(folders.S1!)).toEqual([{ url: 'https://jobs.lever.co/acme/1/apply', startedAt: '2026-12-01T10:00:00Z' }]);
});

it('moves as soon as its analysis is known; without one it stays', () => {
  newFolder('S1');
  save(form('1'));
  moveForms(folderOf);
  expect(row().folder).toBeNull();
  save(form('2', {}, owner), 'S1');
  expect(row().folder).toBe('Acme (PM) 2026');
});

it('keeps what followed a press: the page then, the requests merged by id', () => {
  newFolder('S1');
  const req = (id: string, status?: number) => ({ id, at: `2026-12-01T10:00:0${id}Z`, method: 'POST', url: 'https://x.com/apply', kind: 'xmlhttprequest', ...(status && { status }) });
  const f = form('1', {}, owner);
  save({ ...f, after: { '1-2': '<thanks>' }, network: [req('1'), req('2')] }, 'S1');
  save({ ...f, after: { '1-10': '<later>' }, network: [req('2', 200), req('3')] }, 'S1');
  expect(pages()).toEqual([['after-1-10s', '<later>'], ['after-1-2s', '<thanks>']]);
  expect(JSON.parse(row().network!).map((r: { id: string; status?: number }) => [r.id, r.status])).toEqual([['1', undefined], ['2', 200], ['3', undefined]]);
});

it('reads in the forms kept as files before: the record into the database, the pages to the files by id', () => {
  newFolder('S1');
  const old = path.join(folders.S1!, 'forms', '2026-12-01_100000_jobs.lever.co_12345678');
  fs.mkdirSync(old, { recursive: true });
  fs.writeFileSync(path.join(old, 'form.json'), JSON.stringify({ ...form('1').record, sessionId: 'S1' }));
  fs.writeFileSync(path.join(old, 'page-1.html'), '<one>');
  fs.writeFileSync(path.join(old, 'after-1-2s.html.gz'), zlib.gzipSync('<thanks>'));
  fs.writeFileSync(path.join(old, 'form.md'), 'read only');
  const waiting = path.join(root, 'forms', '2026-12-02_100000_x.com_87654321');
  fs.mkdirSync(waiting, { recursive: true });
  fs.writeFileSync(path.join(waiting, 'form.json'), JSON.stringify({ ...form('1').record, id: '87654321-bbbb' }));
  importForms(root, [folders.S1!]);
  expect(fs.existsSync(path.join(folders.S1!, 'forms'))).toBe(false);
  expect(fs.readdirSync(path.join(root, 'forms')).sort()).toEqual(['12345678-aaaa', '87654321-bbbb']); // the old folders gone
  expect((store().prepare('SELECT id, vacancy_id IS NULL AS waits FROM form ORDER BY id').all() as { id: string; waits: number }[]).map((r) => [r.id, r.waits])).toEqual([['12345678-aaaa', 0], ['87654321-bbbb', 1]]);
  expect(pages()).toEqual([['after-1-2s', '<thanks>'], ['page-1', '<one>']]);
});
