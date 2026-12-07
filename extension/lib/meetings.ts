// The interviews of a vacancy (the user's decisions, 2026-12-07): the times its letters name (the model's `meeting`, shared/mail.ts)
// and those the user added by hand, for its timeline, its state and the number of rounds. Pure.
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
  /** Added by hand: its id. */
  hand?: string;
  /** When it was named last (the newest letter's date, or its own time when added by hand): the newest named is the one ahead. */
  named: string;
  /** A letter after the one that named it says an interview took place. */
  heldAfter: boolean;
}

export const isDay = (at: string): boolean => /^\d{4}-\d\d-\d\d$/.test(at);
/** A time as a moment: a day alone lasts till its end, in the user's time. */
export const meetingEnd = (at: string): number => Date.parse(isDay(at) ? `${at}T23:59:59` : at);

/**
 * One per time named, also ahead; one that took place at its letter's date when it names no time. A last day is left out
 * once a letter after the one that named it says the interview took place; a cancelled one is left out (a letter that names
 * no time cancels the one named last before it).
 */
export function meetingsOf(mail: MailRef[], hand: HandMeeting[] = []): Meeting[] {
  const sorted = [...mail].sort((a, b) => a.date.localeCompare(b.date));
  const byTime = new Map<string, Meeting>();
  sorted.forEach((m, i) => {
    if (!m.meeting) return;
    const { at, by, held, cancelled } = m.meeting;
    if (cancelled) {
      // Its time, else the one named last before it.
      const gone = at && byTime.has(at) ? at : [...byTime].filter(([, x]) => x.time && !x.held).sort(([, a], [, b]) => b.named.localeCompare(a.named))[0]?.[0];
      if (gone) byTime.delete(gone);
      return;
    }
    const heldAfter = sorted.slice(i + 1).some((x) => x.meeting?.held);
    if (by && !held && heldAfter) return;
    const key = at || `held ${m.date}`;
    const was = byTime.get(key);
    byTime.set(key, {
      at: !at ? m.date : isDay(at) ? `${at}T${by ? '23:59:59' : '12:00:00'}` : at,
      time: at,
      ...(by && { by: true }),
      ...((held || was?.held) && { held: true }),
      letterIds: [...(was?.letterIds ?? []), m.id],
      named: m.date,
      heldAfter,
    });
  });
  return [...byTime.values(), ...hand.map((h) => ({ at: h.at, time: h.at, letterIds: [], hand: h.id, named: h.at, heldAfter: false }))];
}

/** It took place: a letter says so, or its time (not a last day) has passed. */
export const tookPlace = (m: Meeting, now: number): boolean => !!m.held || (!m.by && meetingEnd(m.time) < now);

/** The interview ahead: of those not past (nor followed by one that took place), the one named last. */
export const nextMeeting = (list: Meeting[], now: number): Meeting | undefined =>
  list.filter((m) => m.time && !m.held && !m.heldAfter && meetingEnd(m.time) >= now).sort((a, b) => b.named.localeCompare(a.named))[0];
