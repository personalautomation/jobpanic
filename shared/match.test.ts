import { describe, expect, it } from 'vitest';
import { matchAnalysed, pageKey, tooShort } from './match.ts';
import { leavingLinkedIn } from './urls.ts';
describe('tooShort: LinkedIn page before an external link', () => {
  it('names the Telegram link of lnkd.in instead of asking for a selection', () => {
    const text = 'LinkedIn\nThis link will take you to a page that’s not on LinkedIn\nhttps://t.me/nadzeya_recruiter\nLearn more';
    expect(tooShort({ source: 'page', description: text, url: 'https://lnkd.in/eQv2YwAQ' })).toContain('https://t.me/nadzeya_recruiter');
    expect(leavingLinkedIn('https://www.linkedin.com/safety/go?url=https%3A%2F%2Fexample.com%2Fjob', '')).toBe('https://example.com/job');
    expect(leavingLinkedIn('https://example.com/jobs/1', 'https://t.me/x')).toBeNull();
    expect(leavingLinkedIn('https://lnkd.in/abc', 'see https://www.linkedin.com, then https://t.me/x.')).toBe('https://t.me/x');
  });
});

describe('a short text of Hirify', () => {
  const text = 'Operations Director at CKBA. Remote (Europe or Asia-based preferred). $160k-200k. Apply';
  it('from its API is whole: analysed; the same text read from a tab may be a scrap', () => {
    expect(tooShort({ source: 'hirify', description: text })).toBeNull();
    expect(tooShort({ source: 'hirify', description: ' ' })).not.toBeNull();
    expect(tooShort({ source: 'page', description: text, url: 'https://hirify.me/jobs/1-a' })).not.toBeNull();
  });
  it('is found again by its address, never by its text', () => {
    const saved = { id: 's1', url: 'https://hirify.me/jobs/1-a', createdAt: '2026-12-24', description: text };
    expect(matchAnalysed([saved], { url: 'https://hirify.me/jobs/1-a', description: text })).toMatchObject([{ sameUrl: true, same: true }]);
    expect(matchAnalysed([saved], { url: 'https://hirify.me/jobs/2-b', description: text })).toEqual([]);
    // A fuller text of the same vacancy is analysed: the short one may have been a selection.
    expect(matchAnalysed([saved], { url: 'https://hirify.me/jobs/1-a', description: text.repeat(4) })).toEqual([]);
    expect(matchAnalysed([{ ...saved, url: 'https://acme.com/jobs/1' }], { url: 'https://acme.com/jobs/1', description: text })).toEqual([]);
  });
});

it('pageKey: a LinkedIn job is one by its id, whatever page shows it; selected text and other pages by address and text', () => {
  const list = { url: 'https://www.linkedin.com/jobs/search-results/?currentJobId=4012345678', description: 'a', source: 'linkedin' };
  expect(pageKey(list)).toEqual(pageKey({ url: 'https://www.linkedin.com/jobs/view/4012345678', description: 'b', source: 'linkedin' }));
  expect(pageKey({ ...list, source: 'selection' })).toEqual([list.url, 'a']);
  expect(pageKey({ url: 'https://a.com/jobs', description: 'x' })).not.toEqual(pageKey({ url: 'https://a.com/jobs', description: 'y' }));
});
