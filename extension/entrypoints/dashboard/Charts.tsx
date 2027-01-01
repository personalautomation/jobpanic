import { Fragment, type ReactNode } from 'react';
import { locale, q, tr } from '../../../shared/i18n.ts';
import { templateLabel } from '../../../shared/analysis.ts';
import type { Outcome } from '../../../shared/marks.ts';
import { type Resolution, type ShareCount, type Vacancy, DAY, SHARE_COUNTS, SILENT_DAYS, funnel, inContact, isDecided, shares, workByDay, workOf } from '../../lib/dashboard.ts';
import { resolutionLabel } from '../../lib/stage.ts';
import { type ChartFilter, RESOLUTIONS, focusLabel, percent, siteLabel } from './common.ts';

export const DAYS = 14;

/** Those sent longer ago than this have mostly had their answer (44 of the first 47 came within it): only their shares say how it goes. */
const SETTLED_DAYS = 14;

/** How the ended ones are drawn in the funnel: a refusal red, silence hatched, an offer green, the rest grey. */
const endColor = (r: Resolution) => (r === 'rejected' ? 'no' : r === 'silent' ? 'silent' : r === 'offer' ? 'yes' : 'other');

/** The charts are filters of the table: the key of the part in effect, and a click on a part. */
interface Picking { picked?: string; onPick: (f: ChartFilter) => void }

/** A part of a chart to click on. `tipped`: the page shows its text on hover by itself, so the browser's tooltip is the hint alone. */
function Pick({ f, picked, onPick, title, tipped, className = '', grow, children }: Picking & { f: ChartFilter; title?: string; tipped?: boolean; className?: string; grow?: number; children?: ReactNode }) {
  const on = picked === f.key;
  const hint = on ? tr('Нажмите, чтобы снять фильтр', 'Click to take the filter off') : tr('Нажмите, чтобы показать эти вакансии в таблице', 'Click to show these vacancies in the table');
  const text = `${title ?? f.label}. ${hint}`;
  return <button className={`pick ${className} ${on ? 'picked' : ''}`} aria-pressed={on} title={tipped ? hint : text} aria-label={text} style={grow ? { flexGrow: grow } : undefined} onClick={() => onPick(f)}>{children}</button>;
}

/** A part of a row's bar: its colour, which vacancies, how many and what they are. */
interface Part { cls: string; n: number; what: string; test: (v: Vacancy) => boolean }
const total = (parts: Part[]) => parts.reduce((n, p) => n + p.n, 0);

/** A row of the funnel: what dropped out at it (left of the zero line) and what went on (right). */
interface Row {
  key: string;
  label: string;
  count: number;
  share: string;
  round?: boolean;
  test: (v: Vacancy) => boolean;
  /** Left: those that stopped here, by how (an offer is no stop: it is on the right, in green). */
  left: Part[];
  /** Right: those that went on to the next row, an offer, and those still here (lighter). */
  right: Part[];
}

/**
 * How far the vacancies got (the user's requests, 2026-12-08 and 2026-12-27), around a zero line: what stopped at each step on
 * the left, by how, and what went on on the right, with those still at the step lighter. Two parts, each with a scale of its
 * own: the user's choice (every vacancy: applied or not; those not decided yet are the table's filter), and what the companies
 * did with the applications: a live contact, each round. A refusal is no step: it is an end, at the step it came at.
 */
