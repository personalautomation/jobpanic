import { expect, it } from 'vitest';
import { onSiteDefault } from './form-fill.ts';
import type { Found, Picked } from './form-scan.ts';

it('takes the option the site chose for the gender or the race as no answer, never the user\'s', () => {
  // As applytojob.com has it: "Decline to answer" is selected in the page itself.
  const at = (defaultSelected: boolean, text = 'Decline to answer') => ({ multiple: false, selectedOptions: [{ defaultSelected, text }] }) as unknown as HTMLSelectElement;
  const found = (el: HTMLElement) => ({ field: { type: 'select' }, els: [el] }) as unknown as Found;
  const none: Picked = new Map();
  const el = at(true);
  expect(onSiteDefault(found(el), 'demographic', none)).toBe(true);
  expect(onSiteDefault(found(el), 'other', none)).toBe(false); // a country the site knows stays
  expect(onSiteDefault(found(at(false)), 'demographic', none)).toBe(false);
  for (const x of ['I choose not to self-identify', 'Rather not say', "I don't wish to answer", 'Not disclosed', 'Prefiro não responder']) expect(onSiteDefault(found(at(true, x)), 'demographic', none), x).toBe(true);
  expect(onSiteDefault(found(at(true, 'Asian')), 'demographic', none)).toBe(false); // sent before, the page shown again
  expect(onSiteDefault(found(el), 'demographic', new Map([[el, '0']]))).toBe(false); // the user chose it
});
