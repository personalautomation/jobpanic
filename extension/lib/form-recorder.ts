// Records the form the user fills in, in one frame of the page, while the panel holds its port (lib/forms.ts).
// Nothing is sent before the user changes a field, or presses a button of a form the site has filled in for them.
import { type Lang, setLang, tr } from '../../shared/i18n.ts';
import { type FormField, type FormFile, type FormPages, type FormPress, type FormRecord, type SeenField, answerText, isEmpty, mergeFields, sameAnswer } from '../../shared/forms.ts';
import { GMAIL } from '../../shared/mail.ts';
import { canonicalUrl } from '../../shared/urls.ts';
import { DIALOG, NO_ANSWER, type Found, pickedHere, byId, closest, isInside, optionText, pageMarkup, scan, squeeze } from './form-scan.ts';
import { type Confidence, type PreparedField, type LetterText, type ResumeFile, filledAlways, letterWhy, preparedFor, withLetter } from '../../shared/form-prep.ts';
import { attachFile, fillField, hasAnswer, keepEmail, markField, notAnswered, phoneFor, markedEl, onUserChange, sleep, unmark, unmarkAll } from './form-fill.ts';
import { asTextButton, askLetter, closeLetter, letterFile } from './form-letter.ts';
import { showOffers } from './form-offer.ts';

export const FORMS_PORT = 'forms';
/**
 * stack: where a failure happened; its text could quote the page, so it is not sent. pressed: the number of the press
 * just added to the record (the panel then reads the page after it). snapshot: the page as it is now, asked by the panel.
 */
export type RecorderMessage =
  | { record: FormRecord; pages: FormPages; pressed?: number }
  | { snapshot: string; html: string }
  | { failed: string; stack?: string }
  /** What this frame filled in from the prepared form so far, by how sure each answer is. */
  | { filled: Record<Confidence, number>; resume?: string };
/** The panel asks for the page as it is now, or gives the answers prepared for the form (shared/form-prep.ts). */
export type PanelMessage = { snapshot: string } | { fill: PreparedField[]; resumeField?: string; lang: Lang; again?: boolean } | { onVacancy: boolean } | { attach: ResumeFile | null } | { letter: LetterText | null };

/** Kept in the page: the panel can be closed and opened again over a form half filled in. */
interface Recording {
  id: string;
  url: string;
  startedAt?: string;
  fields: FormField[];
  /** The answers as the page itself had them last. */
  onPage: Map<string, SeenField['answer']>;
  /** Of each step (named by its first field) the fields its markup was sent with. */
  steps: Map<string, string>;
  presses: FormPress[];
  files: FormFile[];
}

const POPUP = `[role="option"], [role="listbox"], [role="menu"], [role="grid"], [role="tree"], [role="tooltip"], ${DIALOG}`;
const BUTTON = 'button, [role="button"], input[type="submit"], input[type="button"]';
/** How long after the user was at a field its change is theirs. */
const RECENT_MS = 3000;
/** A form sent by a button: its submit event is the same press. */
const SAME_PRESS_MS = 1500;
/** A bigger file is not read for its hash. */
const HASH_BYTES = 30 * 1024 * 1024;

/** After the page's `load`: what its scripts do then (a form reset, a widget drawn) is done first. Waited for once. */
const LOADED_MS = 500;
/** The longest wait for `load`: a stuck widget or ad holds it back. */
const LOAD_WAIT_MS = 5000;
const here = () => canonicalUrl(location.href) || location.href;