export function Funnel({ list, ...picking }: { list: Vacancy[] } & Picking) {
  const steps = funnel(list);
  const input = list.length;
  const sent = steps[0]!.count;
  // Counted by what the click shows, so the number and the table agree.
  const part = (cls: string, what: string, test: Part['test']): Part => ({ cls, what, test, n: list.filter(test).length });
  const refused = part('other', tr('не стал откликаться', 'decided not to apply'), (v) => !v.sent && isDecided(v));
  const name = { sent: tr('Отклики', 'Applications'), contact: tr('Живой контакт', 'Live contact'), interview: tr('Собеседования', 'Interviews') };
  const going = tr('дальше', 'went on');
  // Of the applications (the user's request, 2026-12-08): no answer for over `SILENT_DAYS` is an end too (`silent`), and of those still waiting, the ones with a "received" are told apart.
  const receivedOnly = (v: Vacancy) => v.sent && !v.answered && !v.resolution && v.received;
  const choice: Row = {
      key: 'in', label: tr('Просмотрено', 'Looked at'), count: input, share: '', test: () => true,
      left: [refused],
      // Not sent but going on (a draft, a letter or an interview: `turn`); the rest, not decided, are the table's filter.
      right: [part('on', tr('откликнулся', 'applied'), (v) => v.sent), part('wait', tr('в работе без отклика', 'going on, not sent'), (v) => !isDecided(v) && !!v.turn)],
  };
  const rows: Row[] = steps.map(({ step, round, count, reached }, i): Row => {
      const next = (v: Vacancy) => !!steps[i + 1]?.reached(v);
      const here = (v: Vacancy) => reached(v) && !next(v);
      const last = i === steps.length - 1;
      const received = (v: Vacancy) => step === 'sent' && receivedOnly(v);
      const stillWhat = step === 'sent' ? tr('ждут ответа', 'waiting for an answer') : step === 'contact' ? tr('в переписке', 'in touch') : last ? tr('идёт процесс', 'in process') : tr('ждут следующего раунда', 'waiting for the next round');
      return {
        key: `${step}${round ?? ''}`,
        label: round && round > 1 ? tr(`${round}-й раунд`, `Round ${round}`) : name[step],
        count,
        share: step === 'sent' ? percent(count, input) : percent(count, sent),
        round: !!round && round > 1,
        test: reached,
        left: RESOLUTIONS.filter((r) => r !== 'offer').map((r) => part(endColor(r), resolutionLabel(r), (v) => here(v) && v.resolution === r)),
        right: [
          part('on', going, next),
          part('yes', resolutionLabel('offer'), (v) => here(v) && v.resolution === 'offer'),
          part('got', tr('автоответ «получено»', 'automatic “received”'), (v) => here(v) && received(v)),
          part('wait', stillWhat, (v) => here(v) && !v.resolution && !received(v)),
        ],
      };
    });
  const present = RESOLUTIONS.filter((r) => r !== 'offer' && steps.some((s) => s.ended[r]));
  const drawn = new Set([choice, ...rows].flatMap((r) => [...r.left, ...r.right]).filter((p) => p.n > 0).map((p) => p.cls));
  const settled = list.filter((v) => v.sent && Date.now() - Date.parse(v.appliedAt ?? v.last.at) >= SETTLED_DAYS * DAY);
  const settledShare = (f: (v: Vacancy) => boolean) => percent(settled.filter(f).length, settled.length) || '0%';
  const side = (r: Row, parts: Part[], cls: string, max: number) => {
    const shown = parts.filter((p) => p.n > 0);
    const sum = total(shown);
    return (
      <span className={`side ${cls}`}>
        {sum > 0 && <span className="bar" style={{ width: `${(100 * sum) / max}%` }}>{shown.map((p) => (
          <Pick key={p.what} {...picking} f={{ key: `funnel ${r.key} ${p.what}`, label: `${r.label}: ${p.what}`, test: p.test }} title={`${r.label}: ${p.what}: ${p.n}`} className={p.cls} grow={p.n} />
        ))}</span>}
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
          const out = total(r.left);
          return (
            <li key={r.key} className={r.round ? 'round' : undefined}>
              <Pick {...picking} f={{ key: `funnel ${r.key}`, label: r.label, test: r.test }} title={text} className="label">{r.label} <b>{r.count}</b>{r.share && <span className="muted"> · {r.share}</span>}</Pick>
              {out > 0 ? (
                <Pick {...picking} f={{ key: `funnel ${r.key} out`, label: `${r.label}: ${tr('отпали на этом шаге', 'stopped at this step')}`, test: (v) => r.left.some((p) => p.test(v)) }} title={`${r.label}: ${tr('отпали на этом шаге', 'stopped at this step')}: ${out}`} className="out muted small">−{out}</Pick>
              ) : <span />}
              {side(r, r.left, 'left', most)}
              {side(r, r.right, 'right', most)}
            </li>
          );
        })}
        </Fragment>
      ))}
      </ol>
      {settled.length > 0 && (
        <div className="small">
          {tr(`Отправлено ${SETTLED_DAYS}+ дней назад`, `Sent ${SETTLED_DAYS}+ days ago`)}: <b>{settled.length}</b>. {tr('Живой контакт', 'Live contact')} <b>{settledShare(inContact)}</b>, {tr('отказ без него', 'refused without it')} <b>{settledShare((v) => !inContact(v) && v.resolution === 'rejected')}</b>, {tr('ни ответа, ни отказа', 'neither an answer nor a refusal')} <b>{settledShare((v) => !v.answered && !v.outcome)}</b>.
        </div>
      )}
      <div className="muted small legend">
        <span><span className="swatch on" /> {tr('пошли дальше', 'went on')}</span>
        {drawn.has('wait') && <span><span className="swatch wait" /> {tr('ждут ответа или раунда, в переписке, в работе', 'waiting for an answer or a round, in touch, going on')}</span>}
        {drawn.has('got') && <span><span className="swatch got" /> {tr('автоответ «получено»', 'automatic “received”')}</span>}
        {refused.n > 0 && <span><span className="swatch other" /> {tr('не стал откликаться', 'decided not to apply')}</span>}
        {present.map((r) => <span key={r}><span className={`swatch ${endColor(r)}`} /> {resolutionLabel(r)}{r === 'silent' && ` ${SILENT_DAYS}+ ${tr('дней', 'days')}`}</span>)}
        {steps.some((s) => s.ended.offer) && <span><span className="swatch yes" /> {resolutionLabel('offer')}</span>}
      </div>
      <div className="muted small">{tr('Слева от нуля — что отпало на этом шаге и как, справа — что пошло дальше. Живой контакт: написал человек (не с отказом) или позвали на собеседование, даже если потом отказали. «Отклики» — доля от просмотренных, остальное — от откликов. У двух частей свой масштаб. Нажатие на шаг или часть полосы показывает эти вакансии в таблице. На свежие отклики ответить ещё не успели, поэтому судить лучше по отправленным давно.', 'Left of zero: what stopped at this step, and how; right: what went on. A live contact: a person wrote (not to refuse) or invited to an interview, even if a refusal came later. “Applications” is a share of those looked at, the rest of the applications. The two parts have their own scales. A click on a step or a part of a bar shows those vacancies in the table. The fresh applications had no time to be answered: judge by those sent long ago.')}</div>
    </div>
  );
}

