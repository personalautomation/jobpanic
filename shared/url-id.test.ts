import { describe, expect, it } from 'vitest';
import { type UrlIdAnswer, ruleOf, urlIdPrompt, vacancyIdOf } from './url-id.ts';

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
  });
  it('gives the model only this page: its address and its text', () => {
    const { user } = urlIdPrompt('https://acme.com/x', 'the text', 'ru');
    expect(user).toContain('https://acme.com/x');
    expect(user).toContain('the text');
  });
});
