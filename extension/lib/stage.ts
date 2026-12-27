// How a vacancy's phase and outcome (lib/dashboard.ts) are named: on the dashboard and the vacancy's page.
import { locale, tr } from '../../shared/i18n.ts';
import { mailKindLabel } from '../../shared/mail.ts';
import { isDay } from './meetings.ts';
import type { UserOutcome } from '../../shared/marks.ts';
import { type Phase, type Resolution, type Turn, type Vacancy, QUIET_DAYS } from './dashboard.ts';

export const phaseLabel = (p: Phase, rounds = 0): string =>
  ({
    interview: `${mailKindLabel('interview')}${rounds > 1 ? ` ×${rounds}` : ''}`,
    talk: `💬 ${tr('переписка', 'in touch')}`,
    sent: `📨 ${tr('ждём ответа', 'waiting for an answer')}`,
    draft: `📄 ${tr('не отправлено', 'not sent')}`,
    fits: `🔎 ${tr('подходит, отклика нет', 'fits, no application')}`,
    unfit: `🚫 ${tr('не прошла фильтры', 'failed a filter')}`,
  })[p];

export const resolutionLabel = (r: Resolution): string =>
  ({
    rejected: mailKindLabel('rejected'),
    silent: `🔇 ${tr('без ответа', 'no answer')}`,
    offer: `🎉 ${tr('оффер', 'offer')}`,
    withdrawn: `↩ ${tr('отказался сам', 'withdrew')}`,
    gone: `🪦 ${tr('снята', 'taken down')}`,
    broken: `🔧 ${tr('не работает', 'does not work')}`,
    duplicate: `⧉ ${tr('дубль: уже подавался', 'duplicate: applied before')}`,
    notMine: `✕ ${tr('не моё', 'not mine')}`,
  })[r];

/** "Ждём их" / "Ждём меня" (the user's names, 2026-12-07); an interview set for a time, with it. */
export const turnLabel = (t: Turn, meeting?: Vacancy['meeting']): string =>
  t === 'me' ? `👉 ${tr('Ждём меня', 'Waiting for me')}`
  : t === 'them' ? `⏳ ${tr('Ждём их', 'Waiting for them')}`
  : t === 'both' ? `⇄ ${tr('Ждём друг друга', 'Waiting for each other')}`
  : meeting && !meeting.by ? `🗓 ${tr('Собес', 'Interview')} ${meetingTime(meeting.at)}`
  : `🗓 ${tr('Ждём собеса', 'Waiting for the interview')}`;

/**
 * Its outcome when it has one, else whose move it is, else (only analysed) its phase (the user's decisions, 2026-12-05 and
 * 2026-12-07: the events, sent and interviews, are in the timeline; how far it got is said beside, `reachedLabel`).
 */
export const stateLabel = (v: Pick<Vacancy, 'phase' | 'resolution' | 'rounds' | 'turn' | 'meeting'>): string =>
  v.resolution ? resolutionLabel(v.resolution) : v.turn ? turnLabel(v.turn, v.meeting) : phaseLabel(v.phase, v.rounds);
/** Its colour: green what is good news, red a refusal. */
export const stateClass = (v: Pick<Vacancy, 'phase' | 'resolution' | 'turn'>): string | undefined =>
  v.resolution ? (v.resolution === 'rejected' ? 'no' : v.resolution === 'offer' ? 'yes' : undefined) : v.turn && v.turn !== 'them' ? 'yes' : undefined;
/** How far a sent one got, when the state does not say it (`silent` does: no further than sent). */
export const reachedLabel = (v: Pick<Vacancy, 'phase' | 'rounds' | 'sent' | 'turn' | 'resolution'>): string | undefined =>
  v.sent && (v.turn || v.resolution) && v.resolution !== 'silent' ? `${tr('дошла до', 'got to')}: ${phaseLabel(v.phase, v.rounds)}` : undefined;

/** A meeting's time: a day alone without a time (a last day, or no time named). */
export const meetingTime = (at: string): string =>
  isDay(at)
    ? new Date(`${at}T12:00:00`).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })
    : new Date(at).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const meetingLabel = ({ at, by }: { at: string; by?: boolean }): string =>
  by ? `🗓 ${tr('собес: пройти до', 'interview: do it by')} ${meetingTime(at)}` : `🗓 ${tr('собес', 'interview')} ${meetingTime(at)}`;

/** What the move is about: the user's step, or how long the company is silent. */
export function stepDetail(v: Pick<Vacancy, 'todo' | 'meeting' | 'waitingDays' | 'turn' | 'reply' | 'step'>): string | undefined {
  // An interview at a time is the state itself.
  const step = `✍ ${v.step || tr('письмо ждёт вашего шага', 'a letter waits for your step')}`;
  if (v.todo === 'meeting' && v.meeting) return v.turn === 'meeting' ? (v.reply ? step : undefined) : meetingLabel(v.meeting);
  if (v.todo === 'reply') return step;
  if (v.todo === 'draft') return `📄 ${tr('дослать отклик', 'send the application')}`;
  if ((v.turn !== 'them' && v.turn !== 'both') || v.waitingDays === undefined) return undefined;
  if (v.waitingDays >= QUIET_DAYS && (v.todo === 'quiet' || v.turn === 'both')) return tr(`молчат ${v.waitingDays} дн.: можно напомнить`, `silent for ${v.waitingDays} d: a reminder may help`);
  return v.waitingDays ? tr(`${v.waitingDays} дн.`, `${v.waitingDays} d`) : undefined;
}

/** The user's outcomes as buttons (lib/duplicates.ts): one at a time, a new one replaces the old. */
export const OUTCOME: Record<UserOutcome, { icon: string; label: () => string; hint: () => string }> = {
  duplicate: { icon: '⧉', label: () => tr('Дубль', 'Duplicate'), hint: () => tr('Подходит, но уже подавался: на дашборде серой строкой, без дел по ней', 'It fits, but you applied before: a grey row on the dashboard, nothing to do about it') },
  notMine: { icon: '✕', label: () => tr('Не моё', 'Not mine'), hint: () => tr('Не подходит: на дашборде без дел по ней', 'Not a fit: nothing to do about it on the dashboard') },
  // Also once sent: the posting may be closed while the answer is awaited.
  gone: { icon: '🪦', label: () => tr('Снята', 'Taken down'), hint: () => tr('Вакансия закрыта: на дашборде без дел по ней', 'The vacancy is closed: nothing to do about it on the dashboard') },
  // The page's way to apply (its button, its form) does not work (the user, 2026-12-18): nothing more can be done.
  broken: { icon: '🔧', label: () => tr('Не работает', 'Does not work'), hint: () => tr('Откликнуться нельзя: кнопка или форма отклика не работает; на дашборде без дел по ней', 'Cannot apply: the apply button or form does not work; nothing to do about it on the dashboard') },
  offer: { icon: '🎉', label: () => tr('Оффер', 'Offer'), hint: () => tr('Предложили работу: конец воронки', 'A job offer: the end of the funnel') },
  withdrawn: { icon: '↩', label: () => tr('Отказался сам', 'Withdrew'), hint: () => tr('Вы сами сняли кандидатуру', 'You withdrew yourself') },
};
