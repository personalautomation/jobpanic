// "Duplicate: the same vacancy as…" (the user's decision, 2026-12-04): the user names the other row of the same vacancy,
// and the one without a folder joins the other's (`/sessions/:id/join`). The list is the dashboard's, from the browser.
import { ErrorBanner } from './CopyForClaude.tsx';
import { useState } from 'react';
import { sameCompany } from '../../shared/company.ts';
import { tr } from '../../shared/i18n.ts';
import { hostOf } from '../../shared/urls.ts';
import { fmtDate, statusLabel } from './ApplicationInfo.tsx';
import { useAction } from './action.ts';
import { type Application, joinVacancy } from './companion.ts';
import { hasWords } from '../../shared/similarity.ts';
import { type Vacancy, vacancies } from './dashboard.ts';
import { dashboard } from './engine-client.ts';
import { loadSettings } from './settings.ts';

/** `short`: a chip among the outcomes. */
export function JoinVacancy({ id, ids, company, short, onJoined }: { id: string; ids: string[]; company: string; short?: boolean; onJoined: (a: Application) => Promise<void> }) {
  const [all, setAll] = useState<Vacancy[] | null>(null);
  const [query, setQuery] = useState('');
  const load = useAction();
  const join = useAction();
  const mine = new Set(ids);
  const others = (all ?? []).filter((v) => !v.ids.some((x) => mine.has(x)) && v.id !== id);
  const searching = !!query.trim();
  const shown = others
    .filter((v) => (searching ? hasWords(query, v.company, v.title) : sameCompany(v.company, company)))
    .slice(0, 30);
  if (!all)
    return (
      <button
        disabled={load.busy}
        title={tr('Это та же вакансия, что другая строка (например, копия на LinkedIn и страница работодателя): объединить их', 'This is the same vacancy as another row (a LinkedIn copy and the employer’s page, say): join them')}
        onClick={() => void load.run('vacancies not listed', async () => setAll(vacancies(await dashboard(false))))}
      >
        🔗 {load.busy ? tr('Загружаю…', 'Loading…') : short ? tr('Та же, что…', 'Same as…') : tr('Дубликат: та же вакансия, что…', 'Duplicate: the same vacancy as…')}
        {load.error && <span className="muted small"> {load.error}</span>}
      </button>
    );
  return (
    <div className="chat-picker join">
      <div className="row">
        <b className="small">{tr('Та же вакансия, что:', 'The same vacancy as:')}</b>
        <input type="search" value={query} autoFocus placeholder={tr('Компания или позиция', 'Company or position')} onChange={(e) => setQuery(e.target.value)} />
        <button className="linklike" onClick={() => setAll(null)}>✕</button>
      </div>
      {!searching && <div className="muted small">{tr('Вакансии этой же компании; другие — через поиск.', 'Vacancies of the same company; others by the search.')}</div>}
      {shown.map((v) => (
        <div key={v.id} className="row small">
          <button
            disabled={join.busy}
            onClick={() =>
              void join.run('vacancies not joined', async () => {
                const { application } = await joinVacancy(await loadSettings(), id, v.id);
                await onJoined(application);
                setAll(null);
              })
            }
          >
            {tr('Это она', 'This one')}
          </button>
          <span>
            <b>{v.company}</b> · {v.title}
            <span className="muted"> · {v.appliedAt ? `${statusLabel('applied')} ${fmtDate(v.appliedAt, 'numeric')}` : fmtDate(v.last.at, 'numeric')}{v.links[0] ? ` · ${hostOf(v.links[0])}` : ''}</span>
          </span>
        </div>
      ))}
      {!shown.length && <div className="muted small">{tr('Ничего не найдено.', 'Nothing found.')}</div>}
      {join.error && <ErrorBanner small message={join.error} />}
    </div>
  );
}
