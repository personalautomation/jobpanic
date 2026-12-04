import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnalysisResult } from '../../shared/analysis.ts';
import { listApplications, readApplication, setMark, setReady } from './applications.ts';
import { applicationOf, ensureApplication, prepareCv, summaryIndustry, titleEditsFor } from './cv.ts';

// No Word in tests.
vi.mock('./word.ts', () => ({ closeDocument: async () => false }));

const ans = (answer: 'yes' | 'no', confidence: number) => ({ answer, confidence, justification: '', quotes: [] });
const res = (q6: ReturnType<typeof ans>, crypto: ReturnType<typeof ans>, banking: ReturnType<typeof ans>) =>
  ({ answers: { q6 }, q7parts: { crypto, banking } }) as unknown as AnalysisResult;
const no = ans('no', 90);

describe('summaryIndustry (questions 6 and 7, confidence >= 50%)', () => {
  it('a "yes" from 50% adds the clause of its industry', () => {
    expect(summaryIndustry(res(no, no, ans('yes', 60)))).toEqual({ industry: 'banking', reason: 'вопрос 7, банкинг: Да, 60%' });
    expect(summaryIndustry(res(no, ans('yes', 50), no)).industry).toBe('crypto');
    expect(summaryIndustry(res(ans('yes', 55), no, no)).industry).toBe('pharma');
  });
  it('below 50% or "no": no clause', () => {
    expect(summaryIndustry(res(ans('yes', 40), ans('yes', 45), ans('no', 90))).industry).toBe('none');
  });
  it('crypto wins over banking; between pharma and crypto/banking the more confident', () => {
    expect(summaryIndustry(res(no, ans('yes', 60), ans('yes', 95))).industry).toBe('crypto');
    expect(summaryIndustry(res(ans('yes', 70), no, ans('yes', 80))).industry).toBe('banking');
    expect(summaryIndustry(res(ans('yes', 90), no, ans('yes', 80))).industry).toBe('pharma');
  });
});

describe('titleEditsFor (rename the last two job titles, standard resume)', () => {
  // The rules are passed in: the tests must not depend on the editable rules/cv-tailoring.json.
  const rules = { summaryAnchors: { standard: '', pmo: '' }, summaryClauses: {}, renameTitles: { standard: 2 }, aiTitleSuffixes: { standard: [', AI'] } };
  const names = (p: string) => titleEditsFor('standard', p, false, rules).edits?.rename;
  it('adds Senior unless the name already has its level', () => {
    expect(names('Program Manager')).toEqual(['Senior Program Manager', 'Senior Program Manager']);
    expect(names('Senior Technical Delivery Manager')?.[0]).toBe('Senior Technical Delivery Manager');
    expect(names('Delivery Lead')?.[0]).toBe('Senior Delivery Lead');
    expect(names('Delivery Lead (Payments)')?.[0]).toBe('Senior Delivery Lead (Payments)');
    expect(names('Delivery Lead / Scrum Master')?.[0]).toBe('Senior Delivery Lead / Scrum Master');
    expect(names('Lead Program Manager')?.[0]).toBe('Lead Program Manager');
    expect(names('Technical Lead Program Manager')?.[0]).toBe('Technical Lead Program Manager');
    expect(names('Delivery Lead and Scrum Master')?.[0]).toBe('Senior Delivery Lead and Scrum Master');
    expect(names('Principal Project Manager')?.[0]).toBe('Principal Project Manager');
    expect(names('Project Coordinator')).toEqual(['Senior Project Coordinator', 'Senior Project Coordinator']);
    expect(names('Lead Project Coordinator')?.[0]).toBe('Lead Project Coordinator');
    expect(names('Project/Program Coordinator')).toEqual(['Senior Project Coordinator', 'Senior Program Coordinator']);
  });
  it('Project/Product/Program alternatives: Product goes, Project and Program split between the two titles', () => {
    expect(names('Technical Project/Product Manager')).toEqual(['Senior Technical Project Manager', 'Senior Technical Project Manager']);
    expect(names('Project/Program Manager')).toEqual(['Senior Project Manager', 'Senior Program Manager']);
    expect(names('Senior Program / Project Manager')).toEqual(['Senior Project Manager', 'Senior Program Manager']);
    expect(names('Product/Program Lead')).toEqual(['Senior Program Lead', 'Senior Program Lead']);
    expect(names('Project/Product/Program Manager')).toEqual(['Senior Project Manager', 'Senior Program Manager']);
    expect(names('Product Manager')?.[0]).toBe('Senior Product Manager');
    expect(names('Project/Program/Portfolio Manager')).toEqual(['Senior Project Manager', 'Senior Program Manager']);
    expect(names('Product/Portfolio Manager')?.[0]).toBe('Senior Product Manager');
    expect(names('Principal/Program Manager')?.[0]).toBe('Principal Program Manager');
    expect(names('Project Manager/Product Owner')?.[0]).toBe('Senior Project Manager/Product Owner');
    expect(names('AI/ML Project/Program Manager')).toEqual(['Senior AI/ML Project Manager', 'Senior AI/ML Program Manager']);
    expect(names('Technical Lead Project/Program Manager')).toEqual(['Technical Lead Project Manager', 'Technical Lead Program Manager']);
  });
  it('leaves unusual names and says why; the PMO resume is not renamed', () => {
    const r = titleEditsFor('standard', 'AI Trainer', false, rules);
    expect(r.edits).toBeNull();
    expect(r.skipped).toContain('AI Trainer');
    const pmo = titleEditsFor('pmo', 'Program Manager', false, rules);
    expect(pmo.edits).toBeNull();
    expect(pmo.why.join(' ')).toContain('renameTitles');
  });
});

