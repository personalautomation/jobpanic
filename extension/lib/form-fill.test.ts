import { expect, it } from 'vitest';
import { isPhone, notAnswered, phoneFor } from './form-fill.ts';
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
  expect(over('phone_code', '+351', 'Portugal +351')).toBe(false); // worded otherwise
  expect(over('phone_code', 'Spain +34', 'Portugal +351', new Map([[el, 'Spain +34']]))).toBe(false);
});

it('a phone in a field with a limit: a local number that fits stays', () => {
  const el = { maxLength: 9 } as HTMLInputElement;
  const at = (max: number) => notAnswered({ field: { type: 'tel', answer: '912345678' }, els: [{ ...el, maxLength: max }] } as unknown as Found, { about: 'phone', answer: '+351 912 345 678' }, new Map());
  expect([at(9), at(13), at(-1)]).toEqual([false, true, true]);
});

it('a phone is known by its type or by the code it stands on', () => {
  const is = (type: string, answer: string) => isPhone({ type, answer });
  expect([is('tel', '912345678'), is('text', '912 345 678'), is('number', '912345678'), is('select', 'United States +1'), is('combobox', '(+351) Portugal'), is('text', '+1')]).toEqual([true, true, true, true, true, true]);
  expect([is('text', 'C++'), is('text', '+351 912 345 678'), is('tel', '+351 912 345 678'), is('select', 'Portugal'), is('text', '2027-01-01')]).toEqual([false, false, false, false, false]);
});

it('the phone is written as the field takes it', () => {
  const to = (text: string, maxLength = -1, type = 'text') => phoneFor({ maxLength, type } as unknown as Element, text);
  expect([to('+351 912 345 678'), to('+351 912 345 678', 13), to('+351 912 345 678', 12), to('+351 912 345 678', 9)]).toEqual(['+351 912 345 678', '+351912345678', '351912345678', null]);
  expect([to('912 345 678', 9), to('912 345 678', -1, 'number'), to('+351', 3), to('+351', -1, 'number')]).toEqual(['912345678', '912345678', '351', '351']);
});
