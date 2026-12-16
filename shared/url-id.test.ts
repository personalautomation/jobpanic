import { describe, expect, it } from 'vitest';
import { type UrlIdAnswer, ruleOf, ruleProblem, urlIdPrompt, vacancyIdOf } from './url-id.ts';

const answer = (a: Partial<UrlIdAnswer>): UrlIdAnswer => ({
  one_vacancy: true, where: 'whole_path', param: '', part: 0, id: '', rule_needed: true, why: 'x', ...a,
});

describe('the vacancy id and «Неверно»', () => {
  it('shows the key without the scheme, none for a list', () => {
    expect(vacancyIdOf('https://acme.com/careers/project-manager?utm_source=x')).toBe('acme.com/careers/project-manager');
    expect(vacancyIdOf('https://acme.com/careers')).toBeNull();
  });
  it("turns the model's answer into a rule scoped by the code (host and first path part), or none when the default is right", () => {
    const url = 'https://www.acme.com/Vacancy?vid=7';
    expect(ruleOf(answer({ where: 'param', param: 'vid' }), url)).toEqual({ host: 'acme.com', first: 'vacancy', note: 'x', kind: 'idParam', param: 'vid' });
    expect(ruleOf(answer({ where: 'path_part', part: 2 }), url)).toEqual({ host: 'acme.com', first: 'vacancy', note: 'x', kind: 'idPath', part: 2 });
    // On a site of many companies the first part is the company.
    expect(ruleOf(answer({ one_vacancy: false, where: 'none' }), 'https://jobs.eu.lever.co/acme/0f8b1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d')).toMatchObject({ host: 'jobs.eu.lever.co', first: 'acme' });
    expect(ruleOf(answer({ one_vacancy: false, where: 'none' }), 'https://www.linkedin.com/feed/update/urn:li:activity:1/')).toBeNull();
    expect(ruleOf(answer({ one_vacancy: false, where: 'none' }), url)).toMatchObject({ kind: 'list' });
    expect(ruleOf(answer({ rule_needed: false, where: 'param', param: 'vid' }), url)).toBeNull();
    expect(ruleOf(answer({ where: 'param', param: '' }), url)).toBeNull();
    expect(ruleOf(answer({ where: 'whole_path' }), url)).toMatchObject({ kind: 'job' });
  });
  it('offers a rule only when it decides this very page as the model read it', () => {
    const url = 'https://www.acme.com/vacancy/apply?vid=7';
    const ok = (a: Partial<UrlIdAnswer>) => ruleProblem(ruleOf(answer(a), url)!, answer(a), url);
    expect(ok({ where: 'param', param: 'vid', id: '7' })).toBe('');
    expect(ok({ where: 'param', param: 'vid', id: '8' })).not.toBe('');
    expect(ok({ where: 'param', param: 'other', id: '' })).not.toBe(''); // a parameter missing, an id empty
    expect(ok({ where: 'path_part', part: 4, id: '7' })).not.toBe('');
    expect(ok({ one_vacancy: false, where: 'none' })).toBe('');
  });
  it('gives the model only this page: its address and its text', () => {
    const { user } = urlIdPrompt('https://acme.com/x', 'the text', 'ru');
    expect(user).toContain('https://acme.com/x');
    expect(user).toContain('the text');
  });
});
