// How a vacancy's phase and outcome (lib/dashboard.ts) are named: on the dashboard and the vacancy's page.
import { tr } from '../../shared/i18n.ts';
import { mailKindLabel } from '../../shared/mail.ts';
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
