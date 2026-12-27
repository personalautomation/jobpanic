// Application forms the user fills in: the questions and their answers, recorded in the page while the panel is
// open (extension/entrypoints/form-recorder.ts) and kept by the companion, to learn to fill them in later.

/** true/false: a single checkbox; a list: several choices, or the names of files. */
export type FormAnswer = string | string[] | boolean;

export interface FormField {
  /** Tells the fields of one record apart: section, question, type and their number on the page. */
  key: string;
  /** The last heading before the field. */
  section: string;
  question: string;
  /** text, email, textarea, select, combobox, radio, checkbox, checkboxes, buttons, file, ... */
  type: string;
  required: boolean;
  /** What can be chosen; of a list that loads its options, those seen while it was open. */
  options?: string[];
  hint?: string;
  answer: FormAnswer;
  /** The user changed it; otherwise the answer is the site's (a parsed resume, the profile, autofill). */
  byUser: boolean;
  /** How to find the field again: name, id, autocomplete, placeholder, data-automation-id, ... */
  attrs: Record<string, string>;
  /** What JobPanic put in from the prepared form (shared/form-prep.ts): an answer not equal to it was corrected by the user. */
  filled?: FormAnswer;
}

/** One form on one address, from the first answer on. A reload or another address begins a new one. */
export interface FormRecord {
  /** Made by the recorder: the same form sent again replaces itself. */
  id: string;
  startedAt: string;
  updatedAt: string;
  url: string;
  pageTitle: string;
  fields: FormField[];
  /** Presses of a button once the form had begun ("Next", "Submit"), in order; named by their number from 1. */
  presses?: FormPress[];
  /** The files put into its file fields. */
  files?: FormFile[];
}

/**
 * Collected to learn later how a site shows that an application was sent (nothing is concluded from them now): what
 * was pressed, the page after it, the tab's requests around it, and the files, to compare with the vacancy's resume.
 */
export interface FormPress {
  at: string;
  /** The button's text, cut short; `submit` when the form was sent without one (Enter). */
  text: string;
  url: string;
}

export interface FormFile {
  at: string;
  name: string;
  size: number;
  type: string;
  lastModified: number;
  /** Of the content; empty when it was too big to read. */
  sha256: string;
}

/** A request of the tab from 5 s before a press to 30 s after it. Values of its address and body are not kept. */
export interface FormRequest {
  /** Chrome's requestId. */
  id: string;
  at: string;
  method: string;
  /** The path and the query's keys as they are; of its values only an operation's name (`op`, `operation`, `operationName`, any case): the others can be answers or tokens. */
  url: string;
  /** main_frame, xmlhttprequest, ping, ... */
  kind: string;
  status?: number;
  error?: string;
  /** content-type of the request and of the answer. */
  sent?: string;
  got?: string;
  /** Of the body: its size, the names of its form fields, the file names and GraphQL operations in it. */
  body?: { size: number; keys?: string[]; files?: string[]; operations?: string[] };
}

/** Markup of each step of the form, by its number from 1: without scripts and typed values. Sent only when it changes. */
export type FormPages = Record<string, string>;

/** The analysis the panel showed while the form was filled in. */
export interface FormOwner {
  /** Session id or clientId. */
  id: string;
  company: string;
  title: string;
}

/** The page some seconds after a press, by `<press>-<seconds>` (`2-10`): only when it differs from the one before. */
export type FormAfter = Record<string, string>;

/** What waits for the companion. No owner: no analysis in the panel. */
export interface SavedForm {
  record: FormRecord;
  pages: FormPages;
  after?: FormAfter;
  network?: FormRequest[];
  owner?: FormOwner;
}

/** By id: a later look at a request has its status. */
export function mergeRequests(old: FormRequest[] = [], add: FormRequest[] = []): FormRequest[] {
  const all = new Map(old.map((r) => [r.id, r]));
  for (const r of add) all.set(r.id, { ...all.get(r.id), ...r });
  return [...all.values()].sort((a, b) => a.at.localeCompare(b.at));
}

/** A field as it is on the page now. */
export type SeenField = Omit<FormField, 'byUser'> & {
  /** Not as the page had it when it was last read. Otherwise what was kept stays (the site may have cleared it since). */
  changed: boolean;
  /** The user was at this field just now: what changed in it is their change, also when it is now empty. */
  now: boolean;
  /** The last field the user was at. */
  last: boolean;
};

