// The interviews of a vacancy (the user's decisions, 2026-12-07): the times its letters name (the model's `meeting`, shared/mail.ts)
// and those the user added by hand, for its timeline, its state and the number of rounds. Pure.
// No more rules for the shapes of letters (the user's decision, 2026-12-07, after two review rounds of them): what is not clear is
// flagged `unsure` (by the model, or a held one with a later time) and checked by hand in the timeline (✎, ✕, "✓ проверено").
import type { MailRef } from '../../shared/mail.ts';
import type { HandMeeting } from '../../shared/marks.ts';

export interface Meeting {
  /** Its moment, for the order of the timeline: a day alone at its end when it is a last day, else at noon. */
  at: string;
  /** As named: an ISO time, a day alone, or '' (a letter that only says one took place). */
  time: string;
  /** `time` is the last day to do one at any time (a recorded video). */
  by?: boolean;
  /** A letter says it took place. */
  held?: boolean;
  /** The letters that name it (a reminder names it again), the newest last; none when added by hand. */
  letterIds: string[];
  /** Added by hand: its id (not once a letter names its moment: it is the letter's then). */
  hand?: string;
  /** A letter naming it is not clear (shared/mail.ts LetterMeeting `unsure`): to be checked by hand. */
  unsure?: boolean;
  /** When it was named last (the newest letter's date; when added by hand, then, or its time for older ones). */
  named: string;
}

export const isDay = (at: string): boolean => /^\d{4}-\d\d-\d\d$/.test(at);
/** A time as a moment: a day alone lasts till its end, in the user's time. */
export const meetingEnd = (at: string): number => Date.parse(isDay(at) ? `${at}T23:59:59` : at);
/** The day of a time, in the user's time. */
const dayOf = (time: string) => new Date(time).toLocaleDateString('sv-SE');
/** One moment written two ways ('…Z', '+00:00') is one interview. */
const keyOf = (time: string) => (isDay(time) ? time : String(Date.parse(time)));

/**
 * One per moment named, also ahead. A newer time replaces one of the same kind that was still ahead when its letter came (a
 * moved interview); a letter that says one took place marks the one named last before it (else it is one of its own, at its
 * date); a cancellation removes the one at its time, or with no time the one named last before it. Those added by hand are taken
 * in their turn, by when they were added: of the same moment as a letter's, or the hour of the day it names, they are one; one
 * no letter names stays when a letter names another time (it may be another round).
 */
export function meetingsOf(mail: MailRef[], hand: HandMeeting[] = []): Meeting[] {
  const byTime = new Map<string, Meeting>();
  const lastNamed = (ok: (x: Meeting) => boolean) => [...byTime].filter(([, x]) => x.time && ok(x)).sort(([, a], [, b]) => b.named.localeCompare(a.named))[0];
  const named = [...mail.map((m) => ({ date: m.date, m, h: undefined })), ...hand.map((h) => ({ date: h.addedAt ?? h.at, m: undefined, h }))];
  for (const { date, m, h } of named.sort((a, b) => a.date.localeCompare(b.date))) {
    if (h) {
      if (byTime.has(keyOf(h.at))) continue;
      const day = byTime.get(dayOf(h.at));
      const same = day && !day.by ? day : undefined;
      if (same) byTime.delete(same.time);
      byTime.set(keyOf(h.at), { letterIds: [], ...same, at: h.at, time: h.at, hand: h.id, named: date });
      continue;
    }
    if (!m.meeting) continue;
    const { at, by, held, cancelled } = m.meeting;
    if (cancelled) {
      const gone = at ? keyOf(at) : lastNamed((x) => !x.held)?.[0];
      if (gone) byTime.delete(gone);
      continue;
    }
    if (!at) {
      const done = lastNamed((x) => !x.held)?.[1];
      // A last day is placed where it was done: at the letter that says so.
      if (done) Object.assign(done, { held: true, letterIds: [...done.letterIds, m.id], ...(done.by && { at: m.date }), ...(m.meeting.unsure && { unsure: true }) });
      else byTime.set(`held ${m.date}`, { at: m.date, time: '', held: true, letterIds: [m.id], named: m.date, ...(m.meeting.unsure && { unsure: true }) });
      continue;
    }
    const hour = isDay(at) && !by ? [...byTime.values()].find((x) => x.hand && dayOf(x.time) === at) : undefined;
    if (hour) {
      Object.assign(hour, { letterIds: [...hour.letterIds, m.id], named: m.date, ...(held && { held: true }), ...(m.meeting.unsure && { unsure: true }) });
      continue;
    }
    const key = keyOf(at);
    const was = byTime.get(key);
    if (!was && !held)
      for (const [k, x] of byTime) if (x.time && !x.held && !(x.hand && !x.letterIds.length) && !x.by === !by && meetingEnd(x.time) > Date.parse(m.date)) byTime.delete(k);
    byTime.set(key, {
      at: isDay(at) ? `${at}T${by ? '23:59:59' : '12:00:00'}` : at,
      time: at,
      ...(by && { by: true }),
      ...((held || was?.held) && { held: true }),
      ...((m.meeting.unsure || was?.unsure) && { unsure: true }),
      letterIds: [...(was?.letterIds ?? []), m.id],
      named: m.date,
    });
  }
  return [...byTime.values()];
}

/** The interview ahead: of those not past nor held, the soonest. */
export const nextMeeting = (list: Meeting[], now: number): Meeting | undefined =>
  // The soonest ahead (a time a letter moved is replaced in meetingsOf; one left over is taken away by hand).
  list.filter((m) => m.time && !m.held && meetingEnd(m.time) >= now).sort((a, b) => meetingEnd(a.time) - meetingEnd(b.time))[0];