describe('an original posting and its aggregator page', () => {
  let rootDir: string;
  beforeEach(() => void (rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-'))));
  afterEach(() => fs.rmSync(rootDir, { recursive: true }));
  const save = (id: string, url: string, sourceOf?: string, company = 'Acme', text = id) => {
    const dir = path.join(rootDir, 'sessions', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ result: { vacancy: { company, title: 'PM', position: 'PM' } } }));
    fs.writeFileSync(path.join(dir, 'vacancy.md'), `## Описание\n\n${Array.from({ length: 90 }, (_, i) => text + i).join(' ')}`);
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ status: 'ok', createdAt: id, url, sourceOf, company }));
    return dir;
  };
  const ensure = (sessionDir: string) => ensureApplication({ sessionDir, rootDir, masterCvDir: path.join(rootDir, 'none') });
  const AGGREGATOR = 'https://www.linkedin.com/jobs/view/4000000005';
  const ORIGINAL = 'https://jobs.lever.co/acme/1';

  it.each(['A', 'O'])('have one folder, whichever it was made from (%s)', (from) => {
    const dirs: Record<string, string> = { A: save('A', AGGREGATOR), O: save('O', ORIGINAL, 'A') };
    const { folder, app } = ensure(dirs[from]!);
    expect([...app.sessionIds].sort()).toEqual(['A', 'O']);
    expect(app.urls).toHaveLength(2);
    for (const dir of Object.values(dirs)) expect(applicationOf(dir, rootDir)?.folder).toBe(folder);
    // Either page analysed again: another text, no link.
    for (const dir of [save('A2', AGGREGATOR), save('O2', ORIGINAL)]) expect(ensure(dir).folder).toBe(folder);
  });

  it('find the folder in any number of steps: the original analysed again before it, a copy of the text elsewhere', () => {
    const a = save('A', AGGREGATOR);
    save('O2', ORIGINAL, 'A');
    const { folder } = ensure(save('O3', ORIGINAL)); // ↻: no link
    expect(applicationOf(a, rootDir)?.folder).toBe(folder);
    fs.writeFileSync(path.join(folder, 'vacancy.md'), '## Описание\n\nanother page');
    expect(ensure(save('X', 'https://other.example/jobs/7', undefined, 'Acme', 'A')).folder).toBe(folder);
  });

  it('with a folder each: an analysis stays with its own, a new one joins one of them only', () => {
    const o = save('O', ORIGINAL, undefined, 'Acme');
    const a = save('A', AGGREGATOR, undefined, 'Hays');
    const folders = [ensure(o).folder, ensure(a).folder];
    expect(new Set(folders).size).toBe(2);
    const o2 = save('O2', ORIGINAL, 'A');
    const joined = ensure(o2).folder;
    expect([o, a, o2].map((d) => applicationOf(d, rootDir)?.folder)).toEqual([...folders, joined]);
    expect(listApplications(rootDir).filter((x) => x.app.sessionIds.includes('O2'))).toHaveLength(1);
    expect(listApplications(rootDir).flatMap((x) => x.app.sessionIds).sort()).toEqual(['A', 'O', 'O2']);
  });

  it('with a folder each: a page analysed again stays with the folder of its address, its folder has each address once', () => {
    const hays = ensure(save('A', AGGREGATOR, undefined, 'Hays')).folder;
    const acme = ensure(save('O', ORIGINAL)).folder;
    expect(ensure(save('O2', ORIGINAL, 'A')).folder).toBe(acme);
    expect(ensure(save('A3', `${AGGREGATOR}?refId=1`, undefined, 'Hays', 'again')).folder).toBe(hays);
    for (const { app } of listApplications(rootDir)) expect(app.urls).toHaveLength(1);
  });

  it('with a folder each: one does not take an analysis of the other\'s page that is listed nowhere', () => {
    const hays = ensure(save('A', AGGREGATOR, undefined, 'Hays')).folder;
    const acme = ensure(save('O', ORIGINAL)).folder;
    const unlisted = save('A2', AGGREGATOR, undefined, 'Hays', 'again');
    expect(ensure(save('O2', ORIGINAL, 'A')).app).toMatchObject({ sessionIds: ['O', 'O2'], urls: [ORIGINAL] });
    expect(applicationOf(unlisted, rootDir)?.folder).toBe(hays);
    expect(hays).not.toBe(acme);
  });

  it('are found by the list alone when the files of the analysis are damaged', () => {
    const dir = save('A', AGGREGATOR);
    const { folder } = ensure(dir);
    fs.writeFileSync(path.join(dir, 'result.json'), '{');
    expect(applicationOf(dir, rootDir)?.folder).toBe(folder);
  });

  it('keep the addresses as links, and find the folder of a copy of any of their texts', () => {
    const copy = ensure(save('X', 'https://other.example/jobs/7', undefined, 'Hays', 'A')).folder;
    save('A', AGGREGATOR);
    expect(ensure(save('O', ORIGINAL, 'A')).folder).toBe(copy);
    save('B', 'https://www.linkedin.com/jobs/view/4000000009');
    save('P1', 'https://jobs.lever.co/b/1', 'B');
    expect(ensure(save('P2', 'https://jobs.lever.co/b/1?utm_source=x', 'B')).app.urls).toEqual(['https://jobs.lever.co/b/1?utm_source=x', 'https://www.linkedin.com/jobs/view/4000000009']);
  });

  it('is one vacancy for every ad with the same confirmed original', () => {
    const a = save('A', AGGREGATOR);
    save('O', ORIGINAL, 'A');
    const b = save('B', 'https://www.linkedin.com/jobs/view/4000000009');
    save('O2', ORIGINAL, 'B');
    const { folder } = ensure(a);
    expect(applicationOf(b, rootDir)?.folder).toBe(folder);
  });

  it('take the company from the last original of a chain, not from an agency in it', () => {
    const a = save('A', AGGREGATOR, undefined, 'Не указана');
    save('H', 'https://hays.example/jobs/1', 'A', 'Hays');
    save('H2', 'https://hays.example/jobs/1?utm_source=x', 'A', 'Hays'); // the same page
    save('O', ORIGINAL, 'H2', 'Acme');
    expect(ensure(a).app.company).toBe('Acme');
  });

  it('take the missing company from the original only', () => {
    const a = save('A', AGGREGATOR, undefined, 'Не указана');
    save('O', ORIGINAL, 'A', 'Acme');
    const made = ensure(a);
    expect([made.app.company, path.basename(made.folder).startsWith('Acme (PM)')]).toEqual(['Acme', true]);
    const ford = save('F', 'https://jobs.lever.co/ford/1', 'H', 'Ford Motor Company');
    const hays = save('H', 'https://www.linkedin.com/jobs/view/4000000006', undefined, 'Hays');
    expect([ensure(ford), ensure(hays)].map((x) => x.app.company)).toEqual(['Ford Motor Company', 'Ford Motor Company']);
  });

  it('never list a deleted analysis, or share a folder without a link', () => {
    expect(ensure(save('O', ORIGINAL, 'gone')).app.sessionIds).toEqual(['O']);
    expect(ensure(save('X', 'https://jobs.lever.co/acme/2')).app.sessionIds).toEqual(['X']);
  });
});

