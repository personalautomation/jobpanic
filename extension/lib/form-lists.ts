// The lists of a form that are drawn only once opened (an input with role=combobox: react-select, Greenhouse's own around it, an autocomplete):
// opened as from the keyboard, read, closed. Nothing is chosen and no button is pressed.
import { DIALOG, type Found, closest, listOptions } from './form-scan.ts';

const key = (el: Element, type: 'keydown' | 'keyup', k: string) => el.dispatchEvent(new KeyboardEvent(type, { key: k, code: k, bubbles: true, cancelable: true, composed: true }));
const isOpen = (el: Element) => el.getAttribute('aria-expanded') === 'true';

/** Arrow down: lists open on its keydown, Greenhouse's only on a keyup (or a real mouseup), whatever is typed (2026-12-24). */
export function openList(el: HTMLElement): void {
  if (!isOpen(el)) key(el, 'keydown', 'ArrowDown');
  // The page draws what the keydown changed first: then a list open by now is not asked twice.
  key(el, 'keyup', 'ArrowDown');
}

/** Escape, or in a dialog, which Escape could close with the form, the focus leaving the field. */
export function closeList(el: HTMLElement): void {
  if (!closest(el, DIALOG)) {
    key(el, 'keydown', 'Escape');
    key(el, 'keyup', 'Escape');
  } else el.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
}

/**
 * The options of each empty list that shows none until opened, put into its field; one that loads them while one types stays without.
 * Not of a list that is a button (MUI's Select, Radix): some stay open whatever is sent to them; they are filled in by their text.
 */
export async function readLists(found: Found[]): Promise<void> {
  for (const { field, els } of found) {
    const el = els[0]!;
    if (field.type !== 'combobox' || !(el instanceof HTMLInputElement) || field.options?.length || field.answer !== '' || isOpen(el)) continue;
    openList(el);
    let options: string[] = [];
    // Mostly drawn at once; a tab in the back gives a timer only once a second.
    for (const ms of [0, 150, 400]) {
      await new Promise((r) => setTimeout(r, ms));
      options = listOptions(el);
      if (options.length) break;
    }
    closeList(el);
    await new Promise((r) => setTimeout(r, 0));
    if (options.length) field.options = options;
  }
}
