import { afterEach, describe, expect, it } from 'vitest';
import { addressOnly, collides, collisionRule, listRule, sameTitle, withCollision, withRule } from './collision.ts';
import { setConfig } from './config.ts';
import { DEFAULT_CONFIG } from './default-config.ts';
import { type UrlRule, canonicalUrl, namesOneJob } from './urls.ts';

const answer = (a: object) => async () => ({ one_vacancy: true, where: 'whole_path' as const, param: '', part: 0, id: '', why: 'w', costUsd: 0.01, ...a });

describe('a collision of ids', () => {
  afterEach(() => setConfig(DEFAULT_CONFIG));
  it('a match by the address alone, its text another, is no repeat where the key is not certain', () => {
    const byUrl = { sessionId: 's', createdAt: '', similarity: 0.3, sameUrl: true, same: true };
    expect(addressOnly(byUrl, 'https://acme.com/careers/view')).toBe(true);
    expect(addressOnly({ ...byUrl, similarity: 0.9 }, 'https://acme.com/careers/view')).toBe(false); // the same text: a repeat
    expect(addressOnly(byUrl, 'https://www.linkedin.com/jobs/view/4012345678')).toBe(false); // a certain key: a repeat
    expect(addressOnly(byUrl, 'https://hirify.me/jobs/1576149-project-manager-it')).toBe(false); // Hirify's own key too
  });
  it('after the analysis, is of another role by the two models\' titles, both known, on a site whose key is not certain', () => {
    const byUrl = { sessionId: 's', createdAt: '', similarity: 0.3, sameUrl: true, same: true };
    const at = 'https://acme.com/careers/view';
    expect(sameTitle('Senior Project Manager', 'Senior Project Manager (m/f/d) - Remote')).toBe(true);
    expect(sameTitle('Project Manager', 'Project Manager IT')).toBe(true);
    expect(sameTitle('Senior Project Manager', 'Project Manager IT')).toBe(false);
    expect(collides(byUrl, 'Data Engineer', 'Senior Project Manager', at)).toBe(true);
    expect(collides(byUrl, 'Project Manager', 'Project Manager', at)).toBe(false); // the same role: the rules decide, as before
    // An unknown title never makes one: the analysis joins the record.
    expect(collides(byUrl, '', 'Project Manager', at)).toBe(false);
    expect(collides(byUrl, 'Data Engineer', '', at)).toBe(false);
    expect(collides({ ...byUrl, similarity: 0.9 }, 'Data Engineer', 'PM', at)).toBe(false); // the same text
    expect(collides({ ...byUrl, sameUrl: false }, 'Data Engineer', 'PM', at)).toBe(false);
    // Where the key is certain: LinkedIn, Gmail, an ATS of many companies.
    for (const u of ['https://www.linkedin.com/jobs/view/4012345678', 'https://mail.google.com/mail/u/0/#inbox/18c2a1b3c4d5e6f7', 'https://jobs.lever.co/acme/x'])
      expect(collides(byUrl, 'Data Engineer', 'Senior Project Manager', u)).toBe(false);
  });
  it("gives the old record the model's rule when it tells the two apart; else makes the address a list", async () => {
    const old = { url: 'https://p.com/jobs/123?src=7', text: 'x' };
    expect(canonicalUrl(old.url)).toBe(canonicalUrl('https://p.com/jobs/123?src=8')); // src is dropped as a tracking name
    const { rule, costUsd } = await collisionRule(old, 'https://p.com/jobs/123?src=8', answer({ where: 'param', param: 'src', id: '7' }));
    expect(costUsd).toBe(0.01);
    expect(rule).toMatchObject({ host: 'p.com', first: 'jobs', kind: 'idParam', param: 'src', collision: { costUsd: 0.01 } });
    setConfig({ ...DEFAULT_CONFIG, urlRules: withRule([], rule as UrlRule) });
    expect(canonicalUrl(old.url)).not.toBe(canonicalUrl('https://p.com/jobs/123?src=8'));
    // A collision's id rule that finds no id here decides nothing: the page is not made a list (only the user's own would).
    expect(namesOneJob('https://p.com/jobs/456')).toBe(true);
    setConfig({ ...DEFAULT_CONFIG, urlRules: withRule([], { ...(rule as UrlRule), collision: undefined }) });
    expect(namesOneJob('https://p.com/jobs/456')).toBe(false);
    // The model reads it as one vacancy by its whole path: the address does not tell them apart, it joins nothing.
    expect((await collisionRule({ url: 'https://q.com/jobs/pm', text: 'x' }, 'https://q.com/jobs/pm', answer({ id: 'jobs/pm' }))).rule)
      .toMatchObject({ host: 'q.com', pathIs: '/jobs/pm', kind: 'list' });
  });
  it("makes the address a list when the model's rule gives both the same id (two roles never join); none over job parameters", async () => {
    const old = { url: 'https://p.com/jobs/123?src=7', text: 'x' };
    expect((await collisionRule(old, 'https://p.com/jobs/123?src=7&utm_source=x', answer({ where: 'param', param: 'src', id: '7' }))).rule)
      .toMatchObject({ host: 'p.com', pathIs: '/jobs/123', kind: 'list' });
    // ?id=5 is kept in the key: a list over /careers/view would take every job there.
    expect(listRule('https://acme.com/careers/view?id=5')).toBeNull();
    expect((await collisionRule({ url: 'https://acme.com/careers/view?id=5', text: 'x' }, 'https://acme.com/careers/view?id=5', answer({ id: 'careers/view' }))).rule).toBeNull();
    expect(listRule('https://acme.com/careers/pm')).toMatchObject({ host: 'acme.com', pathIs: '/careers/pm', kind: 'list' });
  });
  it('asks the model once a scope: a collision rule of this host and first part stops a second call', async () => {
    const first = await collisionRule({ url: 'https://p.com/jobs/123?src=7', text: 'x' }, 'https://p.com/jobs/123?src=8', answer({ where: 'param', param: 'src', id: '7' }));
    setConfig({ ...DEFAULT_CONFIG, urlRules: withRule([], first.rule as UrlRule) });
    let asked = 0;
    const ask = async () => (asked++, await answer({})());
    expect(await collisionRule({ url: 'https://p.com/jobs/9', text: 'x' }, 'https://p.com/jobs/9', ask)).toEqual({ rule: null, costUsd: null });
    expect(asked).toBe(0);
  });
  it("never replaces the user's own rule of that scope", () => {
    const mine: UrlRule = { host: 'q.com', pathIs: '/jobs/pm', kind: 'job' };
    expect(withCollision([mine], listRule('https://q.com/jobs/pm')!)).toBeNull();
    const byItself = { ...listRule('https://q.com/jobs/pm')!, note: 'old' };
    expect(withCollision([byItself], listRule('https://q.com/jobs/pm', 'new')!)).toMatchObject([{ note: 'new' }]);
  });
});
