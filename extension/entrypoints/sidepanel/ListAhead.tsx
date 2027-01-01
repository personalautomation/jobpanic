// The line above the analysis while the tab is on LinkedIn's job search: its vacancies analysed ahead (lib/linkedin-list.ts).
import { type RefObject, useEffect, useRef, useState } from 'react';
import { tr } from '../../../shared/i18n.ts';
import { type ListRun, type ListState, followList } from '../../lib/linkedin-list.ts';
import { ErrorBanner } from '../../lib/CopyForClaude.tsx';

/** `own`: the address the panel analyses by itself, never analysed here too. */
export function ListAhead({ tabId, own }: { tabId: number; own: RefObject<string> }) {
  const [state, setState] = useState<ListState | null>(null);
  const run = useRef<ListRun>(undefined);
  useEffect(() => {
    const r = (run.current = followList(tabId, () => own.current, setState));
    return r.close;
  }, [tabId, own]);
  if (!state?.total) return null;
  const { total, done, failed, applied, working, stopped, resting, inTabs, error } = state;
  const left = total - done - failed - applied;
  return (
    <>
      {error && <ErrorBanner message={error} small />}
      <div className="banner small info" title={tr('Разбираю заранее все вакансии этой страницы поиска, описания беру с их публичных страниц LinkedIn. Оценка появляется на карточке; откройте вакансию и нажмите ↻, чтобы увидеть готовый разбор.', 'Every vacancy of this search page is analysed ahead, the descriptions come from their public LinkedIn pages. The score appears on the card; open a vacancy and press ↻ to see its analysis, ready.')}>
        {tr(`Вакансии на странице: разобрано ${done} из ${total - applied}`, `Vacancies on the page: ${done} of ${total - applied} analysed`)}
        {applied > 0 && tr(`, отклик уже был: ${applied}`, `, applied already: ${applied}`)}
        {failed > 0 && tr(`, не получилось: ${failed}`, `, failed: ${failed}`)}
        {inTabs && left > 0 && !stopped && tr('. Читаю в фоновых вкладках', '. Reading in background tabs')}{' '}
        {resting && left > 0 && !stopped && (
          <div className="sub">
            {tr('LinkedIn пока не отдаёт публичные страницы, пробую снова раз в 5 минут.', 'LinkedIn does not give its public pages for now, trying again every 5 minutes.')}{' '}
            <button className="linklike" title={tr('Каждая вакансия откроется в фоновой вкладке под вашим входом в LinkedIn, по одной, и закроется после чтения. LinkedIn увидит эти просмотры как ваши; он не одобряет автоматизацию, при частом использовании может ограничить аккаунт.', 'Each vacancy opens in a background tab with your LinkedIn login, one at a time, and is closed once read. LinkedIn sees these views as yours; it does not approve of automation and may limit an account when this is used often.')} onClick={() => run.current?.useTabs()}>
              {tr('Открывать вакансии во вкладках', 'Open the vacancies in tabs')}
            </button>
          </div>
        )}
        {stopped || (!left && failed > 0)
          ? (left > 0 || failed > 0) && <button className="linklike" onClick={() => run.current?.resume()}>{tr('Продолжить', 'Go on')}</button>
          : left > working && <button className="linklike" onClick={() => run.current?.stop()}>{tr('Остановить', 'Stop')}</button>}
      </div>
    </>
  );
}
