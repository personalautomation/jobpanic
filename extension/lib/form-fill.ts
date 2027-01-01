// Fills a form in with the answers prepared ahead (shared/form-prep.ts), in the page, while the panel is open: only
// required fields and those always filled in (`always` in form-recorder.ts) that are empty (another optional one on its button: form-offer.ts), each once, and marks each one: green sure, yellow unsure, red not known (the user's decision,
// 2026-12-15). Presses no button of the form but the cover letter's "Enter manually" (form-letter.ts): sending is the user's. Runs inside the recorder (form-recorder.ts).
import { type FormAnswer, sameAnswer } from '../../shared/forms.ts';
import { type Confidence, type PreparedField, pickOption } from '../../shared/form-prep.ts';
import { closeList, openList } from './form-lists.ts';
import { type Found, type Picked, optionText, ownOptions, squeeze } from './form-scan.ts';

export const COLORS: Record<Confidence, string> = { sure: '#2e9e44', unsure: '#e69500', unknown: '#d33' };
const MARK = 'data-jobpanic-fill';
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const visible = (el: Element) => el.getClientRects().length > 0;

/** As a person types it: the native setter (React keeps its own copy of the value), then the events a page listens to. */
function setValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  // Composed, as a person's: a list around the field's shadow root searches by it (SmartRecruiters).
  el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function press(el: Element) {
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true }));
  (el as HTMLElement).click();
}

/** A list that opens: typed into (or opened), then the option that matches is picked. */
async function pickFromList(el: HTMLElement, text: string, picked: Picked): Promise<boolean> {
  if (el instanceof HTMLInputElement) {
    el.focus();
    setValue(el, text);
    openList(el); // some open for a key only, not for what is typed (Greenhouse)
  } else press(el);
  for (let i = 0; i < 16; i++) {
    await sleep(250);
    // The list's own search did not find it by this text: looked for among all of its options.
    if (i === 12 && el instanceof HTMLInputElement) {
      setValue(el, '');
      openList(el);
    }
    const own = ownOptions(el).filter(visible);
    const options = own.length ? own : [...document.querySelectorAll('[role="option"]')].filter(visible);
    const hit = pickOption(options.map(optionText), text);
    const option = hit !== undefined ? options.find((o) => optionText(o) === hit) : undefined;
    if (option) {
      press(option);
      picked.set(el, hit!);
      return true;
    }
  }
  // Nothing to pick: what was typed must not stay as if it were an answer.
  if (el instanceof HTMLInputElement) setValue(el, '');
  closeList(el);
  return false;
}

/**
 * Chrome's autofill put another e-mail over the prepared one (or before it): ours goes back (the user's decision,
 * 2026-12-24: applications go from one address). One the user typed is theirs.
 */
export function keepEmail({ els }: Found, answer: FormAnswer | null): boolean {
  const el = els[0];
  if (!(el instanceof HTMLInputElement) || typeof answer !== 'string' || !/^\S+@\S+$/.test(answer)) return false;
  if (el.value === answer || !el.value.includes('@') || !el.matches(':autofill')) return false;
  setValue(el, answer);
  return true;
}

