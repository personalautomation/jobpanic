import { describe, expect, it } from 'vitest';
import { tooShort } from './match.ts';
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