/**
 * Each of the last days: the vacancies the Hirify bot brought (the outline) and the user's work (filled: applications
 * sent, then the other decisions), which may be less or more than what came (the user's request, 2026-12-08).
 */
export function Days({ list, outcomes, arrivals, ...picking }: { list: Vacancy[]; outcomes: Record<string, Outcome>; arrivals: string[] | null } & Picking) {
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
          // The bot's arrivals are only times, so the outline is no filter.
          const pick = (kind?: 'sent' | 'other'): ChartFilter => ({
            key: `day ${d.day.toDateString()} ${kind ?? ''}`,
            label: `${dayText(d.day)}: ${kind === 'sent' ? tr('отклики', 'applications') : kind === 'other' ? tr('решено без отклика', 'decided without applying') : tr('решено', 'decided')}`,
            ...(d.loose > 0 && kind !== 'sent' && { note: tr(`Ещё ${d.loose} решено на страницах без анализа: в таблице их нет`, `${d.loose} more decided on pages never analysed: they are not in the table`) }),
            test: (v) => {
              const w = workOf(v);
              return !!w.at && (!kind || w.kind === kind) && new Date(w.at).toDateString() === d.day.toDateString();
            },
          });
          return (
            <li key={i} {...(!done(d) && { tabIndex: 0, 'aria-label': text })}>
              <span className="tip">{text}</span>
              {done(d) > 0 && <Pick {...picking} f={pick()} title={text} tipped className="day" />}
              {arrivals && d.came > 0 && <span className="came" style={{ height: pct(d.came) }} />}
              <span className="done" style={{ height: pct(done(d)) }}>
                {d.other > 0 && <Pick {...picking} f={pick('other')} title={`${pick('other').label}: ${d.other}`} tipped className="other" grow={d.other} />}
                {d.sent > 0 && <Pick {...picking} f={pick('sent')} title={`${pick('sent').label}: ${d.sent}`} tipped className="on" grow={d.sent} />}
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
export function Breakdown({ list, ...picking }: { list: Vacancy[] } & Picking) {
  const groups: [string, (v: Vacancy) => string[]][] = [
    [tr('Резюме', 'Resume'), (v) => [v.template ? templateLabel(v.template) : tr('другое', 'other')]],
    [tr('Фокус', 'Focus'), (v) => (!v.analysed ? [tr('без анализа', 'not analysed')] : v.focus.length ? v.focus.map(focusLabel) : [tr('без фокуса', 'none')])],
    [tr('Сайт', 'Site'), (v) => [siteLabel(v.site)]],
  ];
  const columns: Record<ShareCount, string> = { sent: tr('откликов', 'sent'), contact: tr('контакт', 'contact'), interview: tr('собес', 'interview'), rejected: tr('отказ', 'rejected') };
  return (
    <div className="card">
      <h3>{tr('Откуда приходят ответы', 'Where the answers come from')}</h3>
      <table className="small">
        <thead>
          <tr><th />{Object.values(columns).map((c) => <th key={c}>{c}</th>)}</tr>
        </thead>
        {groups.map(([name, keysOf]) => (
          <tbody key={name}>
            <tr><th colSpan={5} className="muted">{name}</th></tr>
            {shares(list, keysOf).map((r) => {
              const cell = (c: ShareCount, children: ReactNode) => (
                <Pick {...picking} f={{ key: `share ${name} ${r.key} ${c}`, label: `${name} ${q(r.key)}: ${columns[c]}`, test: (v) => SHARE_COUNTS[c](v) && keysOf(v).includes(r.key) }} title={`${name} ${r.key}: ${columns[c]} ${r[c]}`}>{children}</Pick>
              );
              return (
                <tr key={r.key}>
                  <td>{cell('sent', r.key)}</td>
                  {(Object.keys(columns) as ShareCount[]).map((c) => (
                    <td key={c}>{r[c] > 0 ? cell(c, <>{r[c]}{c === 'contact' && <span className="muted"> · {percent(r[c], r.sent)}</span>}</>) : 0}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
      <div className="muted small">{tr('Вакансия с несколькими фокусами входит в каждый. Пока ответов мало, разница может быть случайной.', 'A vacancy with several focuses counts in each. While there are few answers, differences may be chance.')}</div>
    </div>
  );
}
