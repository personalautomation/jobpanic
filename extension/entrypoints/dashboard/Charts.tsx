import { Fragment } from 'react';
import { locale, tr } from '../../../shared/i18n.ts';
import { templateLabel } from '../../../shared/analysis.ts';
import type { Outcome } from '../../../shared/marks.ts';
import { type Resolution, type Share, type Vacancy, DAY, funnel, inContact, isDecided, shares, workByDay } from '../../lib/dashboard.ts';
import { resolutionLabel } from '../../lib/stage.ts';
import { RESOLUTIONS, focusLabel, percent, siteLabel } from './common.ts';

export const DAYS = 14;

/** An application with no answer for longer than this is drawn as a stop (the user's decision, 2026-12-08). */
const SILENT_DAYS = 30;
/** Those sent longer ago than this have mostly had their answer (44 of the first 47 came within it): only their shares say how it goes. */
const SETTLED_DAYS = 14;
/** Whole days since it was sent. */
const silentFor = (v: Vacancy) => Math.floor((Date.now() - Date.parse(v.appliedAt ?? v.last.at)) / DAY);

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
 * How far the vacancies got (the user's requests, 2026-12-08 and 2026-12-27), around a zero line: what stopped at each step on
 * the left, by how, and what went on on the right, with those still at the step lighter. Two parts, each with a scale of its
 * own: the user's choice (every vacancy: applied or not; those not decided yet are the table's filter), and what the companies
 * did with the applications: a live contact, each round. A refusal is no step: it is an end, at the step it came at.
 */
