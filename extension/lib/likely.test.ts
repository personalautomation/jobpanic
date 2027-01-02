import { expect, it } from 'vitest';
import type { AnalyzeResponse, Application } from './companion.ts';
import type { Vacancy } from './dashboard.ts';
import { canLinkToSent, likelyAction } from './likely.ts';

const yes = { answer: 'yes', confidence: 90, justification: '' };
const answers = (no?: string) => Object.fromEntries(['q1', 'q2', 'q3'].map((q) => [q, q === no ? { ...yes, answer: 'no' } : yes]));
const d = (o: { no?: string; cached?: boolean; sameUrl?: boolean } = {}) =>
  ({ sessionId: 's1', result: { answers: answers(o.no) }, cached: !!o.cached, cachedBy: o.cached ? { sameUrl: !!o.sameUrl, similarity: 90 } : undefined, previous: { matches: [] } }) as unknown as AnalyzeResponse;
const v = (o: Partial<Vacancy>) => ({ sent: false, ...o }) as Vacancy;

it('suggests the outcome it has, then Дубль when sent or analysed before, Не моё on a failed filter, else applying', () => {
  expect(likelyAction(d({ cached: true, sameUrl: true }), v({ outcome: 'notMine' }), null)).toBe('notMine');
  expect(likelyAction(d(), v({ outcome: 'duplicate' }), null)).toBe('duplicate');
  expect(likelyAction(d(), v({ outcome: 'gone' }), null)).toBe('gone');
  expect(likelyAction(d(), v({ outcome: 'rejected' }), null)).toBeNull();
  // Sent over a month ago and never answered: still sent before.
  expect(likelyAction(d(), v({ resolution: 'silent', sent: true }), null)).toBe('duplicate');
  expect(likelyAction(d({ cached: true, sameUrl: true }), v({ resolution: 'silent', sent: true }), null)).toBe('next');
  expect(likelyAction(d({ no: 'q2', cached: true }), v({ sent: true }), null)).toBe('duplicate');
  expect(likelyAction(d({ cached: true }), null, { status: 'applied' } as Application)).toBe('duplicate');
  // Sent since it was shown (back in the Hirify window after applying): no duplicate; sent before it was shown, also to a fresh
  // analysis (Hirify bringing back a vacancy sent elsewhere): Дубль (2026-12-08).
  const shown = '2026-12-08T10:00:00.000Z';
  expect(likelyAction(d({ no: 'q2' }), v({ sent: true, appliedAt: '2026-12-08T10:05:00.000Z' }), null, shown)).toBe('next');
  expect(likelyAction(d(), null, { status: 'applied', appliedAt: '2026-12-08T10:05:00.000Z' } as Application, shown)).toBe('next');
  expect(likelyAction(d(), v({ sent: true, appliedAt: '2026-12-01T10:00:00.000Z' }), null, shown)).toBe('duplicate');
  expect(likelyAction(d(), null, { status: 'applied' } as Application, shown)).toBe('duplicate');
  // Sent again since it was shown: the later time of the row and the application counts, whichever has it.
  const before = { status: 'applied', appliedAt: '2026-12-01T10:00:00.000Z' } as Application;
  expect(likelyAction(d(), v({ sent: true, appliedAt: '2026-12-08T10:05:00.000Z' }), before, shown)).toBe('next');
  expect(likelyAction(d(), v({ sent: true, appliedAt: '2026-12-01T10:00:00.000Z' }), { ...before, appliedAt: '2026-12-08T10:05:00.000Z' }, shown)).toBe('next');
  // A repeat of this very page, never applied to: as a fresh analysis (the user, 2026-12-09); from another page: "Дубль".
  expect(likelyAction(d({ no: 'q2', cached: true, sameUrl: true }), undefined, null)).toBe('notMine');
  expect(likelyAction(d({ cached: true, sameUrl: true }), v({}), null)).toBe('apply');
  expect(likelyAction(d({ no: 'q2', cached: true, sameUrl: false }), undefined, null)).toBe('duplicate');
  expect(likelyAction(d({ no: 'q2' }), undefined, null)).toBe('notMine');
  expect(likelyAction(d({ cached: true }), null, null)).toBe('duplicate');
  expect(likelyAction(d(), null, null)).toBe('apply');
  // In work, not sent: a repeat of it is no duplicate (2026-12-08).
  expect(likelyAction(d({ cached: true, sameUrl: true }), v({}), { status: 'prepared' } as Application)).toBe('apply');
  expect(likelyAction(d({ no: 'q2', cached: true, sameUrl: true }), v({}), { status: 'prepared' } as Application)).toBe('notMine');
  // This very page applied to: no duplicate; another page of a vacancy sent (found by its text): Дубль.
  expect(likelyAction(d({ cached: true, sameUrl: true }), v({ sent: true }), null)).toBe('next');
  expect(likelyAction(d({ cached: true, sameUrl: false }), v({ sent: true }), null)).toBe('duplicate');
  // In Hirify's archive: Снята over any suggestion unless sent (2026-12-08).
  expect(likelyAction(d({ cached: true }), null, null, '', true)).toBe('gone');
  expect(likelyAction(d({ no: 'q2' }), null, null, '', true)).toBe('gone');
  expect(likelyAction(d({ cached: true, sameUrl: false }), v({ sent: true }), null, '', true)).toBe('duplicate');
  expect(likelyAction(d(), v({ outcome: 'offer' }), null, '', true)).toBeNull();
  expect(likelyAction(d(), v({ sent: true, appliedAt: '2026-12-08T10:05:00.000Z' }), null, '2026-12-08T10:00:00.000Z', true)).toBe('next');
  expect(likelyAction(d({ cached: true, sameUrl: true }), v({}), { status: 'prepared' } as Application, '', true)).toBe('gone');
});

it('offers «Дубль» of a vacancy sent only on another page of it, until that page is one of its addresses', () => {
  const page = 'https://www.linkedin.com/jobs/view/4506141839/?trackingId=x';
  const app = (o: Partial<Application> = {}) => ({ status: 'applied', urls: ['https://ats.rippling.com/acme/jobs/1'], ...o }) as Application;
  const repeat = d({ cached: true, sameUrl: false });
  expect(canLinkToSent(repeat, app(), page)).toBe(true);
  expect(canLinkToSent(repeat, app({ urls: ['https://www.linkedin.com/jobs/view/4506141839/'] }), page)).toBe(false);
  expect(canLinkToSent(repeat, app({ status: 'prepared' }), page)).toBe(false);
  expect(canLinkToSent(repeat, null, page)).toBe(false);
  expect(canLinkToSent(d({ cached: true, sameUrl: true }), app(), page)).toBe(false);
  expect(canLinkToSent(d(), app(), page)).toBe(false);
});
