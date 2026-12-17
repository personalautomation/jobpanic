import { afterEach, describe, expect, it } from 'vitest';
import { collides, collisionRule, sameTitle, withRule } from './collision.ts';
import { setConfig } from './config.ts';
import { DEFAULT_CONFIG } from './default-config.ts';
import { canonicalUrl } from './urls.ts';

const answer = (a: object) => async () => ({ one_vacancy: true, where: 'whole_path' as const, param: '', part: 0, id: '', why: 'w', costUsd: 0.01, ...a });

describe('a collision of ids', () => {
  afterEach(() => setConfig(DEFAULT_CONFIG));
  it('is a repeat by its address alone, of another role (an unknown title: the text decides)', () => {
    const byUrl = { sessionId: 's', createdAt: '', similarity: 0.3, sameUrl: true, same: true };
    expect(sameTitle('Senior Project Manager', 'Senior Project Manager (m/f/d) - Remote')).toBe(true);
    expect(sameTitle('Project Manager', 'Project Manager IT')).toBe(true);
    expect(sameTitle('Senior Project Manager', 'Project Manager IT')).toBe(false);
    expect(collides(byUrl, 'Data Engineer', 'Senior Project Manager')).toBe(true);
    expect(collides(byUrl, 'Project Manager', 'Project Manager')).toBe(false); // the same role: the rules decide, as before
    expect(collides(byUrl, '', 'Project Manager')).toBe(true);
    expect(collides({ ...byUrl, similarity: 0.9 }, 'Data Engineer', 'PM')).toBe(false); // the same text
    expect(collides({ ...byUrl, sameUrl: false }, 'Data Engineer', 'PM')).toBe(false);
  });
  it("gives the old record the model's rule when it tells the two apart; else makes the address a list", async () => {
    const old = { url: 'https://p.com/jobs/123?src=7', text: 'x' };
    expect(canonicalUrl(old.url)).toBe(canonicalUrl('https://p.com/jobs/123?src=8')); // src is dropped as a tracking name
    const rule = await collisionRule(old, 'https://p.com/jobs/123?src=8', answer({ where: 'param', param: 'src', id: '7' }));
    expect(rule).toMatchObject({ host: 'p.com', first: 'jobs', kind: 'idParam', param: 'src', collision: { costUsd: 0.01 } });
    setConfig({ ...DEFAULT_CONFIG, urlRules: withRule([], rule!) });
    expect(canonicalUrl(old.url)).not.toBe(canonicalUrl('https://p.com/jobs/123?src=8'));
    // The model reads it as one vacancy by its whole path: the address does not tell them apart, it joins nothing.
    expect(await collisionRule({ url: 'https://q.com/jobs/pm', text: 'x' }, 'https://q.com/jobs/pm', answer({ id: 'jobs/pm' })))
      .toMatchObject({ host: 'q.com', pathIs: '/jobs/pm', kind: 'list' });
  });
  it('makes no rule on a site of many companies, nor asks', async () => {
    let asked = false;
    expect(await collisionRule({ url: 'https://jobs.lever.co/acme/x', text: '' }, 'https://jobs.lever.co/acme/x', async () => ((asked = true), await answer({})()))).toBeNull();
    expect(asked).toBe(false);
  });
});
