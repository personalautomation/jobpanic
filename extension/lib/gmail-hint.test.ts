import { expect, it } from 'vitest';
import { gmailPlace, needsGmail } from '../../shared/gmail.ts';
import { companionError } from './companion.ts';

it('knows an unconnected Gmail within any text, and logs it as expected', () => {
  const text = `Ярлык не поставлен: Gmail не подключён: ${gmailPlace()}.`;
  expect(needsGmail(text)).toBe(true);
  expect(needsGmail('... : Settings → Access → Gmail.')).toBe(true);
  expect(needsGmail('Gmail 404: Not found')).toBe(false);
  expect(companionError('/mail/check', 500, { error: text })).toMatchObject({ message: text, expected: true });
  expect(companionError('/mail/check', 500, { error: 'x' })).not.toHaveProperty('expected');
});
