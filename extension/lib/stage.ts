// How a vacancy's phase and outcome (lib/dashboard.ts) are named: on the dashboard and the vacancy's page.
import { tr } from '../../shared/i18n.ts';
import { mailKindLabel } from '../../shared/mail.ts';
import type { UserOutcome } from '../../shared/marks.ts';
import type { Phase, Resolution, Vacancy } from './dashboard.ts';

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
    offer: `🎉 ${tr('оффер', 'offer')}`,
    withdrawn: `↩ ${tr('отказался сам', 'withdrew')}`,
    gone: `🪦 ${tr('снята', 'taken down')}`,
    duplicate: `⧉ ${tr('дубль: уже подавался', 'duplicate: applied before')}`,
    notMine: `✕ ${tr('не моё', 'not mine')}`,
  })[r];

/** Its outcome when it has one, else where it is now (the user's decision, 2026-12-05). */
export const stateLabel = (v: Pick<Vacancy, 'phase' | 'resolution' | 'rounds'>): string => (v.resolution ? resolutionLabel(v.resolution) : phaseLabel(v.phase, v.rounds));
/** Its colour: green what is good news, red a refusal. */
export const stateClass = (v: Pick<Vacancy, 'phase' | 'resolution'>): string | undefined =>
  v.resolution ? (v.resolution === 'rejected' ? 'no' : v.resolution === 'offer' ? 'yes' : undefined) : v.phase === 'interview' || v.phase === 'talk' ? 'yes' : undefined;

/** The user's outcomes as buttons (lib/duplicates.ts): one at a time, a new one replaces the old. */
export const OUTCOME: Record<UserOutcome, { icon: string; label: () => string; hint: () => string }> = {
  duplicate: { icon: '⧉', label: () => tr('Дубль', 'Duplicate'), hint: () => tr('Подходит, но уже подавался: на дашборде серой строкой, без дел по ней', 'It fits, but you applied before: a grey row on the dashboard, nothing to do about it') },
  notMine: { icon: '✕', label: () => tr('Не моё', 'Not mine'), hint: () => tr('Не подходит: на дашборде без дел по ней', 'Not a fit: nothing to do about it on the dashboard') },
  // Also once sent: the posting may be closed while the answer is awaited.
  gone: { icon: '🪦', label: () => tr('Снята', 'Taken down'), hint: () => tr('Вакансия закрыта: на дашборде без дел по ней', 'The vacancy is closed: nothing to do about it on the dashboard') },
  offer: { icon: '🎉', label: () => tr('Оффер', 'Offer'), hint: () => tr('Предложили работу: конец воронки', 'A job offer: the end of the funnel') },
  withdrawn: { icon: '↩', label: () => tr('Отказался сам', 'Withdrew'), hint: () => tr('Вы сами сняли кандидатуру', 'You withdrew yourself') },
};
