import { locale, tr } from '../../../shared/i18n.ts';
import { templateLabel } from '../../../shared/analysis.ts';
import type { Outcome } from '../../../shared/marks.ts';
import { type Resolution, type Share, type Vacancy, funnel, isDecided, shares, workByDay } from '../../lib/dashboard.ts';
import { resolutionLabel } from '../../lib/stage.ts';
import { RESOLUTIONS, focusLabel, percent, siteLabel } from './common.ts';

export const DAYS = 14;

/** An application with no answer for longer than this is drawn as a stop (the user's decision, 2026-12-08). */
const SILENT_DAYS = 30;
/** Whole days since it was sent. */
const silentFor = (v: Vacancy) => Math.floor((Date.now() - Date.parse(v.appliedAt ?? v.last.at)) / 86_400_000);

/** How the ended ones are drawn in the funnel: a refusal red, an offer green, the rest grey. */
const endColor = (r: Resolution) => (r === 'rejected' ? 'no' : r === 'offer' ? 'yes' : 'other');

/** A row of the funnel: what dropped out at it (left of the zero line) and what went on (right). */
interface Row {
  key: string;
  label: string;
  count: number;
  share: string;
  round?: boolean;
  /** Left: those that stopped here, by how (an offer is no stop: it is on the right, in green). */
  left: { cls: string; n: number; what: string }[];
  /** Right: those that went on to the next row, an offer, and those still here (lighter). */
  right: { cls: string; n: number; what: string }[];
}

/**
 * How far the vacancies got (the user's requests, 2026-12-08): every vacancy, the applications, the answers, each round;
 * around a zero line, what stopped at each step on the left, by how (of those in: decided not to apply), and what went
 * on on the right, with those still at the step lighter (those not decided yet are the table's filter).
 */
export function Funnel({ list }: { list: Vacancy[] }) {
  const steps = funnel(list);
  const input = list.length;
  const sent = steps[0]!.count;
  const refused = list.filter((v) => !v.sent && isDecided(v));
  const max = Math.max(1, input);
  const name = { sent: tr('Отклики', 'Applications'), answered: tr('Ответили', 'Answered'), interview: tr('Собеседования', 'Interviews') };
  const stopped = (ended: Partial<Record<Resolution, number>>) =>
    RESOLUTIONS.filter((r) => r !== 'offer' && ended[r]).map((r) => ({ cls: endColor(r), n: ended[r]!, what: resolutionLabel(r) }));
  const going = tr('дальше', 'went on');
  const rows: Row[] = [
    {
      key: 'in', label: tr('На входе', 'In'), count: input, share: '',
      left: [{ cls: 'other', n: refused.length, what: tr('не стал откликаться', 'decided not to apply') }],
      // Not sent but going on (a draft, a letter or an interview: `turn`); the rest, not decided, are the table's filter.
      right: [{ cls: 'on', n: sent, what: tr('откликнулся', 'applied') }, { cls: 'wait', n: list.filter((v) => !v.sent && !isDecided(v) && v.turn).length, what: tr('в работе без отклика', 'going on, not sent') }],
    },
    ...steps.map(({ step, round, count, ended }, i): Row => {
      const next = steps[i + 1]?.count ?? 0;
      const offer = ended.offer ?? 0;
      const last = i === steps.length - 1;
      // Of the applications (the user's request, 2026-12-08): no answer for over `SILENT_DAYS` is a stop too (an automatic
      // "received" is no answer), and of those still waiting, the ones with a "received" are told apart.
      const waiting = step === 'sent' ? list.filter((v) => v.sent && !v.answered && !v.resolution) : [];
      const silent = waiting.filter((v) => silentFor(v) > SILENT_DAYS).length;
      const received = waiting.filter((v) => v.received && silentFor(v) <= SILENT_DAYS).length;
      const left = [...stopped(ended), ...(silent ? [{ cls: 'silent', n: silent, what: tr(`молчат больше ${SILENT_DAYS} дней`, `silent over ${SILENT_DAYS} days`) }] : [])];
      const still = count - next - offer - left.reduce((n, x) => n + x.n, 0) - received;
      const stillWhat = step === 'sent' ? tr('ждут ответа', 'waiting for an answer') : step === 'answered' ? tr('ждут собеса', 'waiting for an interview') : last ? tr('идёт процесс', 'in process') : tr('ждут следующего раунда', 'waiting for the next round');
      return {
        key: `${step}${round ?? ''}`,
        label: round && round > 1 ? tr(`${round}-й раунд`, `Round ${round}`) : name[step],
        count,
        share: step === 'sent' ? percent(count, input) : percent(count, sent),
        round: !!round && round > 1,
        left,
        right: [
          { cls: 'on', n: next, what: going },
          { cls: 'yes', n: offer, what: resolutionLabel('offer') },
          { cls: 'got', n: received, what: tr('автоответ «получено»', 'automatic “received”') },
          { cls: 'wait', n: still, what: stillWhat },
        ],
      };
    }),
  ];
  const present = RESOLUTIONS.filter((r) => r !== 'offer' && steps.some((s) => s.ended[r]));
  const side = (parts: Row['left'], cls: string) => {
    const shown = parts.filter((p) => p.n > 0);
    const total = shown.reduce((n, p) => n + p.n, 0);
    return (
      <span className={`side ${cls}`}>
        {total > 0 && <span className="bar" style={{ width: `${(100 * total) / max}%` }}>{shown.map((p) => <span key={p.what} className={p.cls} style={{ flexGrow: p.n }} />)}</span>}
      </span>
    );
  };
  return (
    <div className="card">
      <h3>{tr('Воронка', 'Funnel')}</h3>
      <ol className="funnel">
        {rows.map((r) => {
          const text = [`${r.label}: ${r.count}${r.share ? ` (${r.share})` : ''}`, ...[...r.left, ...r.right].filter((p) => p.n > 0).map((p) => `${p.what}: ${p.n}`)].join(', ');
          const out = r.left.reduce((n, p) => n + p.n, 0);
          return (
            <li key={r.key} tabIndex={0} aria-label={text} title={text} className={r.round ? 'round' : undefined}>
              <span className="label">{r.label} <b>{r.count}</b>{r.share && <span className="muted"> · {r.share}</span>}</span>
              <span className="out muted small">{out > 0 ? `−${out}` : ''}</span>
              {side(r.left, 'left')}
              {side(r.right, 'right')}
            </li>
          );
        })}
      </ol>
      <div className="muted small legend">
        <span><span className="swatch on" /> {tr('пошли дальше', 'went on')}</span>
        {rows.some((r) => r.right.some((p) => p.cls === 'wait' && p.n > 0)) && <span><span className="swatch wait" /> {tr('ждут ответа, собеса, раунда; в работе', 'waiting: an answer, an interview, a round; going on')}</span>}
        {rows.some((r) => r.right.some((p) => p.cls === 'got' && p.n)) && <span><span className="swatch got" /> {tr('автоответ «получено»', 'automatic “received”')}</span>}
        {rows.some((r) => r.left.some((p) => p.cls === 'silent')) && <span><span className="swatch silent" /> {tr(`молчат больше ${SILENT_DAYS} дней`, `silent over ${SILENT_DAYS} days`)}</span>}
        {refused.length > 0 && <span><span className="swatch other" /> {tr('не стал откликаться', 'decided not to apply')}</span>}
        {present.map((r) => <span key={r}><span className={`swatch ${endColor(r)}`} /> {resolutionLabel(r)}</span>)}
        {steps.some((s) => s.ended.offer) && <span><span className="swatch yes" /> {resolutionLabel('offer')}</span>}
      </div>
      <div className="muted small">{tr('Слева от нуля — что отпало на этом шаге и как, справа — что пошло дальше. Автоответ «резюме получено» ответом не считается. «Отклики» — доля от входа, остальное — от откликов. Собеседование считается, даже если потом пришёл отказ.', 'Left of zero: what stopped at this step, and how; right: what went on. An automatic “application received” is no answer. “Applications” is a share of those in, the rest of the applications. An interview counts even if a rejection came after it.')}</div>
    </div>
  );
}