describe('switching the resume template', () => {
  let rootDir: string;
  let masterCvDir: string;
  beforeEach(async () => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-'));
    masterCvDir = path.join(rootDir, 'masterCV');
    fs.mkdirSync(masterCvDir);
    const xml = '<w:document><w:body><w:p><w:r><w:t>Alex | PM</w:t></w:r></w:p></w:body></w:document>';
    for (const f of ['CV_PMO_X.docx', 'CV_X.docx'])
      fs.writeFileSync(path.join(masterCvDir, f), await new JSZip().file('word/document.xml', xml).generateAsync({ type: 'nodebuffer' }));
  });
  afterEach(() => fs.rmSync(rootDir, { recursive: true }));
  /** Question 8 says PM. */
  const save = (id: string, position = 'Project Manager') => {
    const dir = path.join(rootDir, 'sessions', id);
    fs.mkdirSync(dir, { recursive: true });
    const answers = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`q${i + 1}`, i === 7 ? ans('yes', 85) : no]));
    const result = { vacancy: { company: 'Acme', title: 'PM', position }, answers, keywords: [], looking_for: '' };
    fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ result }));
    fs.writeFileSync(path.join(dir, 'vacancy.md'), `## Описание\n\n${id}`);
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ status: 'ok', createdAt: id, url: 'https://jobs.lever.co/acme/1', company: 'Acme' }));
    return dir;
  };
  const prepare = (sessionDir: string, template?: 'standard' | 'pmo') => prepareCv({ sessionDir, rootDir, masterCvDir, positionMinKeywords: 15, template });
  const read = (folder: string, f: string) => fs.readFileSync(path.join(folder, f), 'utf8');

  it('makes the first copy from the chosen template', async () => {
    const { folder, app } = await prepare(save('1'), 'pmo');
    expect(app).toMatchObject({ cvFile: 'CV_PMO_X.docx', masterFile: 'CV_PMO_X.docx', chosenTemplate: 'pmo' });
    expect(read(folder, 'changes.md')).toContain('шаблон PMO, выбран вручную');
  });

  it('replaces an accepted copy, kept in old; asked twice, builds once; and back', async () => {
    const dir = save('1');
    const { folder } = await prepare(dir);
    expect(read(folder, 'changes.md')).toContain('шаблон PM, по ответу на вопрос 8');
    setReady(folder);
    const { created, app } = await prepare(dir, 'pmo');
    expect([created, app.cvFile, app.status, app.readyAt]).toEqual([true, 'CV_PMO_X.docx', 'prepared', undefined]);
    expect(fs.existsSync(path.join(folder, 'CV_X.docx'))).toBe(false);
    expect(fs.readdirSync(path.join(folder, 'old')).sort()).toEqual(['CV_X 1.docx', 'changes 1.md']);
    expect((await prepare(dir, 'pmo')).created).toBe(false);
    expect((await prepare(dir)).file).toBe(path.join(folder, 'CV_PMO_X.docx'));
    expect((await prepare(dir, 'standard')).app.cvFile).toBe('CV_X.docx');
  });

  it('the choice stays after a new analysis; an older panel switches with the newer analysis', async () => {
    const old = save('1');
    await prepare(old, 'pmo');
    const { folder, app } = await prepare(save('2', 'Delivery Manager'));
    expect(app).toMatchObject({ cvFile: 'CV_PMO_X.docx', cvSessionId: '2', position: 'Delivery Manager' });
    expect((await prepare(old, 'standard')).app).toMatchObject({ cvFile: 'CV_X.docx', cvSessionId: '2', position: 'Delivery Manager' });
    expect(read(folder, 'vacancy.md')).toContain('2');
  });

  it('changes nothing when there is no such template or the application is sent', async () => {
    const dir = save('1');
    const { folder } = await prepare(dir);
    fs.renameSync(path.join(masterCvDir, 'CV_PMO_X.docx'), path.join(masterCvDir, 'x.txt'));
    await expect(prepare(dir, 'pmo')).rejects.toThrow('PMO');
    fs.renameSync(path.join(masterCvDir, 'x.txt'), path.join(masterCvDir, 'CV_PMO_X.docx'));
    setMark(folder, { kind: 'applied', value: true, at: new Date().toISOString() });
    await expect(prepare(dir, 'pmo')).rejects.toThrow('отправлен');
    expect(readApplication(folder)).toMatchObject({ cvFile: 'CV_X.docx', masterFile: 'CV_X.docx' });
    expect(fs.existsSync(path.join(folder, 'CV_X.docx'))).toBe(true);
  });
});
