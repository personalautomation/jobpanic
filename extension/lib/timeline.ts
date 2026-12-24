// What happened to a vacancy, for its page.
import type { SavedTurn } from '../../shared/chat.ts';
import { type MailRef, chatLetterId } from '../../shared/mail.ts';
import { type Meeting, meetingsOf } from './meetings.ts';
import type { Outcome, UserOutcome } from '../../shared/marks.ts';
import type { Note } from '../../shared/notes.ts';
import type { TelegramMessage, TelegramThread } from '../../shared/telegram.ts';
import type { Application, SavedAnalysis } from './companion.ts';

export type TimelineEvent = { at: string } & (
  /** letter: the one the mark comes from; none when the user clicked it. */
  | { kind: 'interview' | 'rejected'; letterId?: string }
  | { kind: 'folder' }
  /** The user's outcome in effect (an older one replaced by it is not kept). */
  | { kind: 'outcome'; outcome: UserOutcome }
  /** resume: the latest of them, where the changes made in the resume belong. */
  | { kind: 'applied' | 'ready'; resume: boolean }
  | { kind: 'letter'; letter: MailRef }
  /** An interview its letters name, or the user added (lib/meetings.ts). */
  | { kind: 'meeting'; meeting: Meeting }
  | { kind: 'note'; note: Note }
  | { kind: 'analysis'; analysis: SavedAnalysis }
  /** last: the newest question of its chat, where it is continued. */
  | { kind: 'chat'; turn: SavedTurn; analysis: SavedAnalysis; last: boolean }
  | { kind: 'telegram'; message: TelegramMessage; thread: TelegramThread }
);

/** The newest first. Of the same moment: a mark above the letter it comes from. What has no date (a folder that does not exist yet) is left out. */
export function timeline(app: Application | null, analyses: SavedAnalysis[], notes: Note[] = [], threads: TelegramThread[] = [], outcome?: Outcome): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  if (outcome) events.push({ kind: 'outcome', at: outcome.at, outcome: outcome.kind });
  if (app) {
    for (const kind of ['rejected', 'interview'] as const) {
      const at = app[`${kind}At`] ?? '';
      events.push({ kind, at, letterId: app.mail?.find((m) => m.kind === kind && m.date === at)?.id });
    }
    for (const letter of app.mail ?? []) events.push({ kind: 'letter', at: letter.date, letter });
    events.push(...meetingsOf(app.mail ?? [], app.meetings).map((meeting) => ({ kind: 'meeting' as const, at: meeting.at, meeting })));
    events.push({ kind: 'applied', at: app.appliedAt ?? '', resume: true });
    events.push({ kind: 'ready', at: app.readyAt ?? '', resume: !app.appliedAt });
    if (!app.noFolder) events.push({ kind: 'folder', at: app.createdAt });
  }
  for (const analysis of analyses) {
    events.push({ kind: 'analysis', at: analysis.createdAt, analysis });
    const chat = analysis.chat ?? [];
    chat.forEach((turn, i) => events.push({ kind: 'chat', at: turn.at, turn, analysis, last: i === chat.length - 1 }));
  }
  for (const note of notes) events.push({ kind: 'note', at: note.at, note });
  // One the mail check saved is shown as its letter.
  const saved = new Set((app?.mail ?? []).map((m) => m.id));
  for (const thread of threads)
    for (const message of thread.messages) if (!saved.has(chatLetterId(thread.chatId, message.id))) events.push({ kind: 'telegram', at: message.at, message, thread });
  return events.filter((e) => e.at).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

