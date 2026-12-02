// The panel's side of recording the forms the user fills in: while it is open, it keeps a recorder
// (lib/form-recorder.ts) in every frame of its tab. Its ports close with it, and the recorders stop.
import { withLog } from '../../shared/problems.ts';
import { OldBackground } from './engine-client.ts';
import { FORMS_PORT, type RecorderMessage } from './form-recorder.ts';
import { logProblem } from './problems.ts';

/** A page no extension can read, or one that is gone by now. */
const NO_PAGE = /cannot access|cannot be scripted|no tab with|no frame with|frame with id|no document|document .*(?:removed|not)|was (?:removed|closed)|error page/i;

export function watchForms(tabId: number, onForm: (m: Extract<RecorderMessage, { record: unknown }>) => void, onError: (e: unknown) => void): () => void {
  // A new build's panel before the extension is reloaded: Chrome still has the old manifest, without this permission.
  // An error thrown here would take the whole panel away, with its "Update" button.
  if (!browser.webNavigation) {
    onError(new OldBackground());
    return () => {};
  }

  const ports = new Map<string, ReturnType<typeof browser.tabs.connect>>();
  let closed = false;

  function connect(documentId: string) {
    if (closed || ports.has(documentId)) return;
    const port = browser.tabs.connect(tabId, { documentId, name: FORMS_PORT });
    ports.set(documentId, port);
    port.onDisconnect.addListener(() => {
      void browser.runtime.lastError; // read, or Chrome reports a page left at once as an error
      if (ports.get(documentId) === port) ports.delete(documentId);
    });
    port.onMessage.addListener((m: RecorderMessage) => {
      if ('record' in m) onForm(m);
      else void logProblem('form recorder', Object.assign(withLog(new Error(), m.failed), { stack: m.stack }));
    });
  }

  async function start(target: { allFrames: true } | { frameIds: number[] }) {
    try {
      const frames = await browser.scripting.executeScript({ target: { tabId, ...target }, files: ['/form-recorder.js'], injectImmediately: true });
      frames.forEach((f) => connect(f.documentId));
    } catch (e) {
      if (!closed && !NO_PAGE.test(e instanceof Error ? e.message : String(e))) onError(e);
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

  return () => {
    closed = true;
    browser.webNavigation.onDOMContentLoaded.removeListener(onFrame);
    browser.tabs.onUpdated.removeListener(onUpdated);
    ports.forEach((p) => p.disconnect());
    ports.clear();
  };
}
