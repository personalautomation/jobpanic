import { expect, test } from 'vitest';
import { textLinks } from './text-links.ts';

const links = (s: string) => textLinks(s, (p) => `https://phone/app${p}`);

test('addresses in a note become links, the text stays the same', () => {
  const note = 'Продолжение chrome-extension://abc/vacancy.html?id=2026-11-30_1158_X-AI\nи (https://a.com/b_(c)), https://d.com/?q=1.';
  expect(links(note).map((p) => p.text).join('')).toBe(note);
  expect(links(note).flatMap((p) => p.href ?? [])).toEqual(['https://phone/app/vacancy.html?id=2026-11-30_1158_X-AI', 'https://a.com/b_(c)', 'https://d.com/?q=1']);
});

test('no link without an address, nor to another kind of page', () => {
  expect(links('просто текст')).toEqual([{ text: 'просто текст' }]);
  expect(links('javascript:alert(1) chrome-extension://abc/other.html').some((p) => p.href)).toBe(false);
});
