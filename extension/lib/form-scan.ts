// Reads the fields of the page with their questions and answers, for entrypoints/form-recorder.ts. Runs in the
// page: the sites are many and none is known in advance, so it goes by what the browser itself knows (labels,
// roles, groups), then by the text before the field. Site classes only where a widget shows its answer no other way.
import { type FormAnswer, type SeenField, withKeys } from '../../shared/forms.ts';

export interface Found {
  field: Pick<SeenField, 'key' | 'section' | 'question' | 'type' | 'required' | 'options' | 'hint' | 'answer' | 'attrs'>;
  els: HTMLElement[];
  /** The biggest element around this field alone. */
  box: Element;
}

/** What the page does not show in its own field: the option the user picked, the files they dropped. */
export type Picked = WeakMap<Element, FormAnswer>;
/** Kept on the page: what the user chose is still theirs when the panel is opened again, and ✍ (form-apply.ts, a script of its own) reads by it too. */
export const pickedHere = (): Picked => ((globalThis as { jobpanicPicked?: Picked }).jobpanicPicked ??= new WeakMap());

type Control = { type: string; els: HTMLElement[]; headings: string[] };

const NOT_FIELDS = new Set(['hidden', 'submit', 'button', 'image', 'reset', 'password', 'search']);
/** Never recorded: passwords (also when shown), codes, bank cards, what captchas write. */
const SECRET = /passw|пароль|captcha|turnstile|one-time-code|\botp\b|cvv|cvc|card-?_?num|(^|\s)cc-/i;
const secrets = new WeakSet<Element>();
/** The names honeypots go by, and what one in sight says; both met in the user's own forms (Workday: "This input is for robots only", Jotform: "Should be Empty"). */
export const HONEYPOT = /honey|by[_-]?fax[_-]?only|(?:^|[\s_-])hp(?:[\s_-]|$)|(?:no|anti)[_-]?spam|bot[_-]?(?:field|check|trap)|leave[_-]?(?:this[_-]?)?(?:blank|empty)|(?:^|\s)b_[0-9a-f]{10,}/i;
const FOR_ROBOTS = /\b(?:ro)?bots only\b|\bshould be left unchanged\b|\bif you(?:['’]re| are) (?:an? )?(?:human|not a (?:ro)?bot)\b/i;
const LEAVE_EMPTY = /(?<!(?:not|never|n['’]t|\bcan|\bmay) )\b(?:leave|keep) (?:(?:this|the|it)(?: (?:field|box|input))? )?(?:blank|empty)\b|\bshould be (?:left )?(?:blank|empty)\b|\b(?:do not|don['’]t) (?:fill|complete)(?: (?:in|out))? (?:this|the) (?:field|box|input)\b|оставьте (?:это )?(?:поле )?пустым|не заполняйте (?:это )?поле|(?<!não )deixe (?:este campo )?(?:em branco|vazio)/i;
/** "LinkedIn (if none, leave blank)": a real field that need not be answered. */
const CONDITION = /(?<!\p{L})(?:if|when|unless|where|for|to (?:skip|indicate)|otherwise|optional|если|когда|se|caso|quando)(?!\p{L})/iu;
export const saysTrap = (text: string) => FOR_ROBOTS.test(text) || (LEAVE_EMPTY.test(text) && !CONDITION.test(text));
/** Cookie banners, site search, widgets drawn over a <select> that is read itself. */
const OTHER = '[role="search"], [id*="cookie" i], [class*="cookie" i], [id^="onetrust"], [id^="usercentrics"], [id^="didomi"], .select2-container, .chosen-container';
export const DIALOG = 'dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
const PLACEHOLDER = /^(?:[-–—.…\s]*|(?:please )?(?:select|choose|pick)\b.*|search\b.*|выберите.*|не выбрано|поиск.*|selecion[ae].*|seleccion[ae].*|escolh[ae].*|pesquis[ae].*)$/i;
const UPLOAD = /^(?:attach|upload|choose|browse|select|add\b|drop|drag|загруз|выбер|прикреп|anexar|carregar|adicionar|escolher)|\bfiles? (?:selected|chosen)/i;
/** Where widgets without an answer of their own show it (react-select, Workday). */
const SHOWN_ANSWER = '[class*="single-value"], [class*="singleValue"], [class*="multi-value__label"], [class*="-multiValue"], [data-automation-id="selectedItem"]';
const ATTRS = ['name', 'id', 'autocomplete', 'placeholder', 'data-automation-id', 'data-qa', 'data-testid', 'data-test', 'data-ui', 'data-field-path'];

const parentOf = (el: Element): Element | null => {
  const root = el.parentElement ? null : el.getRootNode();
  return el.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
};

function* parents(el: Element | null): Generator<Element> {
  for (let n = el; n; n = parentOf(n)) yield n;
}

export const isInside = (el: Element, outer: Element) => [...parents(el)].includes(outer);

/** `closest` that goes on out of shadow roots. */
export const closest = (el: Element, selector: string): Element | null => {
  for (const n of parents(el)) if (n.matches(selector)) return n;
  return null;
};

/** The open shadow roots of the page, and closed ones where Chrome lets an extension see them. */
function shadowOf(el: Element): ShadowRoot | null {
  if (el.shadowRoot || !el.localName.includes('-')) return el.shadowRoot;
  return (globalThis as any).chrome?.dom?.openOrClosedShadowRoot?.(el) ?? null;
}

/** Every element in the order of the page. */
function* walk(root: ParentNode): Generator<HTMLElement> {
  for (const el of root.children) yield* within(el);
}

/** The element and all in it, its shadow root too. */
function* within(el: Element): Generator<HTMLElement> {
  yield el as HTMLElement;
  const shadow = shadowOf(el);
  if (shadow) yield* walk(shadow);
  yield* walk(el);
}

/** What the page says, the text shown in its shadow roots after its own (`innerText` leaves them out). */
export const pageText = () =>
  [document.body as HTMLElement | null, ...[...walk(document)].flatMap((el) => ([...(shadowOf(el)?.children ?? [])] as HTMLElement[]).filter(shown))]
    .map((el) => (el?.innerText ?? '').trim()).filter(Boolean).join('\n');

export const shown = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
export const squeeze = (s: string, max = 500) => s.replace(/\s+/g, ' ').trim().slice(0, max);

const NO_TEXT = 'script, style, noscript, template, svg, select, textarea, input, button, [role="listbox"], [role="option"], [role="alert"], [aria-live], [contenteditable=""], [contenteditable="true"]';

const REQUIRED_WORD = '(?:required|mandatory|обязательно|obrigatóri[oa]|obligatori[oa]|obligatoire|erforderlich)';
const REQUIRED_MARK = new RegExp(`^(?:[*✱＊]|\\(?${REQUIRED_WORD}\\)?)$`, 'i');
/** A mark of a required field by itself: the star, or the word for screen readers. */
const isRequiredMark = (el: Element) =>
  (!el.childElementCount && REQUIRED_MARK.test((el.textContent ?? '').trim())) ||
  // Drawn by the styles (Ashby).
  (el.matches('label, legend') && [...el.classList].some((c) => /^_?(?:is-)?required(?:[_-]|$)/i.test(c)));

/** The text for the user, without the fields and the error messages in it. */
function textOf(node: Node, hidden = false): string {
  const read = (n: Node, all: boolean): string => {
    if (n.nodeType === Node.TEXT_NODE) return n.nodeValue ?? '';
    if (!(n instanceof Element)) return '';
    if (n !== node && (n.matches(NO_TEXT) || (isRequiredMark(n) && !n.matches('label, legend')) || (!all && n.getAttribute('aria-hidden') === 'true'))) return '';
    const { display } = getComputedStyle(n);
    if (display === 'none' && !hidden) return '';
    // A label in a shadow root holds only a slot for its words (SmartRecruiters' questions).
    const text = (n instanceof HTMLSlotElement ? n.assignedNodes({ flatten: true }) : [...n.childNodes]).map((c) => read(c, all)).join('');
    return display.startsWith('inline') ? text : ` ${text} `;
  };
  // LinkedIn writes a label twice: once hidden from screen readers, once only for them.
  return squeeze(read(node, false)) || squeeze(read(node, true));
}

/** Text by the ids in an attribute, except the field's own (some name their value there). */
function refText(el: Element, attr: string, skip: Element[] = [el]): string {
  const root = el.getRootNode() as Document | ShadowRoot;
  const refs = (el.getAttribute(attr) ?? '').split(/\s+/).filter(Boolean).map((id) => root.getElementById?.(id));
  return squeeze(refs.flatMap((r) => (r && !skip.some((s) => s.contains(r)) ? textOf(r, true) : [])).join(' '));
}

const labelText = (el: Element) => squeeze([...((el as HTMLInputElement).labels ?? [])].map((l) => textOf(l, true)).join(' '));

/** The control's own name; of one choice in a group, what it stands for. */
const ownName = (el: Element) => labelText(el) || refText(el, 'aria-labelledby') || squeeze(el.getAttribute('aria-label') ?? '');

/**
 * A choice's own label by aria-labelledby: without the ids its group is named by (Workable names each choice "question,
 * choice"), and with what is inside the choice itself (there it is its label, not a value).
 */
function ownChoiceLabel(el: HTMLElement): string {
  const group = closest(el, 'fieldset, [role="radiogroup"], [role="group"]');
  const groupIds = new Set((group?.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean));
  const ids = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter((id) => id && !groupIds.has(id));
  if (!ids.length || ids.length === (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean).length) return '';
  const root = el.getRootNode() as Document | ShadowRoot;
  return squeeze(ids.map((id) => root.getElementById?.(id)).flatMap((r) => (r ? textOf(r, true) : [])).join(' '));
}

function choiceName(el: HTMLElement): string {
  const next = () => {
    for (let n = el.nextSibling; n; n = n.nextSibling) {
      const text = n instanceof Element && n.matches('input') ? '' : textOf(n);
      if (text) return text;
    }
    return '';
  };
  // `label`: a choice that is a component of its own (SmartRecruiters' <spl-radio label="Yes">).
  return ownChoiceLabel(el) || ownName(el) || textOf(el) || squeeze(el.getAttribute('label') ?? '') || next() || (el as HTMLInputElement).value || '';
}

function groupName(el: Element): string {
  const legend = el.matches('fieldset') ? el.querySelector(':scope > legend') : null;
  return (legend && textOf(legend, true)) || refText(el, 'aria-labelledby', []) || squeeze(el.getAttribute('aria-label') ?? '');
}

/** The nearest text before the field, up to its box, that says something of its own. */
function textBefore(start: Element, box: Element, skip: (text: string) => boolean = () => false): string {
  for (const n of parents(start)) {
    if (n === box) return '';
    const before: string[] = [];
    for (let p = n.previousSibling; p; p = p.previousSibling) {
      const text = textOf(p);
      if (skip(text)) continue;
      // A long one is not a part of the question any more.
      if (text && before.join(' ').length + text.length < 500) before.unshift(text);
      else if (text) break;
    }
    if (before.length) return squeeze(before.join(' '));
  }
  return '';
}

const isChecked = (el: HTMLElement) => (el instanceof HTMLInputElement ? el.checked : el.getAttribute('aria-checked') === 'true');

/** "Yes" and "No" as buttons over one checkbox, which is off both for "No" and before any answer (Ashby). */
const buttonsAt = (checkbox: HTMLElement): HTMLElement[] => {
  const buttons = [...(checkbox.parentElement?.children ?? [])].filter((b): b is HTMLElement => b instanceof HTMLButtonElement && !!textOf(b));
  return buttons.length > 1 ? buttons : [];
};
const isPressed = (b: HTMLElement) =>
  ['aria-pressed', 'aria-checked', 'aria-selected'].some((a) => b.getAttribute(a) === 'true') ||
  /^(?:on|checked|active)$/.test(b.dataset.state ?? '') ||
  [...b.classList].some((c) => /(?:^|[_-])(?:active|selected|checked)(?:[_-]|$)/i.test(c) && !/(?:^|[_-])(?:in|un|not)[_-]?(?:active|selected|checked)/i.test(c));

/** What kind of field it is; '' for none. */
function typeOf(el: HTMLElement): string {
  if (el.getAttribute('aria-hidden') === 'true') return ''; // a copy of a widget's value
  if (el instanceof HTMLInputElement) {
    if (el.type === 'password') secrets.add(el);
    if (NOT_FIELDS.has(el.type)) return '';
    return el.type === 'text' && (el.getAttribute('role') === 'combobox' || el.getAttribute('aria-haspopup') === 'listbox') ? 'combobox' : el.type;
  }
  if (el instanceof HTMLTextAreaElement) return 'textarea';
  if (el instanceof HTMLSelectElement) return 'select';
  const role = el.getAttribute('role');
  if (role === 'radio' || role === 'checkbox') return role;
  if (role === 'switch') return 'checkbox';
  if ((role === 'combobox' || el.getAttribute('aria-haspopup') === 'listbox') && !el.querySelector('input, textarea, select')) return 'combobox';
  // The editor itself, not what is inside it.
  if (el.isContentEditable && !el.parentElement?.isContentEditable) return 'editor';
  return '';
}

const CONTROLS = 'input:not([type="hidden"]), textarea, select';

/** Out of a person's sight though the browser draws it: see-through (not while it fades in), a dot, cut to nothing. */
export function veils(n: Element, self: boolean): boolean {
  if (n.getAttribute('aria-hidden') === 'true') return true;
  const s = getComputedStyle(n);
  if (parseFloat(s.opacity) < 0.05 && (self || (/^[0s, ]*$/.test(s.transitionDuration) && s.animationName === 'none'))) return true;
  if (/^rect\((?:0(?:px)?|1px)(?:,? (?:0(?:px)?|1px)){3}\)$/.test(s.clip) || /^inset\((?:50|100)%/.test(s.clipPath)) return true;
  const { width, height } = n.getBoundingClientRect();
  return (width <= 2 || height <= 2) && (self || s.overflow !== 'visible') && s.display !== 'contents';
}

/** Moved off the page, to the left or above it, where no scrolling leads. */
export function offPage(el: Element): boolean {
  let { right, bottom } = el.getBoundingClientRect();
  for (const n of parents(el)) {
    right += n.scrollLeft;
    bottom += n.scrollTop;
  }
  return right < -500 || bottom < -500;
}

/** The element, or a block around it with no more than two fields (not a whole form behind a dialog), is out of sight. */
function veiled(el: Element): boolean {
  if (offPage(el)) return true;
  for (const n of parents(el)) {
    if (n.matches('body') || (n !== el && n.querySelectorAll(CONTROLS).length > 2)) return false;
    if (veils(n, n === el)) return true;
  }
  return false;
}

/**
 * A field put there for robots (a honeypot): a person does not see it, and one filled in marks the application as a
 * robot's (the user's request, 2026-12-24). Only a field that is typed into is judged by itself: a list's input is often a dot,
 * a choice, a slider or a date lies hidden under its drawn copy (then its label or its block is seen), an upload under its
 * button (only the resume goes there, by its own key).
 */
function isTrap(el: HTMLElement, type: string): boolean {
  if (HONEYPOT.test(`${el.getAttribute('name') ?? ''} ${el.id}`)) return true;
  if (type === 'file' || type === 'combobox') return false;
  if (/^(?:text|email|url|tel|number|textarea|editor)$/.test(type)) return veiled(el);
  const block = el.parentElement;
  return ![el, ...((el as HTMLInputElement).labels ?? []), ...(block && !block.matches('form, body') ? [block] : [])].some((x) => shown(x) && !veiled(x));
}

function isField(el: HTMLElement, type: string): boolean {
  if (secrets.has(el) || SECRET.test([el.getAttribute('autocomplete'), el.getAttribute('name'), el.id, el.className].filter((x) => typeof x === 'string').join(' '))) return false;
  // These are often hidden under their styled copy (Chosen hides a select too).
  const styled = ['file', 'radio', 'checkbox', 'select'].includes(type);
  if (!shown(el) && !(styled && [...((el as HTMLInputElement).labels ?? []), el.parentElement, el.parentElement?.parentElement].some((x) => x && shown(x)))) return false;
  if (closest(el, OTHER) || isTrap(el, type)) return false;
  // On LinkedIn only the dialogs (Easy Apply): around them are the search, the filters and the messages.
  if (/(?:^|\.)linkedin\.com$/.test(location.hostname) && !/\/apply\b/.test(location.pathname)) {
    const dialog = closest(el, DIALOG);
    return !!dialog && !/filter|фильтр|filtro/i.test(groupName(dialog) || textOf(dialog).slice(0, 100));
  }
  return true;
}

/** The controls that make one field. */
function groupOf(el: HTMLElement, type: string): unknown {
  if (type !== 'radio' && type !== 'checkbox') return el;
  const { name, form } = el as HTMLInputElement;
  const group = closest(el, 'fieldset, [role="radiogroup"], [role="group"]');
  // Checkboxes can be named by their choice (Ashby): then the same name is in other questions too.
  if (name) return [el.getRootNode(), form, type, name, type === 'checkbox' && group];
  return type === 'radio' ? [group ?? el.parentElement?.parentElement, type] : el;
}

const OPTION = '[role="option"]';
/** SmartRecruiters' "Cannot find your city? Click here to fill in manually": a button among the options, no answer. */
export const NO_ANSWER = /^(?:cannot|can['’]t) find\b/i;

/** What an option says; SmartRecruiters' has only a slot in it, so no `innerText`. */
export const optionText = (o: Element) => squeeze((o as HTMLElement).innerText || o.textContent || '', 300) || textOf(o).slice(0, 300);

/** The options drawn in a list: also those in shadow roots inside it and those put into its slots. */
function* optionsIn(el: Element): Generator<HTMLElement> {
  if (el.matches(OPTION)) return void (yield el as HTMLElement);
  for (const c of el instanceof HTMLSlotElement ? el.assignedElements({ flatten: true }) : (shadowOf(el) ?? el).children) yield* optionsIn(c);
}

/** The element of this id in the field's own root or one around it: SmartRecruiters' input is a shadow root deeper than its list. */
export function byId(el: Element, id: string): Element | null {
  const root = el.getRootNode() as Document | ShadowRoot;
  return root.getElementById?.(id) ?? (root instanceof ShadowRoot ? byId(root.host, id) : document.getElementById(id));
}

/** The options of the list the field names as its own. */
export function ownOptions(el: HTMLElement): HTMLElement[] {
  const ids = `${el.getAttribute('aria-controls') ?? ''} ${el.getAttribute('aria-owns') ?? ''}`.split(/\s+/).filter(Boolean);
  for (const id of ids) {
    const list = byId(el, id);
    const options = list ? [...optionsIn(list)] : [];
    if (options.length) return options;
  }
  return [];
}

/** The options of a list that is open (or drawn all the time). */
export function listOptions(el: HTMLElement): string[] {
  let options = ownOptions(el);
  // Opened elsewhere on the page: then it is the only one.
  if (!options.length && el.getAttribute('aria-expanded') === 'true') {
    const open = [...document.querySelectorAll('[role="listbox"]')].filter(shown);
    if (open.length === 1) options = [...open[0]!.querySelectorAll<HTMLElement>(OPTION)];
  }
  return [...new Set(options.slice(0, 300).map((o) => textOf(o)).filter((t) => t && !NO_ANSWER.test(t)))];
}

function comboAnswer(el: HTMLElement, box: Element, picked: Picked): FormAnswer {
  const parts = [...box.querySelectorAll(SHOWN_ANSWER)].filter((x) => !x.querySelector(SHOWN_ANSWER));
  const texts = parts.map((x) => textOf(x)).filter(Boolean);
  if (texts.length) return parts.some((x) => x.matches('[class*="multi"], [data-automation-id]')) ? texts : texts[0]!;
  if (el instanceof HTMLInputElement) {
    // In react-select it is only what the list is searched by.
    const typed = closest(el, '[class*="select__control"], [class*="select__input"]') ? '' : el.value;
    return typed || (picked.get(el) ?? '');
  }
  const text = textOf(el).replace(/\u200b/g, ''); // MUI draws an empty one with it
  return PLACEHOLDER.test(text) ? (picked.get(el) ?? '') : text;
}

function answerOf({ type, els }: Control, box: Element, picked: Picked): FormAnswer {
  const el = els[0]!;
  switch (type) {
    case 'radio': return els.filter(isChecked).map(choiceName)[0] ?? '';
    case 'checkboxes': return els.filter(isChecked).map(choiceName);
    case 'checkbox': return isChecked(el);
    case 'buttons': return els.slice(1).filter(isPressed).map((b) => textOf(b))[0] ?? picked.get(el) ?? '';
    case 'file': {
      const files = [...((el as HTMLInputElement).files ?? [])].map((f) => f.name);
      return files.length ? files : (picked.get(el) ?? []);
    }
    case 'select': {
      const { multiple, selectedOptions, selectedIndex, options } = el as HTMLSelectElement;
      // Without an empty option the browser shows the first one (careers-page.com: "Barbados dollar", "Hourly"): nobody chose it.
      if (!multiple && !picked.has(el) && selectedIndex === [...options].findIndex((o) => !o.disabled) && ![...options].some((o) => o.defaultSelected)) return '';
      const texts = [...selectedOptions].map((o) => squeeze(o.text));
      return multiple ? texts : PLACEHOLDER.test(texts[0] ?? '') || !(el as HTMLSelectElement).value ? '' : texts[0]!;
    }
    case 'range': return picked.has(el) ? (el as HTMLInputElement).value : ''; // it stands somewhere always: no answer until moved
    case 'combobox': return comboAnswer(el, box, picked);
    case 'editor': return el.innerText.trim();
    default: return (el as HTMLInputElement).value;
  }
}

function questionOf({ type, els }: Control, box: Element): string {
  const el = els[0]!;
  // The element around all of its controls.
  const start = [...parents(el)].find((p) => els.every((e) => isInside(e, p))) ?? el;
  const group = () => {
    for (const n of parents(start)) {
      const name = n.matches('fieldset, [role="radiogroup"], [role="group"]') ? groupName(n) : '';
      if (name || n === box) return name;
    }
    return '';
  };
  const last = () => squeeze(el.getAttribute('placeholder') || el.title || el.getAttribute('name') || '');
  if (type === 'radio' || type === 'checkboxes') {
    const choices = els.map(choiceName);
    return group() || textBefore(el, box, (text) => choices.includes(text)) || last();
  }
  // A button's name can have its answer in it: "Country code: Portugal". The question must not change with it.
  const value = type === 'combobox' && !(el instanceof HTMLInputElement) ? textOf(el) : '';
  const name = ownName(el);
  const own = value && name !== value && name.endsWith(value) ? name.slice(0, -value.length).replace(/[\s:,–-]+$/, '') : name;
  // Its label is the button: "Attach".
  if (type === 'file') return group() || (UPLOAD.test(own) ? '' : own) || textBefore(start, box, (text) => UPLOAD.test(text)) || own || textBefore(start, box) || last();
  if (type === 'buttons') return own || group() || textBefore(start, box) || last();
  return own || textBefore(start, box) || last();
}

/**
 * In the question itself: "Name *", "* Name", "E-mail *:", "E-mail (required field)"; not "(required if…)". A star is a star
 * (the user's rule), also in "* If yes, …"; only a note on what the stars mean is none ("* Required fields").
 */
const FOOTNOTE = 'required|mandatory|indicates|denotes|fields? (?:marked|with|are|is)\\b|campos? (?:obrig|marcad|com)|обязательн|поля';
export const REQUIRED = new RegExp(`^[*✱＊]+(?![*✱＊]|\\s*(?:${FOOTNOTE}))\\s*|\\s*(?:[*✱＊]|\\((?:${REQUIRED_WORD}(?: field)?|обязательное поле|campo obrigatório)\\))+[\\s:]*$`, 'i');

/** Every field of the page (or frame) the user can see. */
export function scan(picked: Picked): Found[] {
  const controls: Control[] = [];
  const groups: { id: unknown; control: Control }[] = [];
  const sameId = (a: unknown, b: unknown) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]));
  // Two of them: a question can be a heading itself, then its section is the one before.
  let headings: string[] = [];
  for (const el of walk(document)) {
    if (/^h[1-6]$/.test(el.localName) || el.getAttribute('role') === 'heading') {
      const text = shown(el) && !closest(el, '[role="alert"]') ? textOf(el).slice(0, 200) : '';
      if (text) headings = [text, ...headings].slice(0, 2);
      continue;
    }
    const type = typeOf(el);
    if (!type || !isField(el, type)) continue;
    const id = groupOf(el, type);
    const known = groups.find((g) => sameId(g.id, id));
    if (known) known.control.els.push(el);
    else {
      const control = { type, els: [el], headings };
      groups.push({ id, control });
      controls.push(control);
    }
  }

  // Checkboxes without a common name, alone in a named group: one question too.
  for (const c of controls.filter((x) => x.type === 'checkbox')) {
    if (!controls.includes(c)) continue;
    const group = closest(c.els[0]!, 'fieldset, [role="group"]');
    if (!group) continue;
    // A group inside that is a question of its own (named, or with several choices) stays one; a wrapper of a single box
    // joins the merge (the boxes are looked for from the first one's own group, so boxes that each have a wrapper are not merged).
    const ownGroup = (x: (typeof controls)[number]) => {
      const own = closest(x.els[0]!, 'fieldset, [role="group"]');
      return !!own && own !== group && (!!groupName(own) || x.els.length > 1 || controls.filter((y) => y.els.some((e) => isInside(e, own))).length > 1);
    };
    const inside = controls.filter((x) => x.els.some((e) => isInside(e, group)) && !ownGroup(x));
    if (inside.length < 2 || inside.some((x) => x.type !== 'checkbox')) continue;
    const choices = inside.flatMap((x) => x.els.map(choiceName));
    if (!groupName(group) && !textBefore(c.els[0]!, group, (text) => choices.includes(text))) continue;
    c.els = inside.flatMap((x) => x.els);
    inside.filter((x) => x !== c).forEach((x) => controls.splice(controls.indexOf(x), 1));
  }
  for (const c of controls) {
    if (c.type !== 'checkbox') continue;
    const buttons = c.els.length === 1 ? buttonsAt(c.els[0]!) : [];
    if (c.els.length > 1) c.type = 'checkboxes';
    else if (buttons.length) Object.assign(c, { type: 'buttons', els: [c.els[0]!, ...buttons] });
  }

  // How many fields each element is around.
  const around = new Map<Element, number>();
  for (const c of controls) for (const n of new Set(c.els.flatMap((el) => [...parents(el)]))) around.set(n, (around.get(n) ?? 0) + 1);

  const found = controls.map((c) => {
    const el = c.els[0]!;
    let box: Element = el;
    for (const n of parents(el)) {
      if (around.get(n) !== 1 || n.matches(`body, form, main, article, ${DIALOG}`)) break;
      box = n;
    }
    const full = questionOf(c, box);
    const question = full.replace(REQUIRED, '') || full;
    const choices =
      c.type === 'radio' || c.type === 'checkboxes' ? c.els.map(choiceName)
      : c.type === 'buttons' ? c.els.slice(1).map((b) => textOf(b))
      : c.type === 'select' ? [...(el as HTMLSelectElement).options].slice(0, 300).map((o) => squeeze(o.text)).filter((t) => !PLACEHOLDER.test(t))
      : c.type === 'combobox' ? listOptions(el)
      : [];
    // A slider's ends and what it shows ("250000 €/Year (Gross)"): the answer must be on its scale.
    const { min, max, step } = el as HTMLInputElement;
    const shows = el.getAttribute('aria-valuetext');
    const scale = c.type === 'range' ? `${min || 0}–${max || 100}${step && `, step ${step}`}${shows ? ` (${shows})` : ''} ` : '';
    const about = (scale + refText(el, 'aria-describedby', c.els)).trim().slice(0, 300);
    const hint = PLACEHOLDER.test(about) ? '' : about;
    return {
      els: c.els,
      box,
      field: {
        section: c.headings.find((h) => h !== full && h !== question) ?? '',
        question,
        type: c.type,
        required: REQUIRED.test(full) || [box, ...(c.els.length === 1 ? ((el as HTMLInputElement).labels ?? []) : [])].flatMap((x) => [...within(x)])
          .some((x) => x.matches('[required]:not([required="false"]), [aria-required="true"], .required, .is-required, .field-required') || isRequiredMark(x)),
        ...(choices.length && { options: choices }),
        ...(hint && { hint }),
        answer: answerOf(c, box, picked),
        attrs: Object.fromEntries(ATTRS.flatMap((a) => (el.getAttribute(a) ? [[a, el.getAttribute(a)!.slice(0, 200)]] : []))),
      },
    };
  });
  // The site's own search, when only its text says so; a honeypot in sight that says it is one.
  const fields = found.filter((f) => !/^(?:search|поиск|pesquisar|buscar)\b/i.test(f.field.question) && !saysTrap(`${f.field.question} ${f.field.hint ?? ''}`));
  return withKeys(fields.map((f) => f.field)).map((field, i) => ({ ...fields[i]!, field }));
}

/** The mark of our own buttons over the page (form-offer.ts): not a part of its markup. */
export const OFFER = 'data-jobpanic-offer';
const OFFERS = new RegExp(`<div ${OFFER}\\b[^>]*></div>`, 'g');

type Serializable = Element & { getHTML?: (o: { shadowRoots: ShadowRoot[] }) => string };

/**
 * The page's markup, open shadow roots included, without what was typed, hidden values (tokens) and scripts;
 * '' when what was typed into an editor could not be taken out: no page is saved then.
 */
export function pageMarkup(): string {
  const shadowRoots = [...walk(document)].flatMap((el) => shadowOf(el) ?? []);
  const root = document.documentElement as Serializable;
  const html = withoutEditors(root.getHTML?.({ shadowRoots }) ?? root.innerHTML, shadowRoots);
  if (html === null) return '';
  return html
    .replace(OFFERS, '')
    .replace(/<(script|style|svg|noscript)(?=[\s>/])[\s\S]*?<\/\1>/gi, '')
    .replace(/(<textarea\b(?:"[^"]*"|[^">])*>)[\s\S]*?(?=<\/textarea>)/gi, '$1')
    // A choice's value is its name, not an answer.
    .replace(/<input\b(?:"[^"]*"|[^">])*>/gi, (tag) => (/\stype="(?:radio|checkbox|submit|button)"/i.test(tag) ? tag : tag.replace(/\svalue="[^"]*"/gi, '')))
    .slice(0, 2_000_000);
}

const EDITOR = '[contenteditable]:not([contenteditable="false"])';

/**
 * Rich-text editors (a cover letter in Quill, ProseMirror) keep what was typed as their children: each outermost one
 * with anything in it is cut out of the serialized page by its own serialization, made as the page's is (its shadow
 * roots too). Never parsed again: that reshapes the markup, and parsing a string is refused on pages that require
 * Trusted Types. Null when one cannot be found there: then no page is saved rather than one with the text.
 */
function withoutEditors(html: string, shadowRoots: ShadowRoot[]): string | null {
  const cut = new Set<string>();
  for (const el of walk(document)) {
    const above = parentOf(el);
    if (!el.matches(EDITOR) || (above && closest(above, EDITOR))) continue; // inside another one, out of shadow roots too
    const end = `</${el.localName}>`;
    const outer = el.outerHTML;
    if (!outer.endsWith(end)) continue; // a void element holds nothing
    const start = outer.slice(0, outer.length - el.innerHTML.length - end.length);
    const inner = (el as Serializable).getHTML?.({ shadowRoots }) ?? el.innerHTML;
    const whole = start + inner + end;
    if (!inner.trim() || cut.has(whole)) continue; // the same markup (two empty editors): cut out already
    if (!html.includes(whole)) return null;
    html = html.split(whole).join(start + end);
    cut.add(whole);
  }
  return html;
}
