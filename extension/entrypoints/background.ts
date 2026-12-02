import { isEmptyTab } from '../lib/empty-tab.ts';
import { aboutRequest, handle, serveChat } from '../lib/engine.ts';
import { logProblem, onProblems, watchErrors } from '../lib/problems.ts';
import { BUILD_ID } from '../lib/version.ts';

export default defineBackground(() => {
  watchErrors();
  onProblems(() => void handle({ op: 'problems' }));

  // The panel is per tab: off by default, enabled only on tabs where the icon was clicked. Switching to
  // another tab (Gmail, ...) hides it; coming back shows that tab's own panel with its analysis.
  const disable = (tabId?: number) => browser.sidePanel.setOptions({ tabId, enabled: false }).catch(() => {});
  const disableGlobally = () => disable();
  browser.runtime.onInstalled.addListener(disableGlobally);
  browser.runtime.onStartup.addListener(disableGlobally);
  disableGlobally();

  const sync = () => handle({ op: 'sync' }).catch((e) => logProblem('memory not synced', e));
  browser.runtime.onInstalled.addListener(sync);
  browser.runtime.onStartup.addListener(sync);
  browser.runtime.onMessage.addListener((m, _sender, reply) => {
    if (m?.type !== 'engine') return;
    if (m.build !== BUILD_ID) return reply({ old: true, build: BUILD_ID });
    handle(m.request).then(
      (ok) => reply({ build: BUILD_ID, ok }),
      async (e) => {
        await logProblem(`background: ${m.request.op}`, e, aboutRequest(m.request)); // here, where the stack is; the page only shows it
        reply({ build: BUILD_ID, failed: e instanceof Error ? e.message : String(e) });
      },
    );
    return true; // replies later
  });

  browser.runtime.onConnect.addListener((port) => {
    if (port.name === 'chat') serveChat(port);
  });

  browser.action.onClicked.addListener((tab) => {
    if (tab.id === undefined) return;
    const tabId = tab.id;
    const dashboard = browser.runtime.getURL('/dashboard.html');
    if ((tab.pendingUrl || tab.url)?.startsWith(dashboard)) return void browser.runtime.sendMessage({ type: 'dashboard', tabId }).catch(() => {}); // brings it up to date
    if (isEmptyTab(tab)) {
      disable(tabId); // a panel left from the page the tab had before
      return void browser.tabs.update(tabId, { url: dashboard }).catch((e) => logProblem('dashboard not opened', e));
    }
    // No await before open(): it must run inside the click's user gesture.
    browser.sidePanel.setOptions({ tabId, path: `sidepanel.html?tabId=${tabId}`, enabled: true });
    browser.sidePanel.open({ tabId }).catch(() => {});
    // An already open panel of this tab re-analyses; a freshly opened one analyses on load.
    browser.runtime.sendMessage({ type: 'analyze', tabId }).catch(() => {});
  });
});
