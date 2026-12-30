import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { type Application, writeApplication } from './applications.ts';
import { store } from './store.ts';
import { chooseMainUrl, listOriginal, setMainUrl } from './main-url.ts';
import { putText } from './test-texts.ts';
import { setSessionDoc } from './session-docs.ts';

const LI = 'https://www.linkedin.com/jobs/view/4111111111';
const HIRIFY = 'https://hirify.me/jobs/pm-acme';
const OWN = 'https://acme.com/careers/pm';
const ATS = 'https://jobs.lever.co/acme/1';
const app = (urls: string[]) => ({ urls });
const form = (url: string, startedAt: string) => ({ url, startedAt });

it('the user\'s pick stays, an original confirmed later is only listed, one taken out by hand never comes back', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aa-pick-'));
  const a = { urls: [LI, HIRIFY], sessionIds: [], mainUrl: { url: LI, why: 'user' } } as unknown as Application;
  const at = path.join(root, 'Acme (PM)');
  setMainUrl(at, a, root);
  expect(a.mainUrl).toEqual({ url: LI, why: 'user', original: '' });
  a.urls.push(ATS);
  setMainUrl(at, a, root);
  expect(a.mainUrl).toEqual({ url: LI, why: 'user', original: ATS });
  a.urls = [HIRIFY];
  setMainUrl(at, a, root);
  expect(a.mainUrl).toEqual({ url: HIRIFY, why: 'first' });
});

it('the original posting: the page opened from an aggregator, a confirmed search, an ATS page', () => {
  const pages = [{ id: 'A', url: LI }, { id: 'B', url: OWN, sourceOf: 'A' }];
  expect(chooseMainUrl(app([LI, OWN]), pages, [form(LI, '2026-12-01')])).toEqual({ url: OWN, why: 'original' });
  // Another original was found from that one: it was an agency's.
  expect(chooseMainUrl(app([LI, OWN, ATS]), [...pages, { id: 'C', url: ATS, sourceOf: 'B' }], [])).toEqual({ url: ATS, why: 'original' });
  expect(chooseMainUrl(app([LI]), [{ id: 'A', url: LI, source: { status: 'found', url: OWN, checkedAt: '' } }], [])).toEqual({ url: OWN, why: 'original' });
  expect(chooseMainUrl(app([OWN]), [{ id: 'A', url: OWN, source: { status: 'already_source', checkedAt: '' } }], [])).toEqual({ url: OWN, why: 'original' });
  expect(chooseMainUrl(app([LI, ATS]), [{ id: 'A', url: LI }], [])).toEqual({ url: ATS, why: 'original' });
});

it('not sure: the page of the newest form when it is one of the vacancy\'s, else the first; never a candidate', () => {
  const candidate = { status: 'candidates' as const, candidates: [{ url: OWN, similarity: 0.6, titleSimilarity: 0.2, method: 'web' }], checkedAt: '' };
  const pages = [{ id: 'A', url: LI, source: candidate }, { id: 'B', url: HIRIFY }];
  expect(chooseMainUrl(app([LI, HIRIFY]), pages, [form(LI, '2026-12-01T10'), form(HIRIFY, '2026-12-01T11')])).toEqual({ url: HIRIFY, why: 'applied' });
  expect(chooseMainUrl(app([LI, HIRIFY]), pages, [form('https://boards.greenhouse.io/embed/job_app?for=x&token=1', '2026-12-01T12')])).toEqual({ url: LI, why: 'first' });
  expect(chooseMainUrl(app([LI, HIRIFY]), pages, [])).toEqual({ url: LI, why: 'first' });
  expect(chooseMainUrl(app(['linkedin:111', HIRIFY]), [], [])).toEqual({ url: HIRIFY, why: 'first' });
  expect(chooseMainUrl(app(['https://boards.greenhouse.io/acme', HIRIFY]), [], [])).toEqual({ url: HIRIFY, why: 'first' }); // a board after a job
  expect(chooseMainUrl(app(['https://boards.greenhouse.io/acme']), [], [])).toEqual({ url: 'https://boards.greenhouse.io/acme', why: 'first' }); // nothing else
  expect(chooseMainUrl(app([]), [], [])).toBeUndefined();
});

let root: string;
beforeEach(() => (root = fs.mkdtempSync(path.join(os.tmpdir(), 'aa-main-url-'))));
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it('reads the analyses, their searches and the forms of the folder', () => {
  const sessions = path.join(root, 'sessions');
  const session = (id: string, url: string, source?: object) => {
    fs.mkdirSync(path.join(sessions, id), { recursive: true });
    setSessionDoc(path.join(sessions, id), 'meta.json', { status: 'ok', url, createdAt: '2026-12-01' });
    putText(path.join(sessions, id), '## Описание\ntext');
    if (source) setSessionDoc(path.join(sessions, id), 'source.json', source);
  };
  session('2026-12-01_1', LI);
  const folder = path.join(root, 'Acme (PM)');
  const a = { urls: [LI, HIRIFY], sessionIds: ['2026-12-01_1'] } as Application;
  writeApplication(folder, a);
  store().prepare("INSERT INTO form (id, vacancy_id, body) VALUES ('f1', (SELECT id FROM vacancy WHERE folder = 'Acme (PM)'), ?)").run(JSON.stringify({ url: HIRIFY, startedAt: '2026-12-01T10' }));
  expect(setMainUrl(folder, a, sessions)).toBe(true);
  expect(a.mainUrl).toEqual({ url: HIRIFY, why: 'applied' });
  expect(setMainUrl(folder, a, sessions)).toBe(false);
  session('2026-12-01_2', LI, { status: 'found', url: OWN, checkedAt: '' });
  a.sessionIds.push('2026-12-01_2');
  expect(setMainUrl(folder, a, sessions)).toBe(true);
  expect(a.mainUrl).toEqual({ url: OWN, why: 'original' });
  // A confirmed original is one of the folder's addresses: opened in any way, its page finds this folder.
  expect(a.urls).toEqual([LI, HIRIFY, OWN]);
  // Taken out by hand: it stays out while the main link is the same.
  a.urls.pop();
  expect(setMainUrl(folder, a, sessions)).toBe(false);
  expect(a.urls).toEqual([LI, HIRIFY]);
});

it('lists the original only when no other folder has it', () => {
  const folder = path.join(root, 'Acme (PM)');
  const a = { urls: [LI], sessionIds: [] } as unknown as Application;
  const other = { folder: path.join(root, 'Acme (PM) 2'), app: { urls: [OWN] } as Application };
  listOriginal(folder, a, OWN, [other]);
  // A list's address has no key: never listed (it would be added again each time).
  listOriginal(folder, a, 'https://www.linkedin.com/jobs/search/?keywords=pm', []);
  expect(a.urls).toEqual([LI]);
  listOriginal(folder, a, OWN, []);
  listOriginal(folder, a, OWN, []);
  expect(a.urls).toEqual([LI, OWN]);
});
