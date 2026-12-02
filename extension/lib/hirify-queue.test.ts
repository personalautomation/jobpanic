import { describe, expect, it } from 'vitest';
import { readUpTo } from './hirify-queue.ts';

describe('readUpTo', () => {
  const items = [{ messageId: 30 }, { messageId: 10 }, { messageId: 20 }];
  it('marks nothing while the oldest is not decided', () => {
    expect(readUpTo(items, { 20: 'no', 30: 'later' })).toBe(0);
  });
  it('marks up to the last of the decided ones in a row, the oldest first', () => {
    expect(readUpTo(items, { 10: 'no', 20: 'revealed' })).toBe(20);
    expect(readUpTo(items, { 10: 'no', 30: 'later' })).toBe(10);
    expect(readUpTo(items, { 10: 'no', 20: 'no', 30: 'later' })).toBe(30);
  });
  it('passes those read already', () => {
    expect(readUpTo([{ messageId: 10, read: true }, { messageId: 20 }, { messageId: 30 }], { 20: 'no' })).toBe(20);
  });
});
