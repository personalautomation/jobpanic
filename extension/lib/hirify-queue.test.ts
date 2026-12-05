import { describe, expect, it } from 'vitest';
import { elsewhere, keptDecisions, readUpTo } from './hirify-queue.ts';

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

describe('keptDecisions', () => {
  it('keeps those of the items still queued, and gives one kept by the message alone to its first vacancy', () => {
    const list = [item(20, 'a'), item(20, 'b'), item(30)];
    expect(keptDecisions(list, { 20: 'no', '30:30-job': 'seen', '40:x': 'no' })).toEqual({ '20:a': 'no', '30:30-job': 'seen' });
  });
});

describe('elsewhere', () => {
  it('finds the vacancies decided outside the window by their Hirify page, not those decided in it', () => {
    const list = [item(10, '1526524-director-of-ai'), item(20, '1-other'), item(30, '2-third')];
    const pages = new Set(['https://hirify.me/jobs/1526524-director-of-ai', 'https://hirify.me/jobs/2-third']);
    expect(elsewhere(list, { '30:2-third': 'no' }, pages).map((i) => i.messageId)).toEqual([10]);
  });
});
