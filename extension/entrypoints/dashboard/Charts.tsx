import { locale, tr } from '../../../shared/i18n.ts';
import { templateLabel } from '../../../shared/analysis.ts';
import { type Resolution, type Share, type Vacancy, funnel, sentByDay, shares } from '../../lib/dashboard.ts';
import { resolutionLabel } from '../../lib/stage.ts';
import { RESOLUTIONS, focusLabel, percent, siteLabel } from './common.ts';

const DAYS = 14;

/** How the ended ones are drawn in the funnel: a refusal red, an offer green, the rest grey. */
const endColor = (r: Resolution) => (r === 'rejected' ? 'no' : r === 'offer' ? 'yes' : 'other');

/** How far the vacancies got; in colour, those that ended at each step, by how. */
export function Funnel({ list }: { list: Vacancy[] }) {
  const steps = funnel(list);
  const sent = steps[0]!.count;
  const max = Math.max(1, sent);
  const name = { sent: tr('Отклики', 'Applications'), answered: tr('Ответили', 'Answered'), interview: tr('Собеседования', 'Interviews') };
  const present = RESOLUTIONS.filter((r) => steps.some((s) => s.ended[r]));
  return (
    <div className="card">
      <h3>{tr('Воронка', 'Funnel')}</h3>
      <div className="small">{tr(`Из ${list.length} вакансий`, `Of ${list.length} vacancies`)}</div>
      <ol className="funnel">
        {steps.map(({ step, round, count, ended }) => {
          const label = round && round > 1 ? tr(`${round}-й раунд`, `Round ${round}`) : name[step];
          const share = step === 'sent' ? '' : percent(count, sent);
          const done = RESOLUTIONS.filter((r) => ended[r]);
          const endedCount = done.reduce((n, r) => n + ended[r]!, 0);
          const text = [`${label}: ${count}${share ? ` (${share})` : ''}`, ...done.map((r) => `${resolutionLabel(r)}: ${ended[r]}`)].join(', ');
          return (
            <li key={`${step}${round ?? ''}`} tabIndex={0} aria-label={text} title={text} className={round && round > 1 ? 'round' : undefined}>
              <span className="label">{label} <b>{count}</b>{share && <span className="muted"> · {share}</span>}</span>
              <span className="track">
                <span className="bar" style={{ width: `${(100 * count) / max}%` }}>
                  {count > endedCount && <span className="on" style={{ flexGrow: count - endedCount }} />}
                  {done.map((r) => <span key={r} className={endColor(r)} style={{ flexGrow: ended[r] }} />)}
                </span>
              </span>
              <span className="refused">{ended.rejected ? <>✕ {ended.rejected}</> : ''}</span>
            </li>
          );
        })}
      </ol>
      <div className="muted small legend">
        <span><span className="swatch on" /> {tr('в работе или дошли дальше', 'in progress or got further')}</span>
        {present.map((r) => <span key={r}><span className={`swatch ${endColor(r)}`} /> {resolutionLabel(r)}</span>)}
      </div>
      <div className="muted small">{tr('Цветом — чем закончилось на этом этапе. Проценты от числа откликов. Собеседование считается, даже если потом пришёл отказ.', 'In colour: how it ended at this step. Percentages are of the applications sent. An interview counts even if a rejection came after it.')}</div>
    </div>
  );
}

/** The applications sent on each of the last days. */
export function Days({ list }: { list: Vacancy[] }) {
  const days = sentByDay(list, DAYS);
  const max = Math.max(1, ...days.map((d) => d.count));
  const sum = (n: number) => days.slice(-n).reduce((s, d) => s + d.count, 0);
  const dayText = (d: Date) => d.toLocaleDateString(locale(), { day: '2-digit', month: '2-digit' });
  return (
    <div className="card">
      <h3>{tr('Отклики по дням', 'Applications by day')}</h3>
      <div className="small">{tr('Сегодня', 'Today')}: <b>{sum(1)}</b> · {tr('за 7 дней', 'in 7 days')}: <b>{sum(7)}</b></div>
      <ol className="days">
        {days.map(({ day, count }, i) => (
          <li key={i} tabIndex={0} aria-label={`${dayText(day)}: ${count}`}>
            <span className="tip">{dayText(day)}: <b>{count}</b></span>
            <span className="bar" style={{ height: `${(100 * count) / max}%` }} />
          </li>
        ))}
      </ol>
      <div className="row small muted axis"><span>{dayText(days[0]!.day)}</span><span>{tr('максимум', 'maximum')}: {Math.max(...days.map((d) => d.count))}</span><span>{dayText(days.at(-1)!.day)}</span></div>
    </div>
  );
}

/** Where the answers come from. */
export function Breakdown({ list }: { list: Vacancy[] }) {
  const groups: [string, Share[]][] = [
    [tr('Резюме', 'Resume'), shares(list, (v) => [v.template ? templateLabel(v.template) : tr('другое', 'other')])],
    [tr('Фокус', 'Focus'), shares(list, (v) => (!v.analysed ? [tr('без анализа', 'not analysed')] : v.focus.length ? v.focus.map(focusLabel) : [tr('без фокуса', 'none')]))],
    [tr('Сайт', 'Site'), shares(list, (v) => [siteLabel(v.site)])],
  ];
  return (
    <div className="card">
      <h3>{tr('Откуда приходят ответы', 'Where the answers come from')}</h3>
      <table className="small">
        <thead>
          <tr><th /><th>{tr('откликов', 'sent')}</th><th>{tr('ответили', 'answered')}</th><th>{tr('собес', 'interview')}</th><th>{tr('отказ', 'rejected')}</th></tr>
        </thead>
        {groups.map(([name, rows]) => (
          <tbody key={name}>
            <tr><th colSpan={5} className="muted">{name}</th></tr>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.key}</td><td>{r.sent}</td>
                <td>{r.answered}{r.answered > 0 && <span className="muted"> · {percent(r.answered, r.sent)}</span>}</td>
                <td>{r.interview}</td><td>{r.rejected}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      <div className="muted small">{tr('Вакансия с несколькими фокусами входит в каждый. Пока ответов мало, разница может быть случайной.', 'A vacancy with several focuses counts in each. While there are few answers, differences may be chance.')}</div>
    </div>
  );
}
