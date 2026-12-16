import { describe, expect, it } from 'vitest';
import { type UrlIdAnswer, ownKeyed, ruleOf, ruleProblem, urlIdPrompt, vacancyIdOf } from './url-id.ts';
import { namesOneJob } from './urls.ts';

const answer = (a: Partial<UrlIdAnswer>): UrlIdAnswer => ({
  one_vacancy: true, where: 'whole_path', param: '', part: 0, id: '', why: 'x', ...a,
});

describe('the vacancy id and «Неверно»', () => {
  it('shows the key without the scheme, none for a list', () => {
    expect(vacancyIdOf('https://acme.com/careers/project-manager?utm_source=x')).toBe('acme.com/careers/project-manager');
    expect(vacancyIdOf('https://acme.com/careers')).toBeNull();
  });
  it("turns the model's answer into a rule scoped by the code (the path, or the first part), or none when the default is right", () => {
    const url = 'https://www.acme.com/Vacancy?v=7';
    expect(ruleOf(answer({ where: 'param', param: 'v' }), url)).toEqual({ host: 'acme.com', first: 'vacancy', note: 'x', kind: 'idParam', param: 'v' });
    expect(ruleOf(answer({ where: 'path_part', part: 2 }), url)).toEqual({ host: 'acme.com', first: 'vacancy', note: 'x', kind: 'idPath', part: 2 });
    expect(ruleOf(answer({ one_vacancy: false, where: 'none' }), 'https://www.linkedin.com/feed/update/urn:li:activity:1/')).toBeNull();
    expect(ruleOf(answer({ one_vacancy: false, where: 'none' }), 'https://mail.google.com/mail/u/0/#inbox/18c2f0a1b2c3d4e5')).toBeNull();
    // A list or one vacancy: for the very path it was made on.
    expect(ruleOf(answer({ one_vacancy: false, where: 'none' }), 'https://acme.com/Careers/Engineering/')).toEqual({ host: 'acme.com', pathIs: '/careers/engineering', note: 'x', kind: 'list' });
    // None when the code already reads the address so (compared with the code, not the model's word).
    expect(ruleOf(answer({ where: 'whole_path' }), 'https://acme.com/vacancy/pm')).toBeNull();
    expect(ruleOf(answer({ where: 'param', param: 'jobId', id: '7' }), 'https://acme.com/job?jobId=7')).toBeNull();
    expect(ruleOf(answer({ one_vacancy: false, where: 'none' }), 'https://acme.com/careers')).toBeNull();
    expect(ownKeyed('https://mail.google.com/mail/u/0/#inbox/FMfcgzQXJWDsKxyz')).toBe(true);
    expect(ruleOf(answer({ where: 'param', param: '' }), url)).toBeNull();
    expect(ruleOf(answer({ where: 'whole_path' }), url)).toMatchObject({ kind: 'job', pathIs: '/vacancy' });
  });
  it('offers a rule only when it decides this very page as the model read it', () => {
    const url = 'https://www.acme.com/vacancy/apply?v=7';
    const ok = (a: Partial<UrlIdAnswer>) => ruleProblem(ruleOf(answer(a), url)!, answer(a), url);
    expect(ok({ where: 'param', param: 'v', id: '7' })).toBe('');
    expect(ok({ where: 'param', param: 'v', id: '8' })).not.toBe('');
    expect(ok({ where: 'param', param: 'other', id: '' })).not.toBe(''); // a parameter missing, an id empty
    expect(ok({ where: 'path_part', part: 4, id: '7' })).not.toBe('');
    expect(ok({ where: 'whole_path' })).toBe('');
    // The last part kept is the id: a title after it is not.
    const titled = 'https://acme.com/jobs/123/senior-pm';
    const path = (part: number) => ruleProblem(ruleOf(answer({ where: 'path_part', part, id: '123' }), titled)!, answer({ where: 'path_part', part, id: '123' }), titled);
    expect(path(2)).toBe('');
    expect(ruleOf(answer({ where: 'path_part', part: 3, id: '123' }), titled)).toBeNull(); // the code's key already
    expect(path(1)).not.toBe('');
    const slash = (id: string) => ruleProblem(ruleOf(answer({ where: 'path_part', part: 2, id }), titled)!, answer({ where: 'path_part', part: 2, id }), titled);
    expect(slash('123/')).toBe('');
    expect(slash('/')).not.toBe('');
    // None on a site of many companies (its first part may be a locale or a fixed word, not the company).
    for (const u of ['https://jobs.eu.lever.co/acme/0f8b1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d', 'https://ats.rippling.com/en-GB/acme/jobs/1', 'https://wd3.myworkdaysite.com/en-US/recruiting/acme/x', 'https://career5.successfactors.eu/career?company=acme'])
    {
      const a = answer(namesOneJob(u) ? { one_vacancy: false, where: 'none' } : { where: 'whole_path' });
      expect(ruleProblem(ruleOf(a, u)!, a, u)).not.toBe('');
    }
    // The company's own host on an ATS is its own site.
    const own = 'https://acme.bamboohr.com/careers/57';
    expect(ruleProblem(ruleOf(answer({ one_vacancy: false, where: 'none' }), own)!, answer({ one_vacancy: false, where: 'none' }), own)).toBe('');
  });
  it('gives the model only this page: its address and its text', () => {
    const { user } = urlIdPrompt('https://acme.com/x', 'the text', 'ru');
    expect(user).toContain('https://acme.com/x');
    expect(user).toContain('the text');
  });
});