const DECLINES = /declin|prefer not|rather not|undisclosed|(?:not|n['’]t) (?:wish|want|say|specified|disclosed?|to (?:say|answer|disclose|specify|(?:self[- ]?)?identify))|prefiro não|не (?:хочу|желаю|указан)/i;

const digits = (x: unknown) => String(x ?? '').replace(/\D/g, '');
/** The phone or its code as the field takes it: as it is, without spaces, or in digits alone (type number, a limit of characters); null: it does not fit (a field for a local number). */
export function phoneFor(el: Element, text: string): string | null {
  const { maxLength: max, type } = el as HTMLInputElement;
  const fits = (x: string) => !(max > 0 && x.length > max) && !(type === 'number' && /\D/.test(x));
  return [text, text.replace(/[^\d+]/g, ''), digits(text)].find((x) => x && fits(x)) ?? null;
}
/** A phone without its country code, or only a code: ✍ asks about it also when the site or Chrome has put it in. */
export const isPhone = (f: { type: string; answer: FormAnswer }): boolean => {
  const has = String(f.answer);
  return /^[^\d+]*\+\d{1,4}\)?[^\d]*$/.test(has) || (/^(?:tel|text|number)$/.test(f.type) && /^[\d\s().-]+$/.test(has) && digits(has).length >= 9);
};

/**
 * What stands in the field is no answer of the user's, ours goes over it:
 * - a list of the gender, race and the like on the option the site itself chose ("Decline to answer", applytojob.com):
 *   another option the page came with may be the user's own, saved or sent before;
 * - the code of the phone the site chose (+1, or by the visitor's country), unless the user picked it here;
 * - a phone without its country code (Chrome's autofill), or only a code the site began it with (the user's request, 2027-01-01).
 */
export function notAnswered({ field, els }: Found, { about, answer }: Pick<PreparedField, 'about' | 'answer'>, picked: Picked): boolean {
  const el = els[0] as HTMLSelectElement;
  if (picked.has(el)) return false;
  if (about === 'demographic') return field.type === 'select' && !el.multiple && !!el.selectedOptions[0]?.defaultSelected && DECLINES.test(el.selectedOptions[0].text);
  if (answer === null) return false;
  // By the digits: "+351" is "Portugal +351".
  if (about === 'phone_code') return digits(field.answer) && digits(answer) ? digits(field.answer) !== digits(answer) : !sameAnswer(field.answer, answer);
  const has = digits(field.answer);
  return about === 'phone' && phoneFor(el, String(answer)) !== null && (has.length <= 4 || (has !== digits(answer) && digits(answer).endsWith(has)));
}

/** Puts the answer into the field; false when the page did not take it. */
export async function fillField({ field, els }: Found, answer: FormAnswer, picked: Picked): Promise<boolean> {
  const el = els[0]!;
  const text = Array.isArray(answer) ? answer.join(', ') : String(answer);
  const options = field.options ?? [];
  const choose = (list: HTMLElement[], wanted: string[]) => {
    let all = true;
    for (const w of wanted) {
      const i = options.indexOf(w);
      const target = list[i];
      if (!target) all = false;
      else if (!(target instanceof HTMLInputElement ? target.checked : target.getAttribute('aria-checked') === 'true')) press(target.shadowRoot?.querySelector('label') ?? target); // inside a component, as a person: it goes out through both
    }
    return all;
  };
  switch (field.type) {
    case 'file':
      return false;
    case 'checkbox': {
      const on = el instanceof HTMLInputElement ? el.checked : el.getAttribute('aria-checked') === 'true';
      if (on !== (answer === true)) press(el);
      return true;
    }
    case 'radio':
      return choose(els, [text]);
    case 'checkboxes':
      return choose(els, Array.isArray(answer) ? answer : [text]);
    case 'buttons': {
      const i = options.indexOf(text);
      const button = els[i + 1];
      if (i < 0 || !button) return false;
      press(button);
      picked.set(el, text);
      return true;
    }
    case 'select': {
      const s = el as HTMLSelectElement;
      const o = [...s.options].find((x) => squeeze(x.text) === text);
      if (!o) return false;
      picked.set(s, text); // chosen, also when it is the first one
      setValue(s, o.value);
      return true;
    }
    case 'range': {
      // The browser would take a text for its middle, and a number off its scale for its end.
      const s = el as HTMLInputElement;
      const plain = text.replace(/(?<=\d)[.,'’\s](?=\d{3}(?!\d))/g, ''); // "60 000" is 60000
      const n = Number(/^\D*(\d+(?:\.\d+)?)(?!\s*[kк](?!\p{L}))\D*$/iu.exec(plain)?.[1]); // one number, not "60k" or "3,5"
      if (!(n >= Number(s.min || 0) && n <= Number(s.max || 100))) return false;
      picked.set(s, text);
      setValue(s, String(n));
      return Number(s.value) === n; // rounded to its step: for the user to check
    }
    case 'combobox':
      return pickFromList(el, text, picked);
    case 'editor':
      el.focus();
      el.innerText = text;
      el.dispatchEvent(new InputEvent('input', { bubbles: true }));
      return true;
    default:
      if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return false;
      setValue(el, text);
      return el.value.trim() !== ''; // a site may format it ("+351 931 …")
  }
}

/** A file (the resume, the cover letter) into a file field, as if dropped by the user (a site may read and clear it at once: no check after). */
export function attachFile({ els }: Found, file: { name: string; data: string }, picked: Picked): void {
  const el = els[0] as HTMLInputElement;
  const bytes = Uint8Array.from(atob(file.data), (ch) => ch.charCodeAt(0));
  const dt = new DataTransfer();
  dt.items.add(new File([bytes], file.name, { type: /\.txt$/.test(file.name) ? 'text/plain' : 'application/pdf' }));
  el.files = dt.files;
  picked.set(el, [file.name]);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

/** What a mark replaced, to put back when the mark goes. */
const before = new Map<HTMLElement, { outline: string; offset: string; title: string | null }>();

/** The element that carries a field's mark. */
export const markedEl = ({ box, els }: Found) => (box instanceof HTMLElement ? box : els[0]!) as HTMLElement;

export function markField(f: Found, confidence: Confidence, why: string): void {
  const el = markedEl(f);
  if (!before.has(el)) before.set(el, { outline: el.style.outline, offset: el.style.outlineOffset, title: el.getAttribute('title') });
  el.style.outline = `3px solid ${COLORS[confidence]}`;
  el.style.outlineOffset = '2px';
  el.setAttribute(MARK, confidence);
  if (why && before.get(el)!.title === null) el.setAttribute('title', `JobPanic: ${why}`);
}

export function unmark(el: HTMLElement) {
  const was = before.get(el);
  if (!was) return;
  el.style.outline = was.outline;
  el.style.outlineOffset = was.offset;
  el.removeAttribute(MARK);
  if (was.title === null) el.removeAttribute('title');
  else el.setAttribute('title', was.title);
  before.delete(el);
}

/** The user changed a marked field: it is theirs now, the mark goes. */
export function onUserChange(path: EventTarget[]): void {
  const marked = path.find((n): n is HTMLElement => n instanceof HTMLElement && before.has(n));
  if (marked) unmark(marked);
}

/** The panel closed, or the form was sent or refused: every mark goes. */
export const unmarkAll = () => [...before.keys()].forEach(unmark);

/** Already answered on the page (by the site, a parsed resume, or the user): left as it is. */
export const hasAnswer = (a: FormAnswer) => (Array.isArray(a) ? a.length > 0 : typeof a === 'boolean' ? a : a.trim() !== '');

