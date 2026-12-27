import { beforeEach, expect, it, vi } from 'vitest';
import type { Feedback } from '../../shared/feedback.ts';
import { addFeedback, feedbackList, setMyScore } from './feedback.ts';

let stored: Record<string, unknown> = {};
beforeEach(() => {
  stored = {};
  vi.stubGlobal('browser', { storage: { local: { get: async (k: string) => ({ [k]: stored[k] }), set: async (v: object) => void Object.assign(stored, v) } } });
});

const item = (id: string, mine?: number): Feedback => ({ id, title: 'PM', field: 'score', label: 'Score', value: 78, mine, quote: '', comment: '', at: '2026-12-27T10:00:00Z' });

it('keeps one own score for a vacancy, apart from its disputes and other vacancies', async () => {
  await addFeedback(item('a'));
  await setMyScore('b', item('b', 20));
  await setMyScore('a', item('a', 50));
  await setMyScore('a', item('a', 0));
  expect((await feedbackList()).map((f) => [f.id, f.mine])).toEqual([['a', undefined], ['b', 20], ['a', 0]]);
  await setMyScore('a', undefined);
  expect((await feedbackList()).map((f) => [f.id, f.mine])).toEqual([['a', undefined], ['b', 20]]);
});
