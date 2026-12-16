import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { answerWord, answersFromList, cvTemplate, lineNumber, pickTemplate, resultSchema, templateOfFile, visibleQuestions } from './analysis.ts';
import { type UserConfig, config, configProblems, freeId, isConfig, lineIds, modelIds, newer, renderQuestionRules, setConfig } from './config.ts';
import { DEFAULT_CONFIG } from './default-config.ts';

const TEMPLATE = fs.readFileSync(path.join(import.meta.dirname, '..', 'rules', 'questions.md'), 'utf8');
afterEach(() => setConfig(DEFAULT_CONFIG));

describe('the first configuration (the questions of 2026-12-11)', () => {
  it('is whole, keeps the ids of old sessions, crypto and banking two lines', () => {
    expect(isConfig(DEFAULT_CONFIG)).toBe(true);
    expect(lineIds()).toEqual(['q1', 'q2', 'q3', 'qs', 'q4', 'q5', 'q6', 'q7_crypto', 'q7_banking', 'q8', 'q9', 'q10']);
    expect(modelIds()).toEqual(['q1', 'q2', 'q3', 'q3_pt', 'qs_stated', 'qs', 'qs_far', 'q4', 'q5', 'q6', 'q7_crypto', 'q7_banking', 'q8', 'q9', 'q10']);
    expect(lineNumber('q8')).toBe(10);
  });
  it('fills every place of rules/questions.md with each question\'s rule, in the order of its ids', () => {
    const text = renderQuestionRules(TEMPLATE);
    expect(text).not.toMatch(/\{\{\w+\}\}/);
    const at = modelIds().map((id) => text.indexOf(`\n- ${id} `));
    expect(at.every((i) => i > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(text).toContain(DEFAULT_CONFIG.score.slice(0, 200));
    expect(text).toContain('- qs_far Is the stated pay far below the minimum: the top of the range, converted as in qs,');
  });
});

describe('the master resumes', () => {
  const ans = (answer: string) => ({ answer, confidence: 90, justification: '', quotes: [] });
  const result = (q8?: string) => ({ vacancy: { title: '', company: '', location: '' }, answers: { q1: ans('yes'), ...(q8 && { q8: ans(q8) }) }, keywords: [], looking_for: '' }) as never;
  it('one: nothing asked, its line always it', () => {
    setConfig({ ...DEFAULT_CONFIG, templates: [{ id: 'cv', label: 'CV', folder: 'Main' }] });
    expect(modelIds()).not.toContain('q8');
    expect(lineIds()).toContain('q8');
    expect(renderQuestionRules(TEMPLATE)).not.toContain('Template:');
    expect(pickTemplate(result())).toBe('cv');
    const list = modelIds().map((id) => ({ id, answer: 'yes', confidence: 80, justification: 'j', quotes: [] }));
    const { result: r } = answersFromList({ vacancy: { title: '', company: '', location: '' }, answers: list, keywords: [], looking_for: '' } as never);
    expect(visibleQuestions(r)).toContain('q8');
    expect(answerWord('q8', r.answers.q8!)).toBe('CV');
  });
  it('three: answered with the template\'s id', () => {
    setConfig({ ...DEFAULT_CONFIG, templates: [...DEFAULT_CONFIG.templates, { id: 'ba', label: 'BA', folder: 'Analyst' }] });
    expect(renderQuestionRules(TEMPLATE)).toContain('Answer with the id of the template: standard (PM), pmo (Dir), ba (BA).');
    const schema = resultSchema() as { properties: { answers: { items: { properties: { answer: { enum: string[] } } } } } };
    expect(schema.properties.answers.items.properties.answer.enum).toEqual(['yes', 'no', 'standard', 'pmo', 'ba']);
    expect(cvTemplate(result('ba'))).toBe('ba');
    expect(answerWord('q8', ans('ba'))).toBe('BA');
    expect(templateOfFile('Analyst/CV.docx')).toBe('ba');
  });
  it('two, as before: yes the first, no the second; the folder says the template of a file', () => {
    expect(cvTemplate(result('no'))).toBe('pmo');
    expect(templateOfFile('Director/CV.docx')).toBe('pmo');
    expect(templateOfFile('CV_PMO.docx')).toBe('pmo');
  });
});

describe('another user\'s questions', () => {
  it('any number of filters and strengths, with their own ids', () => {
    const q = (id: string) => ({ id, short: { ru: id, en: id }, question: { ru: id, en: id }, rule: `rule of ${id}` });
    const mine: UserConfig = { ...DEFAULT_CONFIG, filters: [{ ...q('f1'), notMine: true }], strengths: [q('s1'), q('s2'), q('s3')] };
    setConfig(mine);
    expect(modelIds()).toEqual(['f1', 's1', 's2', 's3', 'q8', 'q9', 'q10']);
    const list = modelIds().map((id) => ({ id, answer: 'yes', confidence: 80, justification: 'j', quotes: [] }));
    const { result } = answersFromList({ vacancy: { title: '', company: '', location: '' }, answers: list, keywords: [], looking_for: '' } as never);
    expect(visibleQuestions(result)).toEqual(['f1', 's1', 's2', 's3', 'q8', 'q10']);
    expect(renderQuestionRules(TEMPLATE)).toContain('- s3 rule of s3');
    expect(config().filters).toHaveLength(1);
  });
  it('an answer is read by the configuration it was asked with (a handoff), not the one in effect', () => {
    const list = modelIds().map((id) => ({ id, answer: 'yes', confidence: 80, justification: 'j', quotes: [] }));
    const raw = { vacancy: { title: '', company: '', location: '' }, answers: list, keywords: [], looking_for: '' } as never;
    setConfig({ ...DEFAULT_CONFIG, strengths: [...DEFAULT_CONFIG.strengths, { id: 's9', short: { ru: 's', en: 's' }, question: { ru: 's', en: 's' }, rule: 'r' }] });
    expect(() => answersFromList(raw)).toThrow(/s9/);
    expect(answersFromList(raw, DEFAULT_CONFIG).result.answers.q4).toBeDefined();
  });
  it('the newer copy wins', () => {
    const later = { ...DEFAULT_CONFIG, changedAt: '2026-12-11T10:00:00Z' };
    expect(newer(DEFAULT_CONFIG, later)).toBe(later);
    expect(newer(later, DEFAULT_CONFIG)).toBe(later);
    expect(isConfig({ ...DEFAULT_CONFIG, templates: [] })).toBe(false);
  });
});

describe('an edited configuration', () => {
  it('the built-in one has no problems but its empty profile', () => {
    expect(configProblems({ ...DEFAULT_CONFIG, profile: 'p' })).toEqual([]);
    expect(configProblems(DEFAULT_CONFIG)).toHaveLength(1);
  });
  it('an id twice, a filter without a rule, two "not mine" are named, by their names', () => {
    const c = {
      ...DEFAULT_CONFIG, profile: 'p',
      strengths: [...DEFAULT_CONFIG.strengths, { ...DEFAULT_CONFIG.strengths[0]!, id: 'q1' }],
      filters: DEFAULT_CONFIG.filters.map((f, i) => (i === 1 ? { ...f, rule: ' ', notMine: true } : f)),
    };
    const found = configProblems(c);
    expect(found).toHaveLength(3);
    expect(found[0]).toContain(DEFAULT_CONFIG.filters[0]!.short.ru);
  });
  it('a new id is one no question has, nor had (made of the time)', () => {
    const a = freeId(DEFAULT_CONFIG, 's');
    expect(a).toMatch(/^s[a-z0-9]+$/);
    const b = freeId({ ...DEFAULT_CONFIG, strengths: [...DEFAULT_CONFIG.strengths, { ...DEFAULT_CONFIG.strengths[0]!, id: a }] }, 's');
    expect(b).not.toBe(a);
  });
  it('a filter with half a warning is no configuration', () => {
    expect(isConfig({ ...DEFAULT_CONFIG, filters: [{ ...DEFAULT_CONFIG.filters[0]!, warning: { id: 'x' } }] })).toBe(false);
  });
  it('keeps the sites\' rules learned with «Неверно»; a half rule is no configuration; the newer copy brings them', () => {
    const urlRules = [{ host: 'acme.com', first: 'team', kind: 'list' as const }, { host: 'z.com', first: '', kind: 'job' as const }, { host: 'jobs.x.com', kind: 'idParam' as const, param: 'vid' }, { host: 'y.com', kind: 'idPath' as const, part: 2 }];
    expect(isConfig({ ...DEFAULT_CONFIG, urlRules })).toBe(true);
    expect(isConfig({ ...DEFAULT_CONFIG, urlRules: [{ host: 'x.com', kind: 'idParam' }] })).toBe(false);
    expect(isConfig({ ...DEFAULT_CONFIG, urlRules: [{ host: 'x.com', kind: 'idPath', part: 0 }] })).toBe(false);
    expect(isConfig({ ...DEFAULT_CONFIG, urlRules: [{ host: 'x.com', kind: 'other' }] })).toBe(false);
    const later = { ...DEFAULT_CONFIG, urlRules, changedAt: '2099-01-01T00:00:00.000Z' };
    expect(newer(DEFAULT_CONFIG, later).urlRules).toEqual(urlRules);
  });
});
