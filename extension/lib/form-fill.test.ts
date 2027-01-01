import { expect, it } from 'vitest';
import { notAnswered } from './form-fill.ts';
import type { Found, Picked } from './form-scan.ts';

it('takes the option the site chose for the gender or the race as no answer, never the user\'s', () => {
  // As applytojob.com has it: "Decline to answer" is selected in the page itself.
  const at = (defaultSelected: boolean, text = 'Decline to answer') => ({ multiple: false, selectedOptions: [{ defaultSelected, text }] }) as unknown as HTMLSelectElement;
  const found = (el: HTMLElement) => ({ field: { type: 'select' }, els: [el] }) as unknown as Found;
  const none: Picked = new Map();
  const el = at(true);
  expect(notAnswered(found(el), { about: 'demographic', answer: 'Male' }, none)).toBe(true);
  expect(notAnswered(found(el), { about: 'other', answer: 'Male' }, none)).toBe(false); // a country the site knows stays
  expect(notAnswered(found(at(false)), { about: 'demographic', answer: 'Male' }, none)).toBe(false);
  for (const x of ['I choose not to self-identify', 'Rather not say', "I don't wish to answer", 'Not disclosed', 'Prefiro não responder']) expect(notAnswered(found(at(true, x)), { about: 'demographic', answer: 'Male' }, none), x).toBe(true);
  expect(notAnswered(found(at(true, 'Asian')), { about: 'demographic', answer: 'Male' }, none)).toBe(false); // sent before, the page shown again
  expect(notAnswered(found(el), { about: 'demographic', answer: 'Male' }, new Map([[el, '0']]))).toBe(false); // the user chose it
});

it('the phone goes with its code: over the code the site chose, a number without it, a code alone', () => {
  const el = {} as HTMLElement;
  const over = (about: 'phone' | 'phone_code', has: string, answer: string, picked: Picked = new Map()) =>
    notAnswered({ field: { type: 'text', answer: has }, els: [el] } as unknown as Found, { about, answer }, picked);
  expect(over('phone', '912 345 678', '+351 912 345 678')).toBe(true);
  expect(over('phone', '+1', '+351 912 345 678')).toBe(true);
  expect(over('phone', '+351912345678', '+351 912 345 678')).toBe(false);
  expect(over('phone', '+44 7700 900123', '+351 912 345 678')).toBe(false); // another number: the user's
  expect(over('phone', '+351912345678', '912345678')).toBe(false); // whole already, beside a list of codes
  expect(over('phone_code', 'United States +1', 'Portugal +351')).toBe(true);
  expect(over('phone_code', 'Portugal +351', 'Portugal +351')).toBe(false);
  expect(over('phone_code', 'Spain +34', 'Portugal +351', new Map([[el, 'Spain +34']]))).toBe(false);
});
