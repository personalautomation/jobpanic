// Pages shown inside the Hirify window (the original posting, Hirify's own page): many job sites forbid being shown in
// another page (X-Frame-Options, CSP frame-ancestors). For the frames of this one tab only, those headers are taken
// away (a session rule, gone when Chrome closes). An old background (before the permission) has no such API: the
// frame may stay empty there, and "Open in a Chrome tab" still works.
import { logProblem } from './problems.ts';

export async function allowFramesHere(): Promise<void> {
  const dnr = browser.declarativeNetRequest as typeof browser.declarativeNetRequest | undefined;
  const tab = await browser.tabs.getCurrent().catch(() => undefined);
  if (!dnr?.updateSessionRules || !tab?.id) return;
  await dnr
    .updateSessionRules({
      removeRuleIds: [tab.id],
      addRules: [{
        id: tab.id,
        condition: { tabIds: [tab.id], resourceTypes: ['sub_frame'] },
        action: {
          type: 'modifyHeaders',
          responseHeaders: [
            { header: 'x-frame-options', operation: 'remove' },
            { header: 'content-security-policy', operation: 'remove' },
          ],
        },
      }],
    })
    .catch((e) => logProblem('frames not allowed in the Hirify window', e));
}
