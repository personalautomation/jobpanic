import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnalysisResult } from '../../shared/analysis.ts';
import { addressElsewhere, listApplications, readApplication, setMark, setReady, updateApplication, vacancyText } from './applications.ts';
import { applyAgain } from './again.ts';
import { applicationOf, boldFor, ensureApplication, masterPath, prepareCv, summaryIndustry, titleEditsFor } from './cv.ts';
import { templateOfFile } from '../../shared/analysis.ts';
import { putText } from './test-texts.ts';
import { setSessionDoc } from './session-docs.ts';

// No Word in tests.
vi.mock('./word.ts', () => ({ closeDocument: async () => false }));

const ans = (answer: 'yes' | 'no', confidence: number) => ({ answer, confidence, justification: '', quotes: [] });
// An older session keeps crypto and banking in q7parts: read as the lines q7_crypto and q7_banking.
const res = (q6: ReturnType<typeof ans>, crypto: ReturnType<typeof ans>, banking: ReturnType<typeof ans>) =>
  ({ answers: { q6 }, q7parts: { crypto, banking } }) as unknown as AnalysisResult;
const no = ans('no', 90);
const clauses = {
  summaryAnchors: { standard: 'x', pmo: 'y' },
  summaryClauses: { q7_crypto: 'c', q6: 'p', q7_banking: 'b' },
  summaryClauseWins: { q7_crypto: ['q7_banking'] },
};

describe('summaryIndustry (lines 7 to 9: q6, q7_crypto, q7_banking; confidence >= 50%)', () => {
  it('a "yes" from 50% adds the clause of its strength', () => {
    expect(summaryIndustry(res(no, no, ans('yes', 60)), clauses)).toEqual({ industry: 'q7_banking', reason: 'пункт 9: Да, 60%' });
    expect(summaryIndustry(res(no, ans('yes', 50), no), clauses).industry).toBe('q7_crypto');
    expect(summaryIndustry(res(ans('yes', 55), no, no), clauses).industry).toBe('q6');
    expect(summaryIndustry(res(no, no, no), clauses).reason).toBe('пункты 8, 7, 9 без «Да» с уверенностью от 50%');
  });
  it('below 50% or "no": no clause', () => {
    expect(summaryIndustry(res(ans('yes', 40), ans('yes', 45), ans('no', 90)), clauses).industry).toBeNull();
  });
  it('crypto wins over banking; between pharma and crypto/banking the more confident', () => {
    expect(summaryIndustry(res(no, ans('yes', 60), ans('yes', 95)), clauses).industry).toBe('q7_crypto');
    expect(summaryIndustry(res(ans('yes', 70), no, ans('yes', 80)), clauses).industry).toBe('q7_banking');
    expect(summaryIndustry(res(ans('yes', 90), no, ans('yes', 80)), clauses).industry).toBe('q6');
  });
});

