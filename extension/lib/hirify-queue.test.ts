import { describe, expect, it } from 'vitest';
import { decisionsOf, elsewhere, readUpTo, toKeep, undecided } from './hirify-queue.ts';

const at = '2026-12-05T10:00:00.000Z';
const item = (messageId: number, slug = `${messageId}-job`) => ({ messageId, slug, at, title: '' });

describe('readUpTo', () => {
  const items = [item(30), item(10), item(20)];
  it('marks nothing while the oldest is not decided', () => {
    expect(readUpTo(items, { '20:20-job': 'no', '30:30-job': 'later' })).toBe(0);
  });
  it('marks up to the last of the decided ones in a row, the oldest first', () => {
    expect(readUpTo(items, { '10:10-job': 'no', '20:20-job': 'revealed' })).toBe(20);
    expect(readUpTo(items, { '10:10-job': 'no', '30:30-job': 'later' })).toBe(10);
    expect(readUpTo(items, { '10:10-job': 'no', '20:20-job': 'no', '30:30-job': 'later' })).toBe(30);
  });
  it('passes those read already', () => {
    expect(readUpTo([{ ...item(10), read: true }, item(20), item(30)], { '20:20-job': 'no' })).toBe(20);
  });
  it('marks a message with several vacancies only once all of them are decided', () => {
    const list = [item(10), item(20, 'a'), item(20, 'b'), item(30)];
    expect(readUpTo(list, { '10:10-job': 'no', '20:a': 'no' })).toBe(10);
    expect(readUpTo(list, { '10:10-job': 'no', '20:a': 'no', '20:b': 'elsewhere' })).toBe(20);
  });
});

describe('decisionsOf', () => {
  const page = (slug: string) => `https://hirify.me/jobs/${slug}`;
  const none = { seen: {}, outcomes: {}, later: {}, revealed: new Set<string>(), gone: new Set<string>(), pages: new Set<string>() };
  it('reads each decision from the vacancy\'s attributes, not from a list of the window', () => {
    const list = [item(10, 'a'), item(20, 'b'), item(20, 'c'), item(30, 'd'), item(40, 'e'), item(50, 'f'), item(60, 'g'), item(70, 'h')];
    const d = decisionsOf(list, {
      seen: { '30:d': 'seen', '10:a': 'no' }, // an old build's "no" here counts for nothing: the outcome does
      outcomes: { [page('a')]: { kind: 'notMine', at }, [page('b')]: { kind: 'duplicate', at }, [page('h')]: { kind: 'offer', at } },
      later: { [page('c')]: { at, title: '', url: page('c') } },
      revealed: new Set(['40:e']),
      gone: new Set(['50:f']),
      pages: new Set([page('g')]),
    });
    expect(d).toEqual({ '10:a': 'no', '20:b': 'duplicate', '20:c': 'later', '30:d': 'seen', '40:e': 'revealed', '50:f': 'gone', '60:g': 'elsewhere', '70:h': 'elsewhere' });
  });
  it('an outcome taken away undecides it', () => {
    expect(decisionsOf([item(10, 'a')], none)).toEqual({});
  });
  it('keeps only "read" for the companion', () => {
    expect(toKeep({ '1:a': 'no', '2:b': 'seen', '3:c': 'later' })).toEqual({ '2:b': 'seen' });
  });
});

describe('elsewhere', () => {
  it('finds the vacancies decided outside the window by their Hirify page, not those decided in it', () => {
    const list = [item(10, '1526524-director-of-ai'), item(20, '1-other'), item(30, '2-third')];
    const pages = new Set(['https://hirify.me/jobs/1526524-director-of-ai', 'https://hirify.me/jobs/2-third']);
    expect(elsewhere(list, { '30:2-third': 'no' }, pages).map((i) => i.messageId)).toEqual([10]);
  });
});

it('undecided leaves out the decided and the messages read before the queue', () => {
  expect(undecided([item(1), { ...item(2), read: true }, item(3)], { [`3:3-job`]: 'no' }).map((i) => i.messageId)).toEqual([1]);
});

it('a message with several vacancies: each stays to decide until decided, the message is marked read only after the last', () => {
  const list = [item(20, 'a'), item(20, 'b'), item(20, 'c'), item(30)];
  const decided = { '20:a': 'no', '20:b': 'later' } as const;
  expect(undecided(list, decided).map((i) => i.slug)).toEqual(['c', '30-job']);
  expect(readUpTo(list, decided)).toBe(0);
  expect(readUpTo(list, { ...decided, '20:c': 'seen' })).toBe(20);
});
