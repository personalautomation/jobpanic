import { useEffect, useState } from 'react';
import { tr } from '../../../shared/i18n.ts';
import { messageOf } from '../../../shared/problems.ts';
import type { ScoreFeedback } from '../../../shared/score-feedback.ts';
import { reviewScoreFeedback } from '../../lib/companion.ts';
import { openedIn } from '../../lib/ContinueButtons.tsx';
import { logProblem } from '../../lib/problems.ts';
import { forgetScoreFeedback, watchScoreFeedback } from '../../lib/score-feedback.ts';
import { loadSettings } from '../../lib/settings.ts';

/**
 * "Разобрать фидбек": shown while comments on the score wait in the browser. The companion writes them into a folder of
 * their own and opens Claude there to correct the rules; the ones it got are forgotten here.
 */
export function ScoreFeedbackButton() {
  const [list, setList] = useState<ScoreFeedback[]>([]);
  const [msg, setMsg] = useState('');
  useEffect(() => watchScoreFeedback(setList), []);
  if (!list.length && !msg) return null;
  const review = async () => {
    setMsg(tr('Открываю…', 'Opening…'));
    try {
      const r = await reviewScoreFeedback(await loadSettings(), list);
      await forgetScoreFeedback(list);
      setMsg(`${openedIn(r.how)}: ${r.folder}`);
    } catch (e) {
      void logProblem('score feedback review not opened', e);
      setMsg(messageOf(e));
    }
  };
  return (
    <>
      {list.length > 0 && (
        <button title={tr('Ваши несогласия со скорингом: открыть по ним сессию Claude и поправить скоринг и другие промпты', 'Your disagreements with the score: open a Claude session on them to correct the score and other prompts')} onClick={() => void review()}>
          💬 {tr(`Разобрать фидбек (${list.length})`, `Review the feedback (${list.length})`)}
        </button>
      )}
      {msg && <span className="muted small">{msg}</span>}
    </>
  );
}