describe('boldFor (the phrases in bold, the most important first)', () => {
  const theme = (name: string, when: string, strengths?: string[]) => ({ name: { ru: name, en: name }, when, strengths, phrases: { pmo: [`${name} phrase`, 'shared'] } });
  const rules = { summaryAnchors: {}, summaryClauses: {}, boldThemes: [theme('data', 'data'), theme('pharma', 'pharma', ['q6']), theme('AI', '\\bAI\\b'), theme('tools', 'jira'), { ...theme('teams', 'mentoring'), anyRole: true }] };
  const of = (r: object, template = 'pmo', position = '') => boldFor({ answers: { q6: no, q8: no }, keywords: [], ...r } as unknown as AnalysisResult, template, position, rules);
  const highlights = [{ quality: 'AI', phrase: ' led an AI lab ' }, { quality: 'none', phrase: '' }];
  it("the model's choice, for the resume it was made for (q8 no = pmo)", () => {
    expect(of({ highlights, keywords: ['Jira', 'jira'] })).toEqual({ byModel: true, items: [{ quality: 'AI', phrase: 'led an AI lab' }] });
    expect(of({ highlights: [] })).toEqual({ byModel: true, items: [] });
  });
  it('the other resume, or an older analysis: the themes by weight, named once is enough; a general duty of the role is none', () => {
    const r = { keywords: ['AI agents', 'AI lab', 'AI tools', 'big data', 'data lake', 'Jira'] };
    expect(of(r).items.map((x) => x.phrase)).toEqual(['AI phrase', 'shared', 'data phrase', 'shared', 'tools phrase', 'shared']);
    expect(of({ ...r, highlights, answers: { q8: ans('yes', 90) } }).byModel).toBe(false);
    expect(of({ answers: { q6: ans('yes', 80), q8: no } }).items[0]!.quality).toBe('pharma');
    expect(of({}, 'pmo', 'Head of AI').items[0]!.quality).toBe('AI');
    expect(of({ keywords: ['mentoring', 'mentoring teams'] }).items).toEqual([]); // any manager's
    expect(of({}, 'pmo', 'Mentoring Lead').items[0]!.quality).toBe('teams'); // the position is about it
    expect(of(r, 'standard').items).toEqual([]);
  });
});