export const isEmpty = (a: FormAnswer) => a === '' || (Array.isArray(a) && !a.length);
export const sameAnswer = (a?: FormAnswer, b?: FormAnswer) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The fields with what is on the page now. Those that are gone stay: they are an earlier step. An answer the site
 * itself cleared stays too (forms are often reset once they are sent), and so does the name of a file: sites
 * clear its field as soon as they have read it. A field seen for the first time has no change by the user yet:
 * the page is read before they can change anything.
 */
export function mergeFields(old: FormField[], seen: SeenField[]): FormField[] {
  const now = new Map(seen.map((f) => [f.key, f]));
  const merge = ({ changed: moved, now: isNow, last, ...f }: SeenField, was?: FormField): FormField => {
    if (!was) return { ...f, byUser: false };
    const options = f.options?.length ? f.options : was.options;
    const changed = moved && !sameAnswer(f.answer, was.answer);
    // A checkbox the site switched off is the same as a text it cleared.
    const cleared = changed && (isEmpty(f.answer) || (f.answer === false && was.answer === true));
    const keep = cleared && (!isNow || f.type === 'file');
    // `filled` is known only to the panel that put it in: kept when the next one does not have it.
    return { ...(was.filled !== undefined && { filled: was.filled }), ...f, ...(options && { options }), answer: changed && !keep ? f.answer : was.answer, byUser: was.byUser || (changed && !keep && (isNow || last)) };
  };
  const known = new Set(old.map((f) => f.key));
  return [
    ...old.map((f) => (now.has(f.key) ? merge(now.get(f.key)!, f) : f)),
    ...seen.filter((f) => !known.has(f.key)).map((f) => merge(f)),
  ];
}

/** Gives the fields of a page their keys. The number tells apart equal ones (a second "Company" of the work history). */
export function withKeys<T extends Pick<FormField, 'section' | 'question' | 'type'>>(fields: T[]): (T & { key: string })[] {
  const count = new Map<string, number>();
  return fields.map((f) => {
    const base = [f.section, f.question, f.type].join(' | ');
    const n = (count.get(base) ?? 0) + 1;
    count.set(base, n);
    return { ...f, key: n > 1 ? `${base} #${n}` : base };
  });
}

export const answerText = (a: FormAnswer): string => (Array.isArray(a) ? a.join('; ') : typeof a === 'boolean' ? (a ? '☑' : '☐') : a);

const isAnswer = (v: unknown): v is FormAnswer =>
  typeof v === 'string' || typeof v === 'boolean' || (Array.isArray(v) && v.every((x) => typeof x === 'string'));
const isText = (v: unknown): v is string => typeof v === 'string';
const isDate = (v: unknown): v is string => isText(v) && !Number.isNaN(Date.parse(v));

/** id and the numbers of the pages become parts of file names. */
export function isSavedForm(v: any): v is SavedForm {
  const r = v?.record;
  const list = (x: unknown, ok: (e: any) => boolean) => x === undefined || (Array.isArray(x) && x.every(ok));
  const pages = (x: unknown, name: RegExp) => !!x && typeof x === 'object' && Object.entries(x).every(([n, html]) => name.test(n) && isText(html));
  return (
    isText(r?.id) && /^[\w-]{8,64}$/.test(r.id) && isDate(r.startedAt) && isDate(r.updatedAt) && isText(r.url) && isText(r.pageTitle) &&
    Array.isArray(r.fields) &&
    r.fields.every((f: any) =>
      [f?.key, f?.section, f?.question, f?.type].every(isText) && isAnswer(f.answer) && typeof f.byUser === 'boolean' &&
      list(f.options, isText)) &&
    list(r.presses, (p) => isDate(p?.at) && isText(p.text) && isText(p.url)) &&
    list(r.files, (f) => isText(f?.name) && typeof f.size === 'number' && isText(f.sha256)) &&
    pages(v.pages, /^\d{1,3}$/) &&
    (v.after === undefined || pages(v.after, /^\d{1,3}-\d{1,3}$/)) &&
    list(v.network, (q) => isText(q?.id) && isDate(q.at) && isText(q.url) && isText(q.method) && isText(q.kind)) &&
    (v.owner === undefined || [v.owner?.id, v.owner?.company, v.owner?.title].every(isText))
  );
}
