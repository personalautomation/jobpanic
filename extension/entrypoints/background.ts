import { decided, getHold, guardPage, releaseTab } from '../lib/decision.ts';
import { isEmptyTab } from '../lib/empty-tab.ts';
import { type Dashboard, runHere } from '../lib/engine-client.ts';
import { aboutRequest, handle, keepAwake, serveChat } from '../lib/engine.ts';
import { prefetchHirify } from '../lib/hirify-prefetch.ts';
import { logProblem, onProblems, watchErrors } from '../lib/problems.ts';
import { CODE } from '../lib/version.ts';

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
  // The Hirify queue read and analysed ahead (lib/hirify-prefetch.ts): at the start, then every 15 minutes.
  runHere(handle);
  const prefetch = () => void keepAwake(prefetchHirify).catch((e) => logProblem('Hirify prefetch', e));
  const schedule = () => browser.alarms.create('hirify-prefetch', { delayInMinutes: 1, periodInMinutes: 15 });
  browser.runtime.onInstalled.addListener(schedule);
  browser.runtime.onStartup.addListener(schedule);
  browser.alarms.onAlarm.addListener((a) => void (a.name === 'hirify-prefetch' && prefetch()));
  browser.runtime.onMessage.addListener((m, _sender, reply) => {
    if (m?.type === 'hirify-prefetch') return void prefetch();
    if (m?.type !== 'engine') return;
    if (m.build !== CODE) return reply({ old: true, build: CODE });
    handle(m.request).then(
      (ok) => reply({ build: CODE, ok }),
      async (e) => {
        await logProblem(`background: ${m.request.op}`, e, aboutRequest(m.request)); // here, where the stack is; the page only shows it
        reply({ build: CODE, failed: e instanceof Error ? e.message : String(e) });
      },
    );
    return true; // replies later
  });

  browser.runtime.onConnect.addListener((port) => {
    if (port.name === 'chat') serveChat(port);
  });

  // A vacancy analysed must get its outcome (lib/decision.ts): its tab closed without one opens its page again.
  browser.tabs.onRemoved.addListener(async (tabId) => {
    const hold = await getHold(tabId).catch(() => undefined);
    if (!hold) return;
    await releaseTab(tabId, false);
    try {
      if (await decided((await handle({ op: 'dashboard', refresh: false })) as Dashboard, hold)) return;
      await browser.tabs.create({ url: hold.reopen, active: true });
    } catch (e) {
      void logProblem('vacancy page not opened again', e);
    }
  });
  // Another page in a held tab (a step of the application): "Leave site?" there too.
  browser.tabs.onUpdated.addListener(async (tabId, info, tab) => {
    if (info.status !== 'complete' || !/^https?:/.test(tab.url ?? '')) return;
    const hold = await getHold(tabId).catch(() => undefined);
    // Decided meanwhile elsewhere (the dashboard, the vacancy's page): let it go.
    if (!hold) return;
    if (await decided((await handle({ op: 'dashboard', refresh: false })) as Dashboard, hold).catch(() => false)) return void releaseTab(tabId, false);
    void guardPage(tabId, true);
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
