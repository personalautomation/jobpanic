import type { Companies } from '../../../shared/company.ts';
import { useEffect, useRef, useState } from 'react';
import { shortQuestion, templateLabel } from '../../../shared/analysis.ts';
import { tr } from '../../../shared/i18n.ts';
import { hostOf } from '../../../shared/urls.ts';
import { fmtDate, vacancyPage } from '../../lib/ApplicationInfo.tsx';
import { useAction } from '../../lib/action.ts';
import { type Application, deleteVacancy, openFolder, setTitle } from '../../lib/companion.ts';
import type { Vacancy } from '../../lib/dashboard.ts';
import { prepareCv, setMark } from '../../lib/engine-client.ts';
import { MarkButton } from '../../lib/MarkButton.tsx';
import { sumCosts, usd } from '../../../shared/price.ts';
import type { Mark } from '../../../shared/marks.ts';
import { loadSettings } from '../../lib/settings.ts';
import { reachedLabel, stepDetail } from '../../lib/stage.ts';
import { StateBadge } from '../../lib/vacancy-state.tsx';
import { focusLabel, lastLabel, todoText } from './common.ts';
import { ON_PHONE } from '../../lib/platform.ts';

/** The cost of the vacancy, as History counts it. */
function Cost({ v }: { v: Vacancy }) {
  if (v.costUsd == null) return <span className="muted" title={tr('Стоимость неизвестна: часть анализов ещё не сохранена компаньоном или сделана до учёта цен', 'The cost is unknown: some analyses are not saved by the companion yet, or were made before prices were counted')}>💲 ?</span>;
  return (
    <span title={tr('Анализы вакансии, поиск первоисточника и чаты в браузере', 'The analyses of the vacancy, the original posting search and the chats in the browser') + (v.costApprox ? tr(' (оценка claude -p по ценам API, подписка не списывает за вызов)', ' (claude -p estimate at API prices; the subscription is not charged per call)') : '')}>
      💲 {v.costApprox && '≈'}{usd(v.costUsd)}
    </span>
  );
}

/** Under the list: what the vacancies shown cost together. */
export function Spent({ list }: { list: Vacancy[] }) {
  const known = list.filter((v) => v.costUsd != null);
  const total = sumCosts(known.map((v) => v.costUsd));
  const approx = known.some((v) => v.costApprox);
  return (
    <div className="card small spent">
      {tr('Потрачено на показанные вакансии', 'Spent on the vacancies shown')}: <b>{approx && '≈'}{usd(total ?? 0)}</b>
      {known.length > 0 && <span className="muted"> · {tr('в среднем', 'on average')} {usd((total ?? 0) / known.length)}</span>}
      {known.length < list.length && <span className="muted"> · {tr(`без ${list.length - known.length} с неизвестной стоимостью`, `not counting ${list.length - known.length} of unknown cost`)}</span>}
    </div>
  );
}

const MARK_ICON: Record<Mark['kind'], string> = { applied: '📨', interview: '🎤', rejected: '❌' };
const markName = (k: Mark['kind']) => ({ applied: tr('Отклик отправлен', 'Application sent'), interview: tr('Собес', 'Interview'), rejected: tr('Отказ', 'Rejected') })[k];

