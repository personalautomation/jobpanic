// The panel's side of recording the forms the user fills in: while it is open, it keeps a recorder
// (lib/form-recorder.ts) in every frame of its tab. Its ports close with it, and the recorders stop.
import { messageOf, withLog } from '../../shared/problems.ts';
import { OldBackground } from './engine-client.ts';
import type { FormAfter, FormRequest } from '../../shared/forms.ts';
import { type Confidence, type PreparedField, type LetterText, type PreparedForm, type ResumeFile, resumeFieldOf } from '../../shared/form-prep.ts';
import { getLang } from '../../shared/i18n.ts';
import { FORMS_PORT, type PanelMessage, type RecorderMessage } from './form-recorder.ts';
import { watchTraffic } from './form-traffic.ts';
import { logProblem } from './problems.ts';
import { ON_PHONE } from './platform.ts';

/** A page no extension can read, or one that is gone by now. */
const NO_PAGE = /cannot access|cannot be scripted|no tab with|no frame with|frame with id|no document|document .*(?:removed|not)|was (?:removed|closed)|error page/i;

/** After a press: when the page is read again, in seconds. */
const AFTER_S = [2, 10, 30];
/** The tab's requests from this long before a press. */
const BEFORE_MS = 5000;
const SNAPSHOT_WAIT_MS = 3000;

/** What followed a press in a form: the page, when it changed, and the tab's requests so far. */
export type OnAfter = (recordId: string, after: FormAfter, network: FormRequest[]) => void;

/** What the frames filled in from the prepared form, all of them together; `resume`: the name of the resume put into its field. */
export type OnFilled = (counts: Record<Confidence, number>, resume?: string) => void;

/** Stops the recorders; `fill` gives every frame, later ones too, the prepared answers (`again`, ✍: in place of those before, the empty fields tried once more); `onVacancy`: false when the tab left it, nothing is filled in there. */
export type FormsWatch = (() => void) & { fill: (form: PreparedForm, again?: boolean) => void; onVacancy: (on: boolean) => void; attach: (file: ResumeFile | undefined) => void; letter: (letter: LetterText | undefined) => void };

const NO_WATCH: FormsWatch = Object.assign(() => {}, { fill: () => {}, onVacancy: () => {}, attach: () => {}, letter: () => {} });

type Port = ReturnType<typeof browser.tabs.connect>;