describe('titleEditsFor (the job titles from the core of the position; the user\'s practice, 2026-12-08)', () => {
  // The rules are passed in: the tests must not depend on the editable rules/cv-tailoring.json.
  const rules = {
    summaryAnchors: { standard: '', pmo: '' },
    summaryClauses: {},
    renameTitles: { standard: 2 },
    aiTitleSuffixes: { standard: [', AI'] },
    deliveryTitle: { pmo: { index: 2, title: 'Senior Delivery Manager', when: '\\b(?:delivery|professional services)\\b' } },
    technicalTitles: {
      pmo: { titles: ['CTO', 'Senior Technical Program Manager'], delivery: 'Senior Technical Delivery Manager', when: '\\b(?:CTO|engineering|tech(?:nical)? lead)\\b' },
      standard: { titles: ['Senior Technical Program Manager', 'Senior Technical Program Manager'], when: '\\b(?:CTO|engineering|tech(?:nical)? lead)\\b' },
    },
  };
  const names = (p: string) => titleEditsFor('standard', p, false, rules).edits?.rename;
  it('Senior + the core; qualifiers, levels and what follows a dash, comma or bracket go (real positions)', () => {
    expect(names('Program Manager')).toEqual(['Senior Program Manager', 'Senior Program Manager']);
    expect(names('Technical Project Manager')).toEqual(['Senior Technical Project Manager', 'Senior Technical Project Manager']);
    expect(names('IT Project Manager')?.[0]).toBe('Senior IT Project Manager');
    expect(names('Senior Technical Delivery Manager')?.[0]).toBe('Senior Technical Delivery Manager');
    expect(names('Regional Project Manager')?.[0]).toBe('Senior Project Manager');
    expect(names('Clinical System Support Project Manager')?.[0]).toBe('Senior Project Manager');
    expect(names('LIMS Project Manager')?.[0]).toBe('Senior Project Manager');
    expect(names('Onboarding Project Manager')?.[0]).toBe('Senior Project Manager');
    expect(names('CI Digital Project Manager')?.[0]).toBe('Senior Project Manager');
    expect(names('Quality Integration Lead')?.[0]).toBe('Senior Integration Lead');
    expect(names('Technical Product Manager - Agentic AI Platform')?.[0]).toBe('Senior Technical Product Manager');
    expect(names('Technical Program Manager, AI & Digital Transformation')?.[0]).toBe('Senior Technical Program Manager');
    expect(names('Staff Technical Program Manager, Machine Learning')?.[0]).toBe('Senior Technical Program Manager');
    expect(names('Senior Project Manager with Data & BI experience')?.[0]).toBe('Senior Project Manager');
    expect(names('Senior Project Manager & Scrum Master')?.[0]).toBe('Senior Project Manager');
    expect(names('Project Manager for Technology, Claim and Stakeholder Management')?.[0]).toBe('Senior Project Manager');
    expect(names('Associate Delivery Manager (AI)')?.[0]).toBe('Senior Delivery Manager');
    expect(names('Program Delivery Coordinator')?.[0]).toBe('Senior Delivery Manager');
    expect(names('Project Coordinator')?.[0]).toBe('Senior Project Manager');
    expect(names('Scaled Programs Lead, SMB')?.[0]).toBe('Senior Program Lead');
    expect(names('Technical Account Manager')?.[0]).toBe('Senior Technical Account Manager');
    expect(names('Senior Release Manager')?.[0]).toBe('Senior Release Manager');
    expect(names('Lead Program Manager')?.[0]).toBe('Senior Program Manager');
    expect(names('Principal Project Manager')?.[0]).toBe('Senior Project Manager');
    expect(names('Delivery Lead / Scrum Master')?.[0]).toBe('Senior Delivery Lead');
    expect(names('Project Manager/Product Owner')?.[0]).toBe('Senior Project Manager');
    expect(names('Project & Program Manager')?.[0]).toBe('Senior Program Manager');
    expect(names('Research and Development Project Manager')?.[0]).toBe('Senior Project Manager');
    expect(names('Senior Programme Manager')?.[0]).toBe('Senior Program Manager');
    expect(names('Projects Lead')?.[0]).toBe('Senior Project Lead');
    expect(names('Project Manager Lead')?.[0]).toBe('Senior Project Manager');
    expect(names('(Senior) Project Manager')?.[0]).toBe('Senior Project Manager');
    expect(names('Constructor Manager')).toBeUndefined();
    expect(names('Project Manager: Payments')?.[0]).toBe('Senior Project Manager');
    expect(names('Tech Lead: Delivery Manager')?.[0]).toBe('Senior Technical Delivery Manager'); // a tech lead: technical
    expect(names('Squad Lead | Program Manager')?.[0]).toBe('Senior Program Manager');
  });
  it('AI only in the 1st title, and only when an AI word stands before the role word', () => {
    expect(names('AI Project Manager')).toEqual(['Senior AI Project Manager', 'Senior Project Manager']);
    expect(names('Agentic Value Delivery Lead')).toEqual(['Senior AI Delivery Lead', 'Senior Delivery Lead']);
    expect(names('AI/ML Project/Program Manager')).toEqual(['Senior AI Project Manager', 'Senior Program Manager']);
    expect(names('ML/AI Program Manager')?.[0]).toBe('Senior AI Program Manager');
    expect(names('Senior Product Manager Data Analytics & AI')).toEqual(['Senior Product Manager', 'Senior Product Manager']);
  });
  it('Project/Product/Program alternatives: Product goes, Project and Program split between the two titles', () => {
    expect(names('Technical Project/Product Manager')).toEqual(['Senior Technical Project Manager', 'Senior Technical Project Manager']);
    expect(names('Project/Program Manager')).toEqual(['Senior Project Manager', 'Senior Program Manager']);
    expect(names('Senior Program / Project Manager')).toEqual(['Senior Project Manager', 'Senior Program Manager']);
    expect(names('Product/Program Lead')).toEqual(['Senior Program Lead', 'Senior Program Lead']);
    expect(names('Product Manager')?.[0]).toBe('Senior Product Manager');
  });
  it('no core: the titles stay and the panel says why', () => {
    for (const p of ['AI Trainer', 'AI Engagement Lead', 'AI Innovation Lead', 'Transition Management Coordinator', 'AI Transformation Manager', 'Scrum Master', 'Senior Incident Problem Manager', 'Director, Project Management', 'Head of Customer Delivery']) {
      const r = titleEditsFor('standard', p, false, rules);
      expect(r.edits, p).toBeNull();
      expect(r.skipped).toContain(p);
    }
    // The AI suffixes still go on.
    expect(titleEditsFor('standard', 'AI Engagement Lead', true, rules).edits).toMatchObject({ suffixes: [', AI'], rename: [] });
  });
  it('PMO: only the 2nd title, to Senior Delivery Manager, when the position is about delivery', () => {
    expect(titleEditsFor('pmo', 'Director, Service Delivery', false, rules).edits?.rename).toEqual(['', 'Senior Delivery Manager']);
    expect(titleEditsFor('pmo', 'Head of Professional Services', false, rules).edits?.rename).toEqual(['', 'Senior Delivery Manager']);
    const pmo = titleEditsFor('pmo', 'Head of PMO', false, rules);
    expect(pmo.edits).toBeNull();
    expect(pmo.why.join(' ')).toContain('deliveryTitle');
  });
  it('PMO: CTO and Senior Technical Program Manager when the role is close to a CTO or an engineering manager; technical delivery when both', () => {
    for (const p of ['Engineering Manager', 'CTO'])
      expect(titleEditsFor('pmo', p, false, rules).edits?.rename).toEqual(['CTO', 'Senior Technical Program Manager']);
    expect(titleEditsFor('pmo', 'Head of Engineering Delivery', false, rules).edits?.rename).toEqual(['CTO', 'Senior Technical Delivery Manager']);
    // The published rules (not a .local copy): a technology or architect role is technical too (the user, 2026-12-08).
    const published = JSON.parse(fs.readFileSync(new URL('../../rules/cv-tailoring.json', import.meta.url), 'utf8'));
    for (const p of ['Director, Enterprise Architect - Technology Operations', 'Director of Emerging Technologies', 'Engineering Manager, Sales Platform'])
      expect(titleEditsFor('pmo', p, false, published).edits?.rename).toEqual(['CTO', 'Senior Technical Program Manager']);
    // The summary's first words too, only for a technical role and only in this resume.
    expect(titleEditsFor('pmo', 'Engineering Manager', false, published).summaryStart?.to).toBe('Manager with technical background and over');
    expect(titleEditsFor('pmo', 'Head of PMO', false, published).summaryStart).toBeUndefined();
    expect(titleEditsFor('standard', 'Engineering Manager', false, published).summaryStart).toBeUndefined();
    // A technology or architect role never when commercial (an engineering one with Sales in its area still is); Technology after a domain is the domain.
    for (const p of ['Director, Technology Partnerships', 'Head of Technology Sales', 'Technology Transfer Officer', 'Presales Solutions Architect', 'Head of Health Technology'])
      expect(titleEditsFor('pmo', p, false, published).edits?.rename).toBeUndefined();
    // Technology or architecture after the core, in brackets or after a dash or comma, is the area (the user, 2026-12-27).
    const std = (p: string) => titleEditsFor('standard', p, false, published).edits?.rename?.[0];
    for (const p of ['Project Manager (Change & Technology Governance)', 'Project Manager - Technology', 'Project Manager, Enterprise Architecture'])
      expect(std(p), p).toBe('Senior Project Manager');
    for (const p of ['Technology Project Manager', 'Technology - Project Manager', 'Engineering Project Manager', 'Project Manager (Engineering)'])
      expect(std(p), p).toBe('Senior Technical Project Manager');
    expect(std('Program Manager, Office of the Chief Technology Officer')).toBe('Senior Technical Program Manager');
    expect(titleEditsFor('standard', 'Project Manager - Health Technology', false, published).edits?.rename).toEqual(['Senior Project Manager', 'Senior Project Manager']);
  });
  it('standard: Senior Technical Program Manager for an engineering role without a core; with a core, Technical is added to it', () => {
    for (const p of ['Engineering Manager, Growth', 'Head of Product Engineering', 'AI & Automation Technical Lead'])
      expect(names(p)).toEqual(['Senior Technical Program Manager', 'Senior Technical Program Manager']);
    expect(names('Engineering Project Manager')).toEqual(['Senior Technical Project Manager', 'Senior Technical Project Manager']);
    expect(names('Software Engineering Delivery Manager')?.[0]).toBe('Senior Technical Delivery Manager');
    expect(names('AI Engineering Program Manager')).toEqual(['Senior AI Technical Program Manager', 'Senior Technical Program Manager']);
    expect(names('Engineering IT Project Manager')?.[0]).toBe('Senior IT Project Manager');
    expect(names('IT Engineering Project Manager')?.[0]).toBe('Senior IT Project Manager');
    // The reason goes next to a title the edit renames (changes.md), never as a claim in why.
    const r = titleEditsFor('standard', 'Engineering Project Manager', false, rules);
    expect(r.reason).toContain('technicalTitles');
    expect(r.why.join(' ')).not.toMatch(/renamed|переименованы/);
    expect(titleEditsFor('standard', 'Project Manager', false, rules).reason).not.toContain('technical');
  });
  it('a Tech, Technical or IT Manager without a family word is a Project one; Senior inside the position goes', () => {
    expect(names('Payment Tech Manager')?.[0]).toBe('Senior Tech Project Manager');
    expect(names('IT Manager')?.[0]).toBe('Senior IT Project Manager');
    expect(names('Global People Data & Tech Projects Senior Manager')?.[0]).toBe('Senior Tech Project Manager');
    expect(names('Sr. Program Manager')?.[0]).toBe('Senior Program Manager');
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
    putText(dir, `## Описание\n\n${Array.from({ length: 90 }, (_, i) => text + i).join(' ')}`);
    setSessionDoc(dir, 'meta.json', { status: 'ok', createdAt: id, url, sourceOf, company });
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
    putText(folder, '## Описание\n\nanother page');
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

  it("keep a list's address as the folder's link, but never find the folder by it", () => {
    const folder = ensure(save('L1', 'https://acme.com/careers')).app;
    expect(folder.urls).toEqual(['https://acme.com/careers']);
    expect(ensure(save('L2', 'https://acme.com/careers', undefined, 'Acme', 'B')).app.sessionIds).toEqual(['L2']);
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
    // One folder per template, the same file name in both (the user's layout).
    for (const t of ['PM', 'Director']) {
      fs.mkdirSync(path.join(masterCvDir, t), { recursive: true });
      const xml = `<w:document><w:body><w:p><w:r><w:t>Alex | ${t}</w:t></w:r></w:p></w:body></w:document>`;
      fs.writeFileSync(path.join(masterCvDir, t, 'CV_X.docx'), await new JSZip().file('word/document.xml', xml).generateAsync({ type: 'nodebuffer' }));
    }
  });
  afterEach(() => fs.rmSync(rootDir, { recursive: true }));
  /** Question 8 says PM. */
  const save = (id: string, position = 'Project Manager') => {
    const dir = path.join(rootDir, 'sessions', id);
    fs.mkdirSync(dir, { recursive: true });
    const answers = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`q${i + 1}`, i === 7 ? ans('yes', 85) : no]));
    const result = { vacancy: { company: 'Acme', title: 'PM', position }, answers, keywords: [], looking_for: '' };
    fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ result }));
    putText(dir, `## Описание\n\n${id}`);
    setSessionDoc(dir, 'meta.json', { status: 'ok', createdAt: id, url: 'https://jobs.lever.co/acme/1', company: 'Acme' });
    return dir;
  };
  const prepare = (sessionDir: string, template?: 'standard' | 'pmo') => prepareCv({ sessionDir, rootDir, masterCvDir, positionMinKeywords: 15, template });
  const read = (folder: string, f: string) => fs.readFileSync(path.join(folder, f), 'utf8');

  it('makes the first copy from the chosen template', async () => {
    const { folder, app } = await prepare(save('1'), 'pmo');
    expect(app).toMatchObject({ cvFile: 'CV_X.docx', masterFile: 'Director/CV_X.docx', chosenTemplate: 'pmo' });
    expect(read(folder, 'changes.md')).toContain('шаблон Dir, выбран вручную');
  });

  it('replaces an accepted copy, kept in old; asked twice, builds once; and back', async () => {
    const dir = save('1');
    const { folder } = await prepare(dir);
    expect(read(folder, 'changes.md')).toContain('шаблон PM, по ответу в пункте 10');
    setReady(folder, true);
    const { created, app } = await prepare(dir, 'pmo');
    expect([created, app.cvFile, app.masterFile, app.status, app.readyAt]).toEqual([true, 'CV_X.docx', 'Director/CV_X.docx', 'prepared', undefined]);
    expect(fs.readdirSync(path.join(folder, 'old')).sort()).toEqual(['CV_X 1.docx', 'changes 1.md']);
    expect((await prepare(dir, 'pmo')).created).toBe(false);
    expect((await prepare(dir)).file).toBe(path.join(folder, 'CV_X.docx'));
    expect((await prepare(dir, 'standard')).app.masterFile).toBe('PM/CV_X.docx');
  });

  it('the first copy of a vacancy that had only a linked letter: its folder, by the analysis it is made from', async () => {
    const { folder } = ensureApplication({ sessionDir: save('1'), rootDir, masterCvDir, noFolder: true });
    const newer = save('2', 'Delivery Manager');
    const good = fs.readFileSync(path.join(masterCvDir, 'PM', 'CV_X.docx'));
    fs.writeFileSync(path.join(masterCvDir, 'PM', 'CV_X.docx'), 'broken');
    await expect(prepare(newer)).rejects.toThrow();
    expect(readApplication(folder)).toMatchObject({ noFolder: true, cvFile: '' }); // as it was
    fs.writeFileSync(path.join(masterCvDir, 'PM', 'CV_X.docx'), good);
    const { app, ...r } = await prepare(newer);
    expect(r.folder).toBe(folder);
    expect(app).toMatchObject({ cvFile: 'CV_X.docx', cvSessionId: '2', position: 'Delivery Manager' });
    expect(app.noFolder).toBeUndefined();
  });

  it('the position the user edited on such a vacancy stays', async () => {
    const { folder } = ensureApplication({ sessionDir: save('1'), rootDir, masterCvDir, noFolder: true });
    expect(readApplication(folder)!.position).toBe('Project Manager'); // letters are told apart by it
    updateApplication(folder, (a) => void (a.position = 'Mine'));
    expect((await prepare(save('2', 'Delivery Manager'))).app.position).toBe('Mine');
  });

  it('the choice stays after a new analysis; an older panel switches with the newer analysis', async () => {
    const old = save('1');
    await prepare(old, 'pmo');
    const { folder, app } = await prepare(save('2', 'Delivery Manager'));
    expect(app).toMatchObject({ masterFile: 'Director/CV_X.docx', cvSessionId: '2', position: 'Delivery Manager' });
    expect((await prepare(old, 'standard')).app).toMatchObject({ masterFile: 'PM/CV_X.docx', cvSessionId: '2', position: 'Delivery Manager' });
    expect(vacancyText(folder)).toContain('2');
  });

  it('an older application names a bare file of the flat layout: its template by the name, today\'s master of it', async () => {
    expect(templateOfFile('CV_PMO_X.docx')).toBe('pmo');
    expect(templateOfFile('CV_X.docx')).toBe('standard');
    expect(templateOfFile('Director/CV_X.docx')).toBe('pmo');
    expect(templateOfFile('PM/CV_X_PMO_old.docx')).toBe('standard');
    expect(masterPath(masterCvDir, 'CV_PMO_X.docx')).toBe(path.join(masterCvDir, 'Director', 'CV_X.docx'));
    expect(masterPath(masterCvDir, 'PM/CV_X.docx')).toBe(path.join(masterCvDir, 'PM', 'CV_X.docx'));
  });

  it('changes nothing when there is no such template or the application is sent', async () => {
    const dir = save('1');
    const { folder } = await prepare(dir);
    fs.renameSync(path.join(masterCvDir, 'Director', 'CV_X.docx'), path.join(masterCvDir, 'Director', 'x.txt'));
    await expect(prepare(dir, 'pmo')).rejects.toThrow('шаблона Dir');
    fs.renameSync(path.join(masterCvDir, 'Director', 'x.txt'), path.join(masterCvDir, 'Director', 'CV_X.docx'));
    setMark(folder, { kind: 'applied', value: true, at: new Date().toISOString() });
    await expect(prepare(dir, 'pmo')).rejects.toThrow('отправлен');
    expect(readApplication(folder)).toMatchObject({ cvFile: 'CV_X.docx', masterFile: 'PM/CV_X.docx' });
    expect(fs.existsSync(path.join(folder, 'CV_X.docx'))).toBe(true);
  });

  it('a new application to a vacancy sent before: a folder of its own, the one sent stays as it was', async () => {
    const at = (id: string, url: string) => {
      const dir = save(id);
      setSessionDoc(dir, 'meta.json', { status: 'ok', createdAt: id, url, company: 'Acme', title: 'PM' });
      return dir;
    };
    const text = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
    const first = at('2026-11-27_151256_Acme_PM', 'https://jobs.lever.co/acme/1');
    putText(first, `## Описание\n\n${text}`);
    const sent = (await prepare(first)).folder;
    setReady(sent, true);
    setMark(sent, { kind: 'applied', value: true, at: '2026-11-27T15:14:29.976Z' });
    const before = fs.readFileSync(path.join(sent, 'CV_X.docx'));
    // Posted again: the same text at another address joins the application sent, whose copy is only shown.
    const reposted = at('2027-01-01_221514_Acme_PM', 'https://jobs.lever.co/acme/2');
    putText(reposted, `## Описание\n\n${text}`);
    const shown = await prepare(reposted);
    expect([shown.folder, shown.created]).toEqual([sent, false]);
    expect(shown.note).toContain('Отклик отправлен');
    const again = () => applyAgain({ sessionDir: reposted, rootDir });
    expect(again()).toBe(sent);
    expect(again()).toBeNull(); // a second click
    const { folder, created, app } = await prepare(reposted);
    expect([folder === sent, created, app.status, app.readyAt, app.sessionIds, app.urls]).toEqual([false, true, 'prepared', undefined, ['2027-01-01_221514_Acme_PM'], ['https://jobs.lever.co/acme/2']]);
    expect(readApplication(sent)).toMatchObject({ status: 'applied', appliedAt: '2026-11-27T15:14:29.976Z', sessionIds: ['2026-11-27_151256_Acme_PM'], urls: ['https://jobs.lever.co/acme/1'] });
    expect(fs.readFileSync(path.join(sent, 'CV_X.docx')).equals(before)).toBe(true);
    expect(fs.existsSync(path.join(sent, 'old'))).toBe(false);
    // Posted a third time, or the first address analysed again: the text finds the new one, the address its own.
    const third = at('2027-01-05_100000_Acme_PM', 'https://jobs.lever.co/acme/3');
    putText(third, `## Описание\n\n${text}`);
    expect(applicationOf(third, rootDir)?.folder).toBe(folder);
    expect(applicationOf(first, rootDir)?.folder).toBe(sent);
  });

  it('a new application at the same address: a later analysis of it goes there; none when nothing would stay with the one sent', async () => {
    const first = save('2026-11-27_151256_Acme_PM');
    const sent = (await prepare(first)).folder;
    setMark(sent, { kind: 'applied', value: true, at: '2026-11-27T15:14:29.976Z' });
    const start = (sessionDir: string) => applyAgain({ sessionDir, rootDir });
    expect(start(first)).toBeNull();
    const next = save('2027-01-01_221514_Acme_PM');
    await prepare(next);
    expect(start(next)).toBe(sent);
    const { folder } = await prepare(next);
    expect(applicationOf(save('2027-01-02_100000_Acme_PM'), rootDir)?.folder).toBe(folder);
    expect(readApplication(sent)!.urls).toHaveLength(1);
  });

  it('a new application: the original posting found for both ads, opened from it, is its own', async () => {
    const at = (id: string, url: string, more: object = {}) => {
      const dir = save(id);
      setSessionDoc(dir, 'meta.json', { status: 'ok', createdAt: id, url, company: 'Acme', title: 'PM', ...more });
      return dir;
    };
    const original = 'https://jobs.lever.co/acme/1';
    const first = at('2026-11-27_151256_Acme_PM', 'https://www.linkedin.com/jobs/view/1');
    setSessionDoc(first, 'source.json', { status: 'found', url: original, checkedAt: '' });
    const sent = (await prepare(first)).folder;
    setMark(sent, { kind: 'applied', value: true, at: '2026-11-27T15:14:29.976Z' });
    const next = at('2027-01-01_221514_Acme_PM', 'https://www.linkedin.com/jobs/view/2');
    setSessionDoc(next, 'source.json', { status: 'found', url: original, checkedAt: '' });
    updateApplication(sent, (a) => void a.sessionIds.push(path.basename(next))); // as its text joins it
    applyAgain({ sessionDir: next, rootDir });
    const { folder } = await prepare(next);
    expect(folder).not.toBe(sent);
    const [anew, old] = listApplications(rootDir);
    expect([addressElsewhere(anew!, original, [anew!, old!]), addressElsewhere(old!, original, [anew!, old!])]).toEqual([undefined, anew]); // by hand too
    const other = { ...old!, app: { ...old!.app, company: 'Beta' } };
    expect(addressElsewhere(anew!, original, [anew!, other])).toBe(other); // another company's vacancy
    const hidden = [anew!, old!].map((a) => ({ ...a, app: { ...a.app, company: 'Не указана' } }));
    expect(addressElsewhere(hidden[0]!, original, hidden)).toBeUndefined();
    expect(applicationOf(at('2027-01-01_222000_Acme_PM', original, { sourceOf: path.basename(next) }), rootDir)?.folder).toBe(folder);
  });

  it('a new application: the clean position in the header, what the user chose of the vacancy; the one sent keeps a link and no analysis of the new one', async () => {
    const first = save('2026-11-27_151256_Acme_PM');
    const sent = (await prepare(first)).folder;
    const next = save('2027-01-01_221514_Acme_PM', 'Engineering Manager, Error Tracking');
    setSessionDoc(next, 'meta.json', { status: 'ok', createdAt: '2', url: 'https://jobs.lever.co/acme/1', company: 'Acme', title: 'Engineering Manager, Error Tracking (Remote) - Lisbon' });
    updateApplication(sent, (a) => void Object.assign(a, {
      status: 'applied', appliedAt: '2026-11-27T15:14:29.976Z', manual: 'by-hand', sessionIds: ['by-hand', path.basename(next)], cvSessionId: path.basename(next),
      chosenTemplate: 'pmo', emailsRemoved: ['a@b.c'], telegram: { removed: ['x'], contacts: ['y'] },
    }));
    expect(applyAgain({ sessionDir: next, rootDir })).toBe(sent);
    expect(readApplication(sent)).toMatchObject({ urls: ['https://jobs.lever.co/acme/1'], sessionIds: ['by-hand'] });
    expect(readApplication(sent)!.cvSessionId).toBeUndefined();
    const { folder, app } = await prepare(next);
    expect(app).toMatchObject({ position: 'Engineering Manager, Error Tracking', masterFile: 'Director/CV_X.docx', emailsRemoved: ['a@b.c'], telegram: { removed: ['x'] } });
    expect(read(folder, 'changes.md')).toContain('Engineering Manager');
    expect(read(folder, 'changes.md')).not.toContain('Lisbon');
  });
});
