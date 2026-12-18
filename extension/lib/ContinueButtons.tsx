// How to go on with an analysis: in the panel, and on the page of a vacancy.
import { useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import { continueSession } from './companion.ts';
import { logProblem } from './problems.ts';
import { loadSettings } from './settings.ts';
import { messageOf } from '../../shared/problems.ts';
import { ON_PHONE } from './platform.ts';

/** The chat about the analysis in a new tab, through the API (no companion needed). */
export function ChatButton({ id, label }: { id: string; label?: string }) {
  return (
    <button
      title={tr('Спросить модель об этом анализе в новой вкладке (через API-ключ)', 'Ask the model about this analysis in a new tab (with the API key)')}
      onClick={() => browser.tabs.create({ url: `${browser.runtime.getURL('/chat.html')}?id=${encodeURIComponent(id)}` })}
    >
      💬 {label ?? tr('Чат', 'Chat')}
    </button>
  );
}

/** What the companion's answer `how` says: where Claude was opened. */
export const openedIn = (how: string) =>
  how === 'desktop' ? tr('Открыто в Claude для Windows', 'Opened in Claude for Windows') : tr('Открыто в Windows Terminal', 'Opened in Windows Terminal');

/** Its message is shown next to it, or by the parent (`onMessage`). */
export function ContinueButton({ id, onMessage }: { id: string; onMessage?: (msg: string) => void }) {
  if (ON_PHONE) return null; // Claude for Windows opens on the laptop; the phone has the chat
  const [msg, setOwn] = useState('');
  const setMsg = onMessage ?? setOwn;
  return (
    <>
      <button
        className="primary"
        onClick={async () => {
          setMsg(tr('Открываю…', 'Opening…'));
          try {
            const s = await loadSettings();
            const r = await continueSession(s, id);
            setMsg(openedIn(r.how));
          } catch (e) {
            void logProblem('chat in Claude not opened', e, { sessionId: id });
            setMsg(messageOf(e));
          }
        }}
      >
        {tr('Продолжить в Claude', 'Continue in Claude')}
      </button>
      {msg && <span className="muted small">{msg}</span>}
    </>
  );
}