export function watchForms(
  tabId: number,
  onForm: (m: Extract<RecorderMessage, { record: unknown }>) => void,
  onError: (e: unknown) => void,
  onAfter: OnAfter = () => {},
  onFilled: OnFilled = () => {},
): FormsWatch {
  // The phone has no job page to watch: its forms are answers to copy (docs/mobile.md).
  if (ON_PHONE) return NO_WATCH;
  // A new build's panel before the extension is reloaded: Chrome still has the old manifest, without this permission.
  // An error thrown here would take the whole panel away, with its "Update" button.
  if (!browser.webNavigation) {
    onError(new OldBackground());
    return NO_WATCH;
  }
  let plan: { fill: PreparedField[]; resumeField?: string } | undefined;
  let resume: ResumeFile | undefined;
  let letter: LetterText | undefined;
  let onVacancy = true;
  /** Of each document, what it filled in. */
  const filled = new Map<string, { counts: Record<Confidence, number>; resume?: string }>();
  const tellFilled = () => {
    const all = { sure: 0, unsure: 0, unknown: 0 };
    for (const { counts } of filled.values()) for (const k of Object.keys(all) as Confidence[]) all[k] += counts[k];
    onFilled(all, [...filled.values()].find((f) => f.resume)?.resume);
  };
  const send = (port: Port, m: PanelMessage) => {
    try {
      port.postMessage(m);
    } catch {} // the page was left just now
  };
  const give = (port: Port) => {
    if (!onVacancy) send(port, { onVacancy: false });
    if (plan) send(port, { ...plan, lang: getLang() });
    if (resume) send(port, { attach: resume });
    if (letter) send(port, { letter });
  };

  const ports = new Map<string, Port>();
  /** The document in each frame now: after a press the page is often another one. */
  const frames = new Map<number, Port>();
  const snapshots = new Map<string, (html: string) => void>();
  /** Of each form the last page read after a press: the same one again is not kept. */
  const lastAfter = new Map<string, string>();
  /** Of each request passed on to a form (`<form>|<request>`), what it was then. */
  const passed = new Map<string, string>();
  const timers: ReturnType<typeof setTimeout>[] = [];
  const traffic = watchTraffic(tabId);
  let closed = false;

  /** The page in this frame now, or in the tab's own when the frame is gone; empty when it does not answer. */
  function snapshot(frameId: number): Promise<string> {
    const port = frames.get(frameId) ?? frames.get(0);
    if (!port) return Promise.resolve('');
    const id = crypto.randomUUID();
    return new Promise((resolve) => {
      const done = (html: string) => {
        snapshots.delete(id);
        resolve(html);
      };
      snapshots.set(id, done);
      timers.push(setTimeout(() => done(''), SNAPSHOT_WAIT_MS));
      try {
        port.postMessage({ snapshot: id } satisfies PanelMessage);
      } catch {
        done(''); // the page was left just now
      }
    });
  }

  function afterPress(recordId: string, n: number, frameId: number) {
    const at = Date.now();
    for (const s of AFTER_S)
      timers.push(setTimeout(async () => {
        const html = await snapshot(frameId);
        if (closed) return;
        const changed = html && html !== lastAfter.get(recordId);
        if (changed) lastAfter.set(recordId, html);
        // Only the requests new to this form since the reading before, or changed since: they are merged by id.
        const network = traffic.between(at - BEFORE_MS, at + s * 1000).filter((r) => {
          const key = `${recordId}|${r.id}`;
          const now = JSON.stringify(r);
          if (passed.get(key) === now) return false;
          passed.set(key, now);
          return true;
        });
        onAfter(recordId, changed ? { [`${n}-${s}`]: html } : {}, network);
      }, s * 1000));
  }

  function connect(documentId: string, frameId: number) {
    if (closed || ports.has(documentId)) return;
    const port = browser.tabs.connect(tabId, { documentId, name: FORMS_PORT });
    ports.set(documentId, port);
    frames.set(frameId, port);
    port.onDisconnect.addListener(() => {
      void browser.runtime.lastError; // read, or Chrome reports a page left at once as an error
      if (ports.get(documentId) === port) ports.delete(documentId);
      if (frames.get(frameId) === port) frames.delete(frameId);
      // The page is gone, and the file in it: no longer "the resume is in the form".
      const was = filled.get(documentId);
      if (was?.resume) {
        was.resume = undefined;
        tellFilled();
      }
    });
    give(port);
    port.onMessage.addListener((m: RecorderMessage) => {
      if ('record' in m) {
        onForm(m);
        if (m.pressed) afterPress(m.record.id, m.pressed, frameId);
      } else if ('snapshot' in m) snapshots.get(m.snapshot)?.(m.html);
      else if ('filled' in m) {
        filled.set(documentId, { counts: m.filled, resume: m.resume });
        tellFilled();
      } else void logProblem('form recorder', Object.assign(withLog(new Error(), m.failed), { stack: m.stack }));
    });
  }

  async function start(target: { allFrames: true } | { frameIds: number[] }) {
    try {
      const found = await browser.scripting.executeScript({ target: { tabId, ...target }, files: ['/form-recorder.js'], injectImmediately: true });
      found.forEach((f) => connect(f.documentId, f.frameId));
    } catch (e) {
      if (!closed && !NO_PAGE.test(messageOf(e))) onError(e);
    }
  }

  const onFrame = (d: { tabId: number; frameId: number }) => {
    if (d.tabId === tabId) void start({ frameIds: [d.frameId] });
  };
  // "Back" shows a page as it was left, without loading it again.
  const onUpdated = (id: number, info: { status?: string }) => {
    if (id === tabId && info.status === 'complete') void start({ allFrames: true });
  };
  browser.webNavigation.onDOMContentLoaded.addListener(onFrame);
  browser.tabs.onUpdated.addListener(onUpdated);
  void start({ allFrames: true });

  const stop = () => {
    closed = true;
    browser.webNavigation.onDOMContentLoaded.removeListener(onFrame);
    browser.tabs.onUpdated.removeListener(onUpdated);
    ports.forEach((p) => p.disconnect());
    ports.clear();
    frames.clear();
    timers.forEach(clearTimeout);
    traffic.stop();
  };
  return Object.assign(stop, {
    fill: (form: PreparedForm, again = false) => {
      if (plan && !again) return; // one form a panel: the first one found for this tab
      plan = { fill: form.fields ?? [], resumeField: resumeFieldOf(form) };
      ports.forEach((port) => send(port, { ...plan!, lang: getLang(), again }));
    },
    onVacancy: (on: boolean) => {
      onVacancy = on;
      ports.forEach((port) => send(port, { onVacancy: on }));
    },
    /** The approved resume, after the plan (each frame attaches it once, and again when a later accept made another PDF); undefined: the tab left its vacancy's form. */
    attach: (file: ResumeFile | undefined) => {
      resume = file;
      ports.forEach((port) => send(port, { attach: file ?? null }));
    },
    /** The cover letter, for its field; undefined as for the resume. */
    letter: (l: LetterText | undefined) => {
      letter = l;
      ports.forEach((port) => send(port, { letter: l ?? null }));
    },
  });
}
