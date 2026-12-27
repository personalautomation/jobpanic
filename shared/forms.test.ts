import { expect, it } from 'vitest';
import { type FormAnswer, type SeenField, isSavedForm, mergeFields, withKeys } from './forms.ts';

const seen = (key: string, answer: FormAnswer, more: Partial<SeenField> = {}): SeenField => ({
  key, section: '', question: key, type: 'text', required: false, attrs: {}, answer, changed: true, now: false, last: false, ...more,
});

it("tells the user's answers from the site's", () => {
  const first = mergeFields([], [seen('name', ''), seen('email', 'a@b.c'), seen('city', '')]);
  expect(first.map((f) => f.byUser)).toEqual([false, false, false]);
  const next = mergeFields(first, [seen('name', 'Ann', { now: true, last: true }), seen('email', 'a@b.c'), seen('city', 'Lisbon')]);
  expect(next.map((f) => [f.answer, f.byUser])).toEqual([['Ann', true], ['a@b.c', false], ['Lisbon', false]]);
  expect(next[0]).not.toHaveProperty('now');
});

it('keeps an earlier step, and what the site cleared, but not what the user cleared', () => {
  const step1 = mergeFields([], [seen('name', 'Ann'), seen('agree', true)]);
  const step2 = mergeFields(step1, [seen('salary', '1')]);
  expect(step2.map((f) => f.answer)).toEqual(['Ann', true, '1']);
  // The form is reset after it was sent: the user's last field too.
  expect(mergeFields(step2, [seen('name', ''), seen('agree', false), seen('salary', '', { last: true })]).map((f) => f.answer)).toEqual(['Ann', true, '1']);
  // Then they click into the empty field: it has not changed since.
  expect(mergeFields(step2, [seen('name', '', { now: true, changed: false })])[0]!.answer).toBe('Ann');
  expect(mergeFields(step2, [seen('name', '', { now: true }), seen('agree', false, { now: true })]).map((f) => f.answer)).toEqual(['', false, '1']);
});

it('keeps the name of a file, and the options seen while the list was open', () => {
  const file = (a: string[]) => seen('cv', a, { type: 'file', now: true });
  expect(mergeFields(mergeFields([], [file(['CV.docx'])]), [file([])])[0]!.answer).toEqual(['CV.docx']);
  const list = mergeFields([], [seen('country', '', { options: ['Portugal', 'Spain'] })]);
  expect(mergeFields(list, [seen('country', 'Spain', { last: true })])[0]).toMatchObject({ options: ['Portugal', 'Spain'], byUser: true });
});

it('numbers equal fields', () => {
  const f = { section: 'Work', question: 'Company', type: 'text' };
  expect(withKeys([f, f]).map((x) => x.key)).toEqual(['Work | Company | text', 'Work | Company | text #2']);
});

it('refuses a form whose id or pages could name another file', () => {
  const { changed, now, last, ...field } = seen('name', 'Ann');
  const record = { id: '12345678-abcd', startedAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', url: 'https://a.com', pageTitle: '', fields: [{ ...field, byUser: true }] };
  expect(isSavedForm({ record, pages: { 1: '<form>' } })).toBe(true);
  expect(isSavedForm({ record: { ...record, id: '../../../etc' }, pages: {} })).toBe(false);
  expect(isSavedForm({ record, pages: { '../x': '' } })).toBe(false);
  expect(isSavedForm({ record: { ...record, fields: [{}] }, pages: {} })).toBe(false);
  expect(isSavedForm(null)).toBe(false);
  expect(isSavedForm({ record, pages: {}, after: { '1-2': '<p>' }, network: [{ id: '1', at: '2026-12-01T10:00:00Z', url: 'https://x', method: 'GET', kind: 'ping' }] })).toBe(true);
  expect(isSavedForm({ record, pages: {}, network: [{ id: '1', url: 'https://x', method: 'GET', kind: 'ping' }] })).toBe(false);
  expect(isSavedForm({ record, pages: {}, after: { '../1': '<p>' } })).toBe(false);
});

it('keeps what JobPanic put in when the panel is opened again', () => {
  const field = { key: 'pay', section: '', question: 'Pay', type: 'text', required: false, attrs: {}, answer: '5000', changed: false, now: false, last: false };
  const first = mergeFields([], [{ ...field, filled: '5000' }]);
  expect(mergeFields(first, [{ ...field, answer: '6000', changed: true, now: true }])[0]).toMatchObject({ answer: '6000', filled: '5000', byUser: true });
});
