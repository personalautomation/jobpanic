import { describe, expect, it } from 'vitest';
import { hasWords } from './similarity.ts';

describe('hasWords', () => {
  it('finds every word in any order, case and accents ignored', () => {
    expect(hasWords('gestao SAO', 'Gestão de projetos', 'São Paulo')).toBe(true);
    expect(hasWords('Gestão', 'gestao')).toBe(true);
    expect(hasWords('gestao lisboa', 'Gestão de projetos')).toBe(false);
  });
  it('keeps й apart from и', () => expect(hasWords('мои', 'мой чат')).toBe(false));
  it('an empty query fits all', () => expect(hasWords('  ', undefined)).toBe(true));
});