/** What can be done with a vacancy right from its row: the marks, its folder, its resume. */
function Actions({ v, online, waiting, onChanged }: { v: Vacancy; online: boolean; waiting: boolean; onChanged: (apps: Application[]) => void }) {
  const on = { applied: v.marked, interview: !!v.interviewAt, rejected: v.refused };
  // Only "sent" makes the application the others need.
  const closed = !v.sent && !!v.resolution; // "Not mine", "Duplicate", "Taken down" before sending
  const kinds: Mark['kind'][] = closed ? [] : v.application ? ['applied', 'interview', 'rejected'] : v.phase === 'unfit' ? [] : ['applied'];
  return (
    <div className="row acts">
      {/* The folder first: the user's decision. */}
      {v.folder && !v.noFolder && online && !ON_PHONE && (
        <MarkButton id={v.id} failed="vacancy folder not opened" on={false} label="📂" title={tr('Открыть папку вакансии с резюме', 'Open the vacancy folder with the resume')} toggle={async () => void (await openFolder(await loadSettings(), v.id))} />
      )}
      {kinds.map((kind) => (
        <MarkButton
          key={kind}
          id={v.id}
          failed={`${kind} mark not changed`}
          on={on[kind]}
          label={on[kind] ? `✓${MARK_ICON[kind]}` : MARK_ICON[kind]}
          title={`${markName(kind)}: ${on[kind] ? tr('снять отметку', 'take the mark back') : tr('поставить отметку', 'set the mark')}`}
          toggle={async () => {
            // Behind the marks still waiting, as in History. Nothing to store here: setMark stores the companion's answer
            // itself, and a queued mark's answer is only the waiting marks' stand-in (the dashboard reads them anyway).
            await setMark(v.id, kind, !on[kind], !online || waiting);
            onChanged([]);
          }}
        />
      ))}
      {(!v.application || (v.noFolder && !v.sent)) && v.analysed && v.phase !== 'unfit' && !closed && online && (
        <MarkButton
          id={v.id}
          failed="resume not prepared"
          on={false}
          label="📄"
          title={tr('Резюме: создать папку вакансии, подготовить резюме под неё и открыть в Word', 'Resume: create the vacancy folder, tailor the resume to it and open it in Word')}
          toggle={async () => {
            await prepareCv(await loadSettings(), v.id);
            onChanged([]);
          }}
        />
      )}
      {/* Last and red: not to be taken for another action (the user's decision). */}
      {online && (
        <MarkButton
          id={v.id}
          failed="vacancy not removed"
          on={false}
          label="🗑"
          className="danger"
          title={tr('Удалить вакансию: её папку и все анализы (переносятся в папку deleted)', 'Remove the vacancy: its folder and every analysis (moved to the deleted folder)')}
          toggle={async () => {
            if (!confirm(tr(`Удалить «${v.title || v.company}»${v.company ? ` (${v.company})` : ''}? Она уйдёт из всех списков; папка вакансии с резюме и её анализы будут перенесены в папку deleted.`, `Remove “${v.title || v.company}”${v.company ? ` (${v.company})` : ''}? It leaves every list; the vacancy folder with the resume and its analyses are moved to the deleted folder.`))) return;
            await deleteVacancy(await loadSettings(), v.ids);
            onChanged([]);
          }}
        />
      )}
    </div>
  );
}

/** The last event is what the first line says already (a refusal under "Rejected"): only its date is left. */
const lastIsState = (v: Vacancy): boolean => !v.last.mine && (v.resolution ? v.last.what === v.resolution : !v.turn && v.last.what === v.phase);

/** What the one column leaves out: the step a finished one got to, the date of sending, the filters failed. */
const stateHint = (v: Vacancy): string =>
  [
    reachedLabel(v),
    v.appliedAt && `${tr('Отклик', 'Sent')}: ${fmtDate(v.appliedAt)}`,
    v.phase === 'unfit' && v.failed.length && `${tr('Не прошла', 'Did not pass')}: ${v.failed.map(shortQuestion).join(', ')}`,
  ].filter(Boolean).join('\n');

const applications = (n: number) => tr(`+${n} ${n % 10 === 1 && n % 100 !== 11 ? 'отклик' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'отклика' : 'откликов'}`, `+${n} application${n === 1 ? '' : 's'}`);

type RowProps = { online: boolean; waiting: boolean; onChanged: (apps: Application[]) => void; onCompany: (of: Companies) => void };

/**
 * A vacancy in one row, two lines at most: the less important facts are under the main ones, and the columns of the
 * least important are hidden on narrower screens (style.css). Never a horizontal scroll. A click anywhere but on a
 * button or a link opens the vacancy's page.
 */
