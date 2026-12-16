import { describe, expect, it } from 'vitest';
import { type UrlIdAnswer, ruleOf, ruleProblem, urlIdPrompt, vacancyIdOf } from './url-id.ts';

const answer = (a: Partial<UrlIdAnswer>): UrlIdAnswer => ({
  one_vacancy: true, where: 'whole_path', param: '', part: 0, id: '', rule_needed: true, path_pattern: '', why: 'x', ...a,
});

describe('the vacancy id and «Неверно»', () => {
  it('shows the key without the scheme, none for a list', () => {
    expect(vacancyIdOf('https://acme.com/careers/project-manager?utm_source=x')).toBe('acme.com/careers/project-manager');
    expect(vacancyIdOf('https://acme.com/careers')).toBeNull();
  });
  it('turns the model\'s answer into a rule for the site, or none when the default is right', () => {
    const url = 'https://www.acme.com/vacancy?vid=7';
    expect(ruleOf(answer({ where: 'param', param: 'vid', path_pattern: '^/vacancy$' }), url)).toEqual({ host: 'acme.com', path: '^/vacancy$', note: 'x', kind: 'idParam', param: 'vid' });
    expect(ruleOf(answer({ where: 'path_part', part: 2 }), url)).toEqual({ host: 'acme.com', note: 'x', kind: 'idPath', part: 2 });
    expect(ruleOf(answer({ one_vacancy: false, where: 'none' }), url)).toMatchObject({ kind: 'list' });
    expect(ruleOf(answer({ rule_needed: false, where: 'param', param: 'vid' }), url)).toBeNull();
    expect(ruleOf(answer({ where: 'param', param: '' }), url)).toBeNull();
    expect(ruleOf(answer({ where: 'whole_path' }), url)).toMatchObject({ kind: 'job' });
  });
  it('offers a rule only when it decides this very page as the model read it', () => {
    const url = 'https://www.acme.com/vacancy/apply?vid=7';
    const ok = (a: Partial<UrlIdAnswer>) => ruleProblem(ruleOf(answer(a), url)!, answer(a), url);
    expect(ok({ where: 'param', param: 'vid', id: '7', path_pattern: '^/vacancy$' })).toBe('');
    expect(ok({ where: 'param', param: 'vid', id: '7', path_pattern: '^/vacancy/apply$' })).not.toBe(''); // the form's ending is cut
    expect(ok({ where: 'param', param: 'vid', id: '8' })).not.toBe('');
    expect(ok({ where: 'param', param: 'vid', id: '7', path_pattern: '(' })).not.toBe('');
    expect(ok({ where: 'path_part', part: 4, id: '7' })).not.toBe('');
    // A site of many companies: the rule must name this company's part.
    const lever = 'https://jobs.lever.co/acme/0f8b1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d';
    const list = answer({ one_vacancy: false, where: 'none' });
    expect(ruleProblem({ ...ruleOf(list, lever)!, path: '^/[^/]+/[^/]+$' }, list, lever)).not.toBe('');
    expect(ruleProblem({ ...ruleOf(list, lever)!, path: '^/acme/' }, list, lever)).toBe('');
  });
  it('gives the model only this page: its address and its text', () => {
    const { user } = urlIdPrompt('https://acme.com/x', 'the text', 'ru');
    expect(user).toContain('https://acme.com/x');
    expect(user).toContain('the text');
  });
});
