import { shortLabel } from '../../../shared/analysis.ts';
import { locale, tr } from '../../../shared/i18n.ts';
import { mailKindLabel } from '../../../shared/mail.ts';
import { isAtsHost } from '../../../shared/urls.ts';
import { statusLabel } from '../../lib/ApplicationInfo.tsx';
import { type Focus, QUIET_DAYS, type Phase, type Resolution, type Turn, type Todo, type Vacancy, isDecided, isUndecided } from '../../lib/dashboard.ts';

/** The chips of the open ones (the user's decision, 2026-12-07): whose move it is; the phase only of those only analysed. How far each got is the funnel's. */
export const TURNS: Turn[] = ['me', 'both', 'meeting', 'them'];
export const PHASES: Phase[] = ['fits', 'unfit'];
export const RESOLUTIONS: Resolution[] = ['offer', 'rejected', 'silent', 'withdrawn', 'gone', 'broken', 'duplicate', 'notMine'];
export const TODOS: Todo[] = ['meeting', 'reply', 'draft', 'mine', 'quiet', 'fits'];

export const todoText = (t: Todo): { label: string; hint: string } =>
  ({
    meeting: { label: tr('Собес впереди', 'Interview ahead'), hint: tr('Письма называют время собеса или последний день, чтобы его пройти, и оно ещё не прошло', 'The letters name the time of an interview, or the last day to do one, and it has not passed') },
    reply: {
      label: tr('Ответить на письмо', 'Answer a letter'),
      hint: tr('Последнее сохранённое письмо ждёт от вас шага (ответа, выбора времени, задания), вашего ответа после него нет. Если отвечать не нужно, добавьте заметку к вакансии, и она уйдёт из этого списка.', 'The last saved letter waits for a step of yours (an answer, a time, a task), and there is no answer of yours after it. When none is needed, add a note to the vacancy, and it leaves this list.'),
    },
    mine: { label: tr('Ждут меня', 'Waiting for me'), hint: tr('Вы отметили, что ход за вами', 'You marked that the move is yours') },
    draft: { label: tr('Дослать отклик', 'Send the application'), hint: tr('Папка или резюме готовы, отклик не отмечен отправленным', 'The folder or the resume is ready, the application is not marked as sent') },
    quiet: { label: tr(`Молчат ${QUIET_DAYS}+ дней`, `Silent for ${QUIET_DAYS}+ days`), hint: tr('С отклика или последнего письма прошло столько дней, и есть кому напомнить о себе: писал человек или известен контакт', 'So many days since the application or the last letter, and there is somebody to remind: a person wrote, or a contact is known') },
    fits: { label: tr('Подходят, отклика нет', 'Fit, no application'), hint: tr('Прошли все фильтры, но папки отклика нет', 'Passed every filter, but there is no application folder') },
  })[t];

/** A strength's short name, without its question mark. */
export const focusLabel = (f: Focus): string => shortLabel(f);

export const siteLabel = (site: string): string =>
  !site ? tr('неизвестно', 'unknown')
  : site === 'linkedin.com' ? 'LinkedIn'
  : isAtsHost(`https://${site}`) ? tr('ATS (Greenhouse, Ashby…)', 'ATS (Greenhouse, Ashby…)')
  : tr('другие сайты', 'other sites');

export const lastLabel = ({ what, mine }: Vacancy['last']): string => {
  if (mine) return `✉ ${tr('ваше письмо', 'your letter')}`;
  switch (what) {
    case 'analysis': return `🔎 ${tr('анализ', 'analysis')}`;
    case 'folder': return `📁 ${tr('создана папка', 'folder created')}`;
    case 'note': return `📝 ${tr('заметка', 'note')}`;
    case 'ready': return `📄 ${statusLabel('ready')}`;
    case 'applied': return `📨 ${statusLabel('applied')}`;
    default: return mailKindLabel(what);
  }
};

/** What the numbers count, and the list shows after a click on one. */
export type Filter = 'all' | 'mine' | 'undecided' | 'sent' | 'received' | 'answered' | 'interviewed' | 'refused' | 'offer' | `phase:${Phase}` | `turn:${Turn}` | `res:${Resolution}` | `todo:${Todo}`;

/** A click on a part of a chart: the vacancies it counts (the user's request, 2027-01-01). */
export interface ChartFilter {
  /** Which part: a click on the same one again takes the filter off. */
  key: string;
  /** Over the table: what is shown. */
  label: string;
  /** What the chart counts and the table cannot show. */
  note?: string;
  test: (v: Vacancy) => boolean;
}

export function matches(v: Vacancy, f: Filter | ChartFilter): boolean {
  if (typeof f === 'object') return f.test(v);
  if (f.startsWith('phase:')) return !v.resolution && !v.turn && v.phase === f.slice(6);
  if (f.startsWith('turn:')) return !v.resolution && v.turn === f.slice(5);
  if (f.startsWith('res:')) return v.resolution === f.slice(4);
  if (f.startsWith('todo:')) return v.todo === f.slice(5);
  return { all: true, mine: !isDecided(v) /* also one that failed a filter but has no answer yet: it is asked about */ || v.sent, undecided: isUndecided(v), sent: v.sent, received: v.received, answered: v.answered, interviewed: !v.resolution && v.turn === 'meeting', refused: v.resolution === 'rejected', offer: v.resolution === 'offer' }[f as 'all'] ?? true;
}

export type Sort = 'recent' | 'waiting' | 'applied' | 'company' | 'cost';

const waited = (v: Vacancy) => (v.resolution === 'silent' ? Infinity : (v.waitingDays ?? -1));
export const ORDER: Record<Sort, (a: Vacancy, b: Vacancy) => number> = {
  recent: (a, b) => b.last.at.localeCompare(a.last.at),
  // Those ended by silence first: they waited the longest (NaN of two of them goes on to the date).
  waiting: (a, b) => waited(b) - waited(a) || (a.appliedAt ?? '9').localeCompare(b.appliedAt ?? '9'),
  applied: (a, b) => (b.appliedAt ?? '').localeCompare(a.appliedAt ?? ''),
  company: (a, b) => a.company.localeCompare(b.company, locale()),
  cost: (a, b) => (b.costUsd ?? -1) - (a.costUsd ?? -1),
};

export const percent = (n: number, of: number) => (of ? `${Math.round((100 * n) / of)}%` : '');

