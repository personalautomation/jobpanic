import { expect, it } from 'vitest';
import { isAsText, letterPdf } from './form-letter.ts';

const width = (s: string) => s.length * 6;

it('makes a PDF whose table names where each object is, long lines wrapped', () => {
  const pdf = atob(letterPdf(`15+ years (PMP) – Sample’s lead\n\n- ${'word '.repeat(40)}`, width)!);
  const at = [...pdf.matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  expect(at).toHaveLength(5);
  at.forEach((n, i) => expect(pdf.slice(n).startsWith(`${i + 1} 0 obj`)).toBe(true));
  expect(pdf.slice(Number(/startxref\n(\d+)/.exec(pdf)![1])).startsWith('xref')).toBe(true);
  expect(pdf).toContain('(15+ years \\(PMP\\) \x96 Sample\x92s lead) Tj');
  const lines = [...pdf.matchAll(/^\((.*)\) Tj/gm)].map((m) => m[1]!);
  expect(lines.length).toBeGreaterThan(4);
  expect(lines.every((l) => width(l) <= 480)).toBe(true);
});

it('gives up on letters its font lacks', () => {
  expect(letterPdf('Здравствуйте', width)).toBeNull();
  expect(letterPdf('Škoda: re\u2011plan → done', width)).not.toBeNull();
});

it('knows the button that gives a text field, not the others beside it', () => {
  for (const x of ['Enter manually', 'Write it here instead', 'or enter manually', 'Paste', 'Type your cover letter here']) expect(isAsText(x)).toBe(true);
  for (const x of ['Attach', 'Dropbox', 'Paste resume', 'Submit', 'Enter', 'Write to us', 'Drop files here, paste or']) expect(isAsText(x), x).toBe(false);
});
