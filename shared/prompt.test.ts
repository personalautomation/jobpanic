import { describe, expect, it } from 'vitest';
import { systemBlocks } from './api.ts';
import { isHandoff } from './handoff.ts';
import { buildPromptFrom, RESUMES_FILE, type Rules } from './prompt.ts';

const rules: Rules = { 'profile.md': 'P', 'fit.md': 'F', 'questions.md': 'Q', 'ats-text.md': 'A' };
const page = { url: 'https://x/job', pageTitle: 'T', title: '', company: '', header: '', description: 'D', source: 'page' as const };

describe('the resumes in the prompt', () => {
  it('come first and are cached for an hour apart from the rules', () => {
    const { system } = buildPromptFrom({ ...rules, [RESUMES_FILE]: '<resume template="PM">CV</resume>' }, page, 'en');
    expect(system.startsWith('<candidate_resumes>')).toBe(true);
    const blocks = systemBlocks(system) as { text: string; cache_control: { ttl?: string } }[];
    expect(blocks.map((b) => b.cache_control.ttl)).toEqual(['1h', undefined]);
    expect(blocks[0]!.text).toContain('CV');
    expect(blocks[1]!.text).toContain('<candidate_profile>');
    expect(blocks.map((b) => b.text).join('')).toBe(system);
  });

  it('without them: one block, as before', () => {
    const { system } = buildPromptFrom(rules, page, 'en');
    expect(system.startsWith('You analyse')).toBe(true);
    expect(systemBlocks(system)).toHaveLength(1);
  });

  it('pass in a handoff, other names do not', () => {
    const h = { clientId: 'abcdefgh12', at: new Date().toISOString(), page, model: 'm', system: 's', user: 'u', raw: {} };
    expect(isHandoff({ ...h, rules: { ...rules, [RESUMES_FILE]: 'CV' } })).toBe(true);
    expect(isHandoff({ ...h, rules: { '../x.md': 'CV' } })).toBe(false);
  });
});