/**
 * Each of the last days: the vacancies the Hirify bot brought (the outline) and the user's work (filled: applications
 * sent, then the other decisions), which may be less or more than what came (the user's request, 2026-12-08).
 */
export function Days({ list, outcomes, arrivals }: { list: Vacancy[]; outcomes: Record<string, Outcome>; arrivals: string[] | null }) {
  const days = workByDay(list, outcomes, DAYS).map((d) => ({ ...d, came: arrivals ? arrivals.filter((at) => new Date(at).toDateString() === d.day.toDateString()).length : 0 }));
  const done = (d: (typeof days)[number]) => d.sent + d.other;
  const max = Math.max(1, ...days.map((d) => Math.max(d.came, done(d))));
  const sum = (n: number, f: (d: (typeof days)[number]) => number) => days.slice(-n).reduce((s, d) => s + f(d), 0);
  const dayText = (d: Date) => d.toLocaleDateString(locale(), { day: '2-digit', month: '2-digit' });
  const line = (n: number) => (
    <>
      {tr('откликов', 'applications')} <b>{sum(n, (d) => d.sent)}</b>, {tr('решено', 'decided')} <b>{sum(n, done)}</b>
      {arrivals && <> {tr('из', 'of')} <b>{sum(n, (d) => d.came)}</b> {tr('пришедших', 'that came')}</>}
    </>
  );
  const pct = (n: number) => `${(100 * n) / max}%`;
  return (
    <div className="card">
      <h3>{tr('Отклики по дням', 'Applications by day')}</h3>
      <div className="small">{tr('Сегодня', 'Today')}: {line(1)}</div>
      <div className="small">{tr('За 7 дней', 'In 7 days')}: {line(7)}</div>
      <ol className="days">
        {days.map((d, i) => {
          const text = `${dayText(d.day)}: ${arrivals ? `${tr('пришло', 'came')} ${d.came}, ` : ''}${tr('решено', 'decided')} ${done(d)} (${tr('откликов', 'applications')} ${d.sent}, ${tr('без отклика', 'without one')} ${d.other})`;
          return (
            <li key={i} tabIndex={0} aria-label={text}>
              <span className="tip">{text}</span>
              {arrivals && d.came > 0 && <span className="came" style={{ height: pct(d.came) }} />}
              <span className="done" style={{ height: pct(done(d)) }}>
                {d.other > 0 && <span className="other" style={{ flexGrow: d.other }} />}
                {d.sent > 0 && <span className="on" style={{ flexGrow: d.sent }} />}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="row small muted axis"><span>{dayText(days[0]!.day)}</span><span>{tr('максимум', 'maximum')}: {Math.max(...days.map((d) => Math.max(d.came, done(d))))}</span><span>{dayText(days.at(-1)!.day)}</span></div>
      <div className="muted small legend">
        <span><span className="swatch on" /> {tr('отклики', 'applications')}</span>
        <span><span className="swatch other" /> {tr('решено без отклика', 'decided without applying')}</span>
        {arrivals && <span><span className="swatch came" /> {tr('пришло от бота Hirify', 'came from the Hirify bot')}</span>}
      </div>
      {!arrivals && <div className="muted small">{tr('Сколько вакансий пришло, видно, когда компаньон включён и вход в Telegram выполнен.', 'How many vacancies came shows when the companion is on and Telegram is signed in.')}</div>}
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