function Row({ v, online, waiting, onChanged, onCompany }: RowProps & { v: Vacancy }) {
  const details = [v.location, v.links[0] ? hostOf(v.links[0]) : v.site, v.template && v.template !== 'not_mine' && templateLabel(v.template), ...v.focus.map(focusLabel)].filter(Boolean).join(' · ');
  const page = vacancyPage(v.id);
  const [editing, setEditing] = useState(false);
  const [title, setTitleText] = useState('');
  const titleAction = useAction(v.id);
  const saveTitle = () =>
    titleAction.run('position not changed', async () => {
      const { application } = await setTitle(await loadSettings(), v.id, title);
      setEditing(false);
      onChanged([application]);
    });
  return (
    <tr
      className={v.resolution ?? v.phase}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('a, button, input, form')) void browser.tabs.create({ url: page });
      }}
    >
      <td className="title">
        {editing ? (
          <form className="row title-edit" onSubmit={(e) => (e.preventDefault(), void saveTitle())}>
            <input autoFocus value={title} aria-label={tr('Позиция', 'Position')} onChange={(e) => setTitleText(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setEditing(false)} />
            <button type="submit" disabled={titleAction.busy || !title.trim()}>✓</button>
            <button type="button" onClick={() => setEditing(false)}>✕</button>
            {titleAction.error && <span className="no">⚠ {titleAction.error}</span>}
          </form>
        ) : (
          <a href={page} target="_blank" rel="noreferrer">{v.title || tr('Без названия', 'No title')}</a>
        )}
        {!editing && v.folder && online && (
          <button className="linklike" title={tr('Изменить позицию вручную', 'Edit the position by hand')} onClick={() => (setTitleText(v.title), setEditing(true))}> ✎</button>
        )}
        {v.manual && <span title={tr('Добавлен вручную', 'Added by hand')}> ✍</span>}
        {v.note && <span title={v.note.text + (v.notes > 1 ? ` (+${v.notes - 1})` : '')}> 📝</span>}
        <div className="muted sub">{details}</div>
      </td>
      <td className="company">
        <button className="linklike" title={tr('Показать все вакансии этой компании', 'Show all vacancies of this company')} onClick={() => onCompany(v)}>{v.company || '—'}</button>
        {(v.companies || v.sameCompany > 0) && (
          <div className="muted sub">
            {v.companies?.join(', ')}
            {v.companies && v.sameCompany > 0 && ' · '}
            {v.sameCompany > 0 && <button className="linklike more" title={tr('Другие отклики в эту компанию', 'Other applications to this company')} onClick={() => onCompany(v)}>{applications(v.sameCompany)}</button>}
          </div>
        )}
      </td>
      {/* One column (the user's decision, 2026-12-05): how it ended, else where it is; then what to do and the last event. */}
      <td className="state" title={stateHint(v)}>
        <StateBadge v={v} />
        {v.doubt && <span title={tr('Собесы из писем: проверьте вручную на странице вакансии', 'Interviews from the letters: check them by hand on the vacancy’s page')}> ⚠</span>}
        <div className="sub">
          {stepDetail(v) ? (
            <span className={v.turn && v.turn !== 'them' ? 'todo' : undefined} title={v.todo ? todoText(v.todo).hint : undefined}>{stepDetail(v)} · </span>
          ) : (
            v.todo && v.todo !== v.phase && v.todo !== 'mine' && !(v.todo === 'meeting' && v.turn === 'meeting') && <span className="todo" title={todoText(v.todo).hint}>{todoText(v.todo).label} · </span>
          )}
          <span className="muted">
            {!lastIsState(v) && `${lastLabel(v.last)} `}{fmtDate(v.last.at)}
            {v.letters > 0 && ` · ✉ ${v.letters}`}
          </span>
        </div>
      </td>
      <td className="num"><Cost v={v} /></td>
      <td className="acts-cell"><Actions v={v} online={online} waiting={waiting} onChanged={onChanged} /></td>
    </tr>
  );
}

/** Rows drawn at first, and added each time the end of them is near: a thousand at once held the page for a second at every change. */
const ROWS = 100;

export function Table({ list, ...props }: RowProps & { list: Vacancy[] }) {
  const [rows, setRows] = useState(ROWS);
  const end = useRef<HTMLTableSectionElement>(null);
  const more = list.length > rows;
  useEffect(() => {
    if (!more) return;
    const near = new IntersectionObserver((seen) => seen.some((e) => e.isIntersecting) && setRows((n) => n + ROWS), { rootMargin: '1500px' });
    near.observe(end.current!);
    return () => near.disconnect();
  }, [more, rows]); // observed anew after each step: the end may still be in sight
  return (
    <table className="vacancies small">
      <thead>
        <tr>
          <th>{tr('Позиция', 'Position')}</th>
          <th>{tr('Компания', 'Company')}</th>
          <th className="state">{tr('Стадия', 'Stage')}</th>
          <th className="num">{tr('Стоимость', 'Cost')}</th>
          <th className="acts-cell">{tr('Действия', 'Actions')}</th>
        </tr>
      </thead>
      <tbody>{list.slice(0, rows).map((v) => <Row key={v.id} v={v} {...props} />)}</tbody>
      {more && <tbody ref={end} aria-hidden="true"><tr><td colSpan={5}>…</td></tr></tbody>}
    </table>
  );
}