export function recordForms(): void {
  if (/captcha|turnstile/i.test(location.host + location.pathname)) return; // a frame of its own
  if ([location.origin, ...location.ancestorOrigins].includes(GMAIL)) return; // the panel works with the mail there: a letter being written is no form
  const page = globalThis as { jobpanicForms?: { active: boolean; recording?: Recording } };
  const state = (page.jobpanicForms ??= { active: false });
  if (state.active) return;
  state.active = true;

  const picked = pickedHere();
  const recent = new Map<string, number>();
  const failures = new Set<string>();
  let port: ReturnType<typeof browser.runtime.connect> | undefined;
  let found: Found[] = [];
  let lastKey = '';
  /** The last press that may send the form (a button, Enter in a field), and the fields the site called wrong before it: a new error after it is the site's answer. */
  let sending = { at: -Infinity, wrong: new Set<string>() };
  let timers: ReturnType<typeof setTimeout>[] = [];
  /** The answers prepared for the form; each field of the page is tried once (`tried`; again on ✍), what was put in is `filled`. */
  let plan: PreparedField[] | undefined;
  /** The plan as it was given; in `plan` the cover letter is its field's answer. */
  let given: PreparedField[] | undefined;
  let letter: LetterText | undefined;
  /** The file field the letter was put into: emptied when the tab leaves the vacancy. */
  let letterAt: Found | undefined;
  /** The text field it was typed into: its own, or the one "Enter manually" gave. */
  let letterTyped: Found | undefined;
  /** Its file field, when the user did not want it there: a button offers it. */
  let letterDeclined = false;
  /** The key of the resume's field in it. */
  let resumeField: string | undefined;
  const tried = new Set<string>();
  /** Optional fields whose «✍ Вставить» was pressed: filled in as the required ones. */
  const chosen = new Set<string>();
  /** The tab is on the vacancy of the answers. Elsewhere nothing is filled in or offered until ✍ (the user's decision, 2026-12-25): a field of the same name may be the next vacancy's, on a one-page board. */
  let onVacancy = true;
  /** The panel knows what was filled in, of this plan. */
  let told = false;
  const filled = new Map<string, SeenField['answer']>();
  /** Of each field tried, how sure its answer is (by its key: one tried again counts once). */
  const marked = new Map<string, Confidence>();
  /** The resume the user approved, for its prepared field. */
  let resume: ResumeFile | undefined;
  /** The inputs the resume was put into: emptied when the tab leaves the vacancy. */
  let attached: Found | undefined;
  let filling = false;
  let fillAgain = false;
  let loaded: Promise<unknown> | undefined;

  const post = (m: RecorderMessage) => {
    try {
      port?.postMessage(m);
      return !!port;
    } catch {
      return false; // the panel was closed just now
    }
  };

  function send(r: Recording, pressed?: number) {
    const pages: FormPages = {};
    const first = found[0]?.field.key;
    const keys = JSON.stringify(found.map((f) => f.field.key));
    const markup = first !== undefined && r.steps.get(first) !== keys ? pageMarkup() : ''; // a new step
    if (markup) pages[r.steps.has(first!) ? [...r.steps.keys()].indexOf(first!) + 1 : r.steps.size + 1] = markup;
    const record: FormRecord = {
      id: r.id, startedAt: r.startedAt!, updatedAt: new Date().toISOString(), url: location.href, pageTitle: document.title, fields: r.fields,
      ...(!!r.presses.length && { presses: r.presses }), ...(!!r.files.length && { files: r.files }),
    };
    // Without its page (an editor's text could not be cut out) the step is tried again by the next change.
    if (post({ record, pages, ...(pressed && { pressed }) }) && markup) r.steps.set(first!, keys);
  }

  /** start: what is here is an answer, although the user changed nothing. */
  function read(start = false) {
    const url = here();
    // Another vacancy in the same page (LinkedIn), or another step with its own address.
    if (state.recording?.url !== url) {
      state.recording = { id: crypto.randomUUID(), url, fields: [], onPage: new Map(), steps: new Map(), presses: [], files: [] };
      recent.clear();
      lastKey = '';
    }
    const r = state.recording!;
    // A recording left on the page by the build before this one.
    r.presses ??= [];
    r.files ??= [];
    found = scan(picked);
    offer();
    if (!found.length) return;
    for (const f of found) {
      const ours = filled.get(f.field.key) ?? '';
      if (!keepEmail(f, ours)) continue;
      f.field.answer = ours;
      markField(f, marked.get(f.field.key) ?? 'sure', (plan && preparedFor(plan, f.field)?.why) ?? ''); // the autofill took the mark off
    }
    const now = Date.now();
    const seen = found.map(({ field }): SeenField => ({
      ...field,
      changed: !sameAnswer(r.onPage.get(field.key), field.answer),
      now: now - (recent.get(field.key) ?? 0) < RECENT_MS,
      last: field.key === lastKey,
      ...(filled.has(field.key) && { filled: filled.get(field.key) }),
    }));
    seen.forEach((f) => r.onPage.set(f.key, f.answer));
    // Before the first answer the page is only looked at: what is gone was not a step.
    const keys = new Set(seen.map((f) => f.key));
    const fields = mergeFields(r.startedAt ? r.fields : r.fields.filter((f) => keys.has(f.key)), seen);
    const changed = JSON.stringify(fields) !== JSON.stringify(r.fields);
    r.fields = fields;
    const starts = !r.startedAt && (start || fields.some((f) => f.byUser));
    if (starts) r.startedAt = new Date().toISOString();
    if (r.startedAt && (changed || starts)) send(r);
    if (found.some((f) => !onlyAsked(f) && untried(f))) void fill().catch(failed);
  }

  const isLetter = (key: string) => letter?.key === key;

  /** Filled in without being asked: what the form marks as required (the user's decision, 2026-12-25), files (the resume goes in), the cover letter, and what `filledAlways` names. */
  const always = ({ field }: Found) => field.required || field.type === 'file' || isLetter(field.key) || filledAlways(plan && preparedFor(plan, field));
  /** Filled in only when asked: any other field that is empty. */
  const onlyAsked = (f: Found) => !always(f) && !hasAnswer(f.field.answer);

  /**
   * The answer prepared for the field, while not tried yet. One not known counts only where it is marked red: a required field or
   * the resume's. Any other is skipped without being `tried`, as it may become required.
   */
  const untried = ({ field }: Found) => {
    const p = plan && !tried.has(field.key) ? preparedFor(plan, field) : undefined;
    return p && (p.answer !== null || field.required || p.key === resumeField) ? p : undefined;
  };

  /** «✍ Вставить» beside the optional fields that are empty and have an answer. */
  function offer() {
    if (!port) return; // the panel was closed meanwhile
    const list = found.flatMap((f) => {
      const p = plan && onVacancy && (onlyAsked(f) || (letterDeclined && isLetter(f.field.key) && !hasAnswer(f.field.answer))) ? preparedFor(plan, f.field) : undefined;
      return p && p.answer !== null && hasAnswer(p.answer) ? [{ f, p }] : []; // a box to leave empty needs no button
    });
    if (list.length && !told && !filling) tellFilled(); // nothing to fill in here, but the form is reached
    showOffers(list, (key) => {
      if (isLetter(key)) letterDeclined = false;
      else chosen.add(key);
      tried.delete(key);
      void fill().catch(failed);
    });
  }

  /**
   * The prepared answers into the fields on the page now that are filled in `always` and have none, and the other optional ones asked for (`chosen`): each field once (one the user cleared stays
   * empty until ✍ is pressed), one at a time (a list must close before the next opens). A field it does not know is marked red only when
   * the form requires it or it is the resume's (always to be attached): an empty optional one is not marked (the user's decision, 2026-12-27).
   */
  async function fill() {
    if (!onVacancy) return;
    if (filling) return void (fillAgain = true);
    filling = true;
    let did = false;
    let focused: Element | null = null;
    let ask: Found | undefined;
    // Contact Form 7 on a cached page resets its form on `load` (plexusrs.com, 2026-12-15), which empties what was put
    // in without an event: filled only after it, or after LOAD_WAIT_MS when a stuck widget holds it back.
    loaded ??= document.readyState === 'complete'
      ? Promise.resolve()
      : Promise.race([new Promise((r) => addEventListener('load', r, { once: true })), sleep(LOAD_WAIT_MS)]).then(() => sleep(LOADED_MS));

    try {
      await loaded;
      focused = document.activeElement; // a list is typed into: the user's own place is given back

      do {
        fillAgain = false;
        found = scan(picked); // also for the buttons: the form may be drawn since the last reading
        for (const f of found) {
          if (!port || !onVacancy) return;
          // Not `tried`: another answer may make it required.
          if (onlyAsked(f) && !chosen.delete(f.field.key)) continue;
          let p = untried(f);
          if (!p) continue;
          // A field with a limit the letter does not fit in: the form's own answer.
          const max = (f.els[0] as HTMLTextAreaElement).maxLength;
          if (isLetter(p.key) && f.field.type !== 'file' && max > 0 && letter!.text.length > max) p = preparedFor(given!, f.field)!;
          tried.add(f.field.key);
          did = true;
          const ours = isLetter(p.key) && filled.has(p.key) && sameAnswer(f.field.answer, filled.get(p.key)!); // the form's answer, before the letter came
          if (hasAnswer(f.field.answer) && !ours && !notAnswered(f, p, picked) && !keepEmail(f, p.answer)) continue; // the site's own, a parsed resume, or the user's
          if (f.field.type === 'file' && isLetter(p.key)) {
            ask = f;
            continue;
          }
          if (f.field.type === 'file' && resume?.key === p.key) {
            putResume(f, resume);
            continue;
          }
          if (p.answer === null) {
            mark(f, 'unknown', p.why);
            continue;
          }
          const phone = (p.about === 'phone' || p.about === 'phone_code') && !f.field.options?.length;
          const answer = phone ? phoneFor(f.els[0]!, String(p.answer)) : p.answer;
          const ok = answer !== null && (await fillField(f, answer, picked));
          // A slider: the value it has now ("60 000 €" is 60000 there), also one rounded to its step.
          const el = f.els[0] as HTMLInputElement;
          const slid = f.field.type === 'range' && picked.has(el) ? el.value : undefined;
          if (ok || slid) filled.set(f.field.key, slid ?? answer!);
          if (ok && isLetter(p.key)) letterTyped = f;
          // Known but not taken by the page (some lists open only for a real key or click, a file): yellow, with the answer to choose.
          const c = ok ? p.confidence : 'unsure';
          const check = slid ? tr(`ползунок округлил до ${slid}, проверьте`, `the slider rounded it to ${slid}, check it`) : tr('выберите сами', 'choose it yourself');
          mark(f, c, ok ? p.why : `${check}: ${answerText(p.answer)}. ${p.why}`);
        }
      } while (fillAgain);
    } finally {
      filling = false;
    }
    if (!did) return offer(); // nothing new: no reading again (it would call this again)
    if (document.activeElement !== focused) (document.activeElement as HTMLElement | null)?.blur?.();
    tellFilled();
    read(); // what was put in, with `filled`
    if (ask) void attachLetter(ask).catch(failed); // last: the filling moves the focus, which the dialog takes
  }

  /** What was filled in so far, and the resume while it is in its field. */
  const tellFilled = () => {
    told = true;
    const counts: Record<Confidence, number> = { sure: 0, unsure: 0, unknown: 0 };
    marked.forEach((c) => counts[c]++);
    post({ filled: counts, ...(attached && { resume: resume?.name }) });
  };

  function putResume(f: Found, file: ResumeFile) {
    attachFile(f, file, picked);
    if (attached) marked.delete(attached.field.key);
    attached = f;
    filled.set(f.field.key, [file.name]);
    mark(f, 'sure', tr('резюме, правки в котором вы приняли', 'the resume whose changes you accepted'));
  }

  /** Where the file field offers to write the letter instead ("Enter manually"): its text there (the user's request, 2026-12-27). */
  async function writeLetter(f: Found): Promise<boolean> {
    const button = asTextButton(f.els[0]!);
    if (!button) return false;
    const { key } = f.field;
    const before = new Set(scan(picked).map((x) => x.els[0]));
    button.click();
    for (let n = 0; n < 10; n++) {
      await sleep(200);
      if (!port || !onVacancy || !isLetter(key)) return true;
      const at = scan(picked).find((x) => (x.field.type === 'textarea' || x.field.type === 'editor') && !before.has(x.els[0]));
      if (!at) continue;
      if (!(await fillField(at, letter!.text, picked))) return false;
      letterTyped = at;
      filled.set(at.field.key, letter!.text);
      marked.delete(key);
      mark(at, 'unsure', letterWhy());
      tellFilled();
      read();
      return true;
    }
    return false;
  }

  /** The letter as text where the field allows it, else as a file, once the user has seen it (form-letter.ts). */
  async function attachLetter(f: Found) {
    const { key } = f.field;
    if (await writeLetter(f)) return;
    if (!letter) return;
    const text = await askLetter(f.box, letter!.text);
    if (text === undefined || !port || !onVacancy || !isLetter(key)) return;
    // The form may have been drawn anew meanwhile.
    const at = f.els[0]!.isConnected ? f : scan(picked).find((x) => x.field.type === 'file' && x.field.key === key);
    if (text === null || !at) {
      letterDeclined = true;
      return offer();
    }
    const file = letterFile(text);
    attachFile(at, file, picked);
    letterAt = at;
    const c = /\.pdf$/.test(file.name) ? 'sure' : 'unsure'; // a site may refuse a .txt
    filled.set(key, [file.name]);
    mark(at, c, tr(`cover letter, который вы посмотрели (${file.name})`, `the cover letter you have seen (${file.name})`));
    tellFilled();
    read();
  }

  const mark = (f: Found, c: Confidence, why: string) => {
    marked.set(f.field.key, c);
    markField(f, c, why);
  };
  /** Nothing of ours is in it any more. */
  const forget = (f: Found) => {
    unmark(markedEl(f));
    for (const x of [filled, tried, marked]) x.delete(f.field.key);
  };

  /** A one-page board keeps the input for the next vacancy: the file put in goes. */
  function takeOut(f: Found) {
    const el = f.els[0] as HTMLInputElement;
    el.value = '';
    picked.delete(el);
    el.dispatchEvent(new Event('change', { bubbles: true }));
    forget(f);
  }

  /** A press in a form begun: the panel reads the page after it, with the tab's requests. */
  function press(text: string, submit = false) {
    const r = state.recording;
    if (!r?.startedAt) return;
    const last = r.presses.at(-1);
    if (submit && last && Date.now() - Date.parse(last.at) < SAME_PRESS_MS) return;
    r.presses.push({ at: new Date().toISOString(), text: squeeze(text, 80), url: location.href });
    send(r, r.presses.length);
  }

  /** A button pressed, once the page is read (before the page handles it: "Next" takes the fields away); one of a form the site filled in begins it. */
  function pressed(button: Element, at?: Found) {
    if (!at?.els.includes(button as HTMLElement)) maySend(); // not an answer of a field; its box may hold "Submit" too
    if (at) return;
    if (isFilledForm(button)) read(true);
    press((button as HTMLElement).innerText || button.getAttribute('aria-label') || (button as HTMLInputElement).value || '');
  }

  /** Files put into the form, with the hash of each: to tell later which resume was sent. */
  async function addFiles(files: File[]) {
    const r = state.recording;
    if (!r?.startedAt || !files.length) return;
    // A drop, then its change: the same file, also while the first one is being read.
    const known = (f: File) => r.files.some((x) => x.name === f.name && x.size === f.size && x.lastModified === f.lastModified);
    for (const f of files) {
      if (known(f)) continue;
      const sha256 = f.size > HASH_BYTES ? '' : [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join('');
      if (!known(f)) r.files.push({ at: new Date().toISOString(), name: f.name, size: f.size, type: f.type, lastModified: f.lastModified, sha256 });
    }
    if (state.recording === r) send(r);
  }

  /** The fields the site calls wrong, by themselves or as a group. */
  const wrongNow = () => found.filter((f) => f.els.some((el) => closest(el, '[aria-invalid="true"]')));
  const maySend = () => void (sending = { at: Date.now(), wrong: new Set(wrongNow().map((f) => f.field.key)) });
  const justPressed = () => Date.now() - sending.at < RECENT_MS;

  /** Once the page has reacted; the second time for what it loads. */
  function readLater() {
    timers.forEach(clearTimeout);
    timers = [400, 1500].map((ms) =>
      setTimeout(
        guard(() => {
          read();
          // Its error is to be seen, not our mark; a new one after a press: refused by the page's own script, with no submit.
          const wrong = wrongNow();
          if (justPressed() && wrong.some((f) => !sending.wrong.has(f.field.key))) unmarkAll();
          else wrong.forEach((f) => unmark(markedEl(f)));
        }),
        ms,
      ),
    );
  }

  const fieldAt = (path: EventTarget[]) => found.find((f) => f.els.some((el) => path.includes(el))) ?? found.find((f) => path.includes(f.box));

  /** What changes next is the user's answer to the field they are at; lists and calendars can open far from it. */
  function touch(path: EventTarget[], elsewhere: boolean) {
    const at = fieldAt(path);
    if (at) lastKey = at.field.key;
    // A dialog with fields is the form itself.
    const inPopup = path.some((n) => n instanceof Element && n.matches(POPUP) && !found.some((f) => isInside(f.els[0]!, n)));
    if (lastKey && (at || inPopup)) recent.set(lastKey, Date.now());
    else if (elsewhere) recent.clear();
  }

  function pick(option: Element | null | undefined) {
    const at = found.find((f) => f.field.key === lastKey);
    const text = option ? optionText(option) : '';
    if (at?.field.type === 'combobox' && text && !NO_ANSWER.test(text)) picked.set(at.els[0]!, text);
  }

  /** "Next" or "Submit" of a form that the site has filled in. Not a login. */
  function isFilledForm(button: Element): boolean {
    const form = closest(button, `form, ${DIALOG}`);
    if (!form || form.querySelector('input[type="password"]')) return false;
    return found.filter((f) => isInside(f.els[0]!, form) && !isEmpty(f.field.answer) && f.field.answer !== false).length > 1;
  }

  function onEvent(ev: Event) {
    if (!ev.isTrusted) return;
    const path = ev.composedPath();
    switch (ev.type) {
      case 'focusin': // sites move the focus too: only a reading before the first change
        read();
        return;
      case 'pointerdown': {
        // Before the page handles it: "Next" takes the fields away.
        const button = path.find((n): n is Element => n instanceof Element && n.matches(BUTTON));
        read();
        if (button) pressed(button, fieldAt(path));
        touch(path, true);
        break;
      }
      case 'click': {
        pick(path.find((n): n is Element => n instanceof Element && n.matches('[role="option"]')));
        const at = fieldAt(path);
        const choice = at?.field.type === 'buttons' && at.els.slice(1).find((b) => path.includes(b));
        if (choice) picked.set(at.els[0]!, choice.innerText.trim());
        break;
      }
      case 'keydown': {
        const { key } = ev as KeyboardEvent;
        // A button pressed from the keyboard, as by the pointer: no pointerdown, and no submit when it is not a form's.
        const button = (key === 'Enter' || key === ' ') && !(ev as KeyboardEvent).repeat && path[0] instanceof Element && path[0].matches(BUTTON) ? path[0] : undefined;
        if (!found.length || button || key === 'Enter') read();
        if (button) pressed(button, fieldAt(path));
        if (key === 'Enter') {
          const el = path[0];
          const id = el instanceof Element && el.getAttribute('aria-activedescendant');
          if (id) pick(byId(el as Element, id));
          else if (el instanceof HTMLInputElement) maySend();
        }
        touch(path, false);
        break;
      }
      case 'drop': {
        const names = [...((ev as DragEvent).dataTransfer?.files ?? [])].map((f) => f.name);
        if (!names.length) return;
        read();
        const files = found.filter((f) => f.field.type === 'file');
        const target = files.find((f) => path.includes(f.box)) ?? files.find((f) => isEmpty(f.field.answer));
        if (!target) return;
        picked.set(target.els[0]!, names);
        lastKey = target.field.key;
        recent.set(lastKey, Date.now());
        read(); // a file dropped first begins the form, and its files belong to it
        void addFiles([...(ev as DragEvent).dataTransfer!.files]).catch(failed);
        break;
      }
      case 'change': { // now: sites clear a file field as soon as they have read it
        onUserChange(path);
        touch(path, false);
        const input = path[0];
        // Theirs, also the first option, or a slider where it stood.
        if (input instanceof HTMLSelectElement || (input instanceof HTMLInputElement && input.type === 'range')) picked.set(input, input.value);
        read();
        if (input instanceof HTMLInputElement && input.type === 'file') void addFiles([...(input.files ?? [])]).catch(failed);
        break;
      }
      case 'submit':
        read();
        press((ev as SubmitEvent).submitter?.textContent || 'submit', true);
        unmarkAll(); // sent, or refused: the page's own errors are to be seen
        break;
      case 'invalid': // the browser refused the press, with no submit; a script's checkValidity() is no press
        if (justPressed()) unmarkAll();
        return;
      case 'pagehide':
        read();
        return;
      default:
        if (ev.type === 'input') onUserChange(path);
        touch(path, false);
    }
    readLater();
  }

  /** A page we did not expect must not stop the recording, nor fill the log. */
  function guard<A extends unknown[]>(f: (...a: A) => void) {
    return (...a: A) => {
      try {
        f(...a);
      } catch (e) {
        const { name, message, stack } = e instanceof Error ? e : new Error();
        if (failures.has(name + stack)) return;
        failures.add(name + stack);
        post({ failed: name, stack: stack?.replace(message, '') });
      }
    };
  }

  const listener = guard(onEvent);
  /** A failure of the work an event began, as one of the event itself. */
  const failed = guard((e: unknown) => {
    throw e;
  });
  const events = ['focusin', 'pointerdown', 'click', 'keydown', 'input', 'change', 'drop', 'submit', 'invalid', 'pagehide'];

  function stop() {
    port = undefined;
    closeLetter();
    // The resume goes in again with the next panel; a list typed into may have been cleared since.
    for (const { field, els } of found) if (field.type === 'file' || field.type === 'combobox') picked.delete(els[0]!);
    unmarkAll();
    showOffers([], () => {});
    events.forEach((e) => removeEventListener(e, listener, true));
    timers.forEach(clearTimeout);
    state.active = false;
    try {
      browser.runtime.onConnect.removeListener(onConnect);
    } catch {} // the extension was reloaded
  }

  function onConnect(p: NonNullable<typeof port>) {
    if (p.name !== FORMS_PORT) return;
    clearTimeout(unused);
    if (!port) events.forEach((e) => addEventListener(e, listener, true));
    port = p;
    // The panel was closed.
    p.onDisconnect.addListener(() => port === p && stop());
    p.onMessage.addListener(guard((m: PanelMessage) => {
      if ('snapshot' in m) post({ snapshot: m.snapshot, html: pageMarkup() });
      else if ('onVacancy' in m) {
        if (onVacancy === m.onVacancy) return;
        onVacancy = m.onVacancy;
        offer();
        if (plan) void fill().catch(failed);
      } else if ('attach' in m) {
        // null: the tab left the vacancy (a one-page board shows another one here): no resume for what comes next.
        const before = resume;
        resume = m.attach ?? undefined;
        if (!resume) {
          if (attached) {
            takeOut(attached);
            attached = undefined;
            tellFilled();
          }
          return;
        }
        const { key, data } = resume;
        if (marked.get(key) === 'unknown') {
          // Its field was marked red before the resume came: tried again.
          tried.delete(key);
          marked.delete(key);
        } else if (before && before.data !== data) {
          // Accepted again after an edit: the new PDF always goes in, whatever the field has now (the user's decision,
          // 2026-12-22): many sites empty it once they took the file, so what they have cannot be seen. Into the input used
          // before, else the field of its key; not by the key when the form has more file fields of that name: with the
          // resume's gone, the letter's has its key.
          const named = (k: string) => k.replace(/ #\d+$/, '');
          const alone = (plan ?? []).filter((p) => p.type === 'file' && named(p.key) === named(key)).length < 2;
          const f = attached?.els[0]?.isConnected ? attached : alone ? scan(picked).find((x) => x.field.type === 'file' && x.field.key === key) : undefined;
          if (f) {
            putResume(f, resume);
            tellFilled();
          } else {
            if (alone) tried.delete(key); // not here now (another step): put in when it is back
            if (attached) {
              marked.delete(attached.field.key);
              attached = undefined; // the panel no longer says it is in the form
              tellFilled();
            }
          }
        }
        if (plan) void fill().catch(failed);
      } else if ('letter' in m) {
        if (m.letter?.key === letter?.key && m.letter?.text === letter?.text) return;
        const own = letter?.key;
        letter = m.letter ?? undefined;
        letterDeclined = false;
        closeLetter();
        plan = given && withLetter(given, letter);
        const typed = letterTyped?.els[0]?.isConnected && scan(picked).find((x) => x.els[0] === letterTyped!.els[0]);
        if (typed && typed.field.key !== letter?.key) {
          // Edited in the folder, or gone from it: the text typed too, unless the user changed it.
          const { key } = typed.field;
          if (!sameAnswer(typed.field.answer, filled.get(key) ?? '')) return;
          if (letter) {
            filled.set(key, letter.text);
            mark(typed, 'unsure', letterWhy());
          } else {
            // The field of "Enter manually" is known only here: kept for the next letter.
            if (key === own) letterTyped = undefined;
            forget(typed);
          }
          void fillField(typed, letter?.text ?? '', picked).then(() => (tellFilled(), read())).catch(failed);
        } else if (letter) {
          // Answered or marked red before the letter came: tried again (what the user wrote stays).
          tried.delete(letter.key);
          if (plan) void fill().catch(failed);
        } else if (letterAt) {
          takeOut(letterAt);
          letterAt = undefined;
          tellFilled();
        }
      } else if (!plan || m.again) {
        setLang(m.lang);
        told = false;
        // ✍ pressed: every field empty now is tried once more; not a file's, which many sites empty once they took it.
        if (m.again)
          for (const { field: { key, type } } of found) {
            if (type === 'file') continue;
            tried.delete(key);
            if (!filled.has(key)) marked.delete(key); // the user may have answered it since
          }
        given = m.fill;
        plan = withLetter(given, letter);
        resumeField = m.resumeField;
        void fill().catch(failed);
      }
    }));
    guard(() => read())();
  }

  const unused = setTimeout(stop, 10_000);
  browser.runtime.onConnect.addListener(onConnect);
}