export function Funnel({ list }: { list: Vacancy[] }) {
  const steps = funnel(list);
  const input = list.length;
  const sent = steps[0]!.count;
  const refused = list.filter((v) => !v.sent && isDecided(v));
  const name = { sent: tr('Отклики', 'Applications'), contact: tr('Живой контакт', 'Live contact'), interview: tr('Собеседования', 'Interviews') };
  const stopped = (ended: Partial<Record<Resolution, number>>) =>
    RESOLUTIONS.filter((r) => r !== 'offer' && ended[r]).map((r) => ({ cls: endColor(r), n: ended[r]!, what: resolutionLabel(r) }));
  const going = tr('дальше', 'went on');
  // Of the applications (the user's request, 2026-12-08): no answer for over `SILENT_DAYS` is a stop too (an automatic
  // "received" is no answer), and of those still waiting, the ones with a "received" are told apart.
  const waiting = list.filter((v) => v.sent && !v.answered && !v.resolution);
  const silentAll = waiting.filter((v) => silentFor(v) > SILENT_DAYS).length;
  const receivedAll = waiting.filter((v) => v.received && silentFor(v) <= SILENT_DAYS).length;
  const choice: Row = {
      key: 'in', label: tr('Просмотрено', 'Looked at'), count: input, share: '',
      left: [{ cls: 'other', n: refused.length, what: tr('не стал откликаться', 'decided not to apply') }],
      // Not sent but going on (a draft, a letter or an interview: `turn`); the rest, not decided, are the table's filter.
      right: [{ cls: 'on', n: sent, what: tr('откликнулся', 'applied') }, { cls: 'wait', n: list.filter((v) => !isDecided(v) && v.turn).length, what: tr('в работе без отклика', 'going on, not sent') }],
  };
  const rows: Row[] = steps.map(({ step, round, count, ended }, i): Row => {
      const next = steps[i + 1]?.count ?? 0;
      const offer = ended.offer ?? 0;
      const last = i === steps.length - 1;
      const silent = step === 'sent' ? silentAll : 0;
      const received = step === 'sent' ? receivedAll : 0;
      const left = [...stopped(ended), ...(silent ? [{ cls: 'silent', n: silent, what: tr(`молчат больше ${SILENT_DAYS} дней`, `silent over ${SILENT_DAYS} days`) }] : [])];
      const still = count - next - offer - left.reduce((n, x) => n + x.n, 0) - received;
      const stillWhat = step === 'sent' ? tr('ждут ответа', 'waiting for an answer') : step === 'contact' ? tr('в переписке', 'in touch') : last ? tr('идёт процесс', 'in process') : tr('ждут следующего раунда', 'waiting for the next round');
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
    });
  const present = RESOLUTIONS.filter((r) => r !== 'offer' && steps.some((s) => s.ended[r]));
  const drawn = new Set([choice, ...rows].flatMap((r) => [...r.left, ...r.right]).filter((p) => p.n > 0).map((p) => p.cls));
  const settled = list.filter((v) => v.sent && silentFor(v) >= SETTLED_DAYS);
  const settledShare = (f: (v: Vacancy) => boolean) => percent(settled.filter(f).length, settled.length) || '0%';
  const side = (parts: Row['left'], cls: string, max: number) => {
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
      {/* One grid: the zero line is the same for both parts. */}
      <ol className="funnel">
      {([[tr('Мой отбор', 'My choice'), [choice], input], [tr('Что ответили компании', 'What the companies answered'), rows, sent]] as const).map(([title, part, most]) => (
        <Fragment key={title}>
        <li className="muted small part">{title}</li>
        {part.map((r) => {
          const text = [`${r.label}: ${r.count}${r.share ? ` (${r.share})` : ''}`, ...[...r.left, ...r.right].filter((p) => p.n > 0).map((p) => `${p.what}: ${p.n}`)].join(', ');
          const out = r.left.reduce((n, p) => n + p.n, 0);
          return (
            <li key={r.key} tabIndex={0} aria-label={text} title={text} className={r.round ? 'round' : undefined}>
              <span className="label">{r.label} <b>{r.count}</b>{r.share && <span className="muted"> · {r.share}</span>}</span>
              <span className="out muted small">{out > 0 ? `−${out}` : ''}</span>
              {side(r.left, 'left', Math.max(1, most))}
              {side(r.right, 'right', Math.max(1, most))}
            </li>
          );
        })}
        </Fragment>
      ))}
      </ol>
      {settled.length > 0 && (
        <div className="small">
          {tr(`Отправлено ${SETTLED_DAYS}+ дней назад`, `Sent ${SETTLED_DAYS}+ days ago`)}: <b>{settled.length}</b>. {tr('Живой контакт', 'Live contact')} <b>{settledShare(inContact)}</b>, {tr('отказ без него', 'refused without it')} <b>{settledShare((v) => !inContact(v) && v.resolution === 'rejected')}</b>, {tr('ни ответа, ни отказа', 'neither an answer nor a refusal')} <b>{settledShare((v) => !v.answered && !v.resolution)}</b>.
        </div>
      )}
      <div className="muted small legend">
        <span><span className="swatch on" /> {tr('пошли дальше', 'went on')}</span>
        {drawn.has('wait') && <span><span className="swatch wait" /> {tr('ждут ответа или раунда, в переписке', 'waiting for an answer or a round, in touch')}</span>}
        {drawn.has('got') && <span><span className="swatch got" /> {tr('автоответ «получено»', 'automatic “received”')}</span>}
        {drawn.has('silent') && <span><span className="swatch silent" /> {tr(`молчат больше ${SILENT_DAYS} дней`, `silent over ${SILENT_DAYS} days`)}</span>}
        {refused.length > 0 && <span><span className="swatch other" /> {tr('не стал откликаться', 'decided not to apply')}</span>}
        {present.map((r) => <span key={r}><span className={`swatch ${endColor(r)}`} /> {resolutionLabel(r)}</span>)}
        {steps.some((s) => s.ended.offer) && <span><span className="swatch yes" /> {resolutionLabel('offer')}</span>}
      </div>
      <div className="muted small">{tr('Слева от нуля — что отпало на этом шаге и как, справа — что пошло дальше. Живой контакт: написал человек (не с отказом) или позвали на собеседование, даже если потом отказали. «Отклики» — доля от просмотренных, остальное — от откликов. У двух частей свой масштаб. На свежие отклики ответить ещё не успели, поэтому судить лучше по отправленным давно.', 'Left of zero: what stopped at this step, and how; right: what went on. A live contact: a person wrote (not to refuse) or invited to an interview, even if a refusal came later. “Applications” is a share of those looked at, the rest of the applications. The two parts have their own scales. The fresh applications had no time to be answered: judge by those sent long ago.')}</div>
    </div>
  );
}

/**
 * Each of the last days: the vacancies the Hirify bot brought (the outline) and the user's work (filled: applications
 * sent, then the other decisions), which may be less or more than what came (the user's request, 2026-12-08).
 */
export function Days({ list, outcomes, arrivals }: { list: Vacancy[]; outcomes: Record<string, Outcome>; arrivals: string[] | null }) {
  const days = workByDay(list, outcomes, arrivals ?? [], DAYS);
  const done = (d: (typeof days)[number]) => d.sent + d.other;
  const peak = Math.max(...days.map((d) => Math.max(d.came, done(d))));
  const max = Math.max(1, peak);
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
      <div className="row small muted axis"><span>{dayText(days[0]!.day)}</span><span>{tr('максимум', 'maximum')}: {peak}</span><span>{dayText(days.at(-1)!.day)}</span></div>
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
          <tr><th /><th>{tr('откликов', 'sent')}</th><th>{tr('контакт', 'contact')}</th><th>{tr('собес', 'interview')}</th><th>{tr('отказ', 'rejected')}</th></tr>
        </thead>
        {groups.map(([name, rows]) => (
          <tbody key={name}>
            <tr><th colSpan={5} className="muted">{name}</th></tr>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.key}</td><td>{r.sent}</td>
                <td>{r.contact}{r.contact > 0 && <span className="muted"> · {percent(r.contact, r.sent)}</span>}</td>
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
