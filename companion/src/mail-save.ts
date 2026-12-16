import fs from 'node:fs';
import path from 'node:path';
import { type LinkedLetter, type MailBrief, type MailKind, type MailRef, type SavedLetter, trashable } from '../../shared/mail.ts';
import { addressesIn } from '../../shared/mail-address.ts';
import { applyClick, applyMark } from '../../shared/marks.ts';
import { type Application, type ApplicationRef, shownSession, updateApplication } from './applications.ts';
import { addEmails } from './mail-contacts.ts';
import { stamp } from './sessions.ts';
import { isMissing } from './vacancy-match.ts';
import { type JudgedLetter, type Question, type State, briefly, changeState, ownOf, pair, toLabel } from './mail-state.ts';

// ---- Saving

export const isStatus = (k: MailKind): k is 'rejected' | 'interview' => k === 'rejected' || k === 'interview';

/** The mark of a letter, by its date: a later click of the user wins, unless they have just `confirmed` it. The first letter's date stays. */
function setMark(a: Application, { kind, date: at }: JudgedLetter, confirmed: boolean): boolean {
  if (!isStatus(kind) || a[`${kind}At`]) return false;
  const mark = { kind, value: true, at };
  if (!confirmed) return applyMark(a, mark);
  applyClick(a, mark);
  return true;
}

/**
 * Saves the letters to the vacancy folder, their texts first, then the application with their marks, in one write: a
 * letter that is there has been dealt with. One saved before is never saved or (unless `confirmed`) marked again.
 */
export function saveLetters(ref: ApplicationRef, letters: JudgedLetter[], thread: number, confirmed = false): LinkedLetter[] {
  const marked = new Set<string>();
  const changed = new Set<string>();
  // A folder renamed or deleted by hand is not made again under its old name (the user's decision, 2026-12-16; said at
  // the start, server.ts): its letters are listed without their texts.
  const there = fs.existsSync(ref.folder);
  ref.app = updateApplication(ref.folder, (a) => {
    const mail = [...(a.mail ?? [])];
    for (const l of [...letters].sort((x, y) => x.date.localeCompare(y.date))) {
      const saved = mail.find((m) => m.id === l.id);
      if (saved && !confirmed) continue;
      if (saved) {
        saved.kind = l.kind;
        if (l.asks !== undefined) Object.assign(saved, { asks: l.asks, meeting: l.meeting });
        if (toTrash(l, thread) && !saved.trash) saved.trash = 'wanted';
      } else mail.push(writeLetter(ref.folder, l, toTrash(l, thread), 'mail', there));
      changed.add(l.id);
      if (setMark(a, l, confirmed)) marked.add(l.id);
    }
    a.mail = mail.sort((x, y) => x.date.localeCompare(y.date));
    const saved = letters.filter((l) => changed.has(l.id));
    addLetterEmails(a, saved.map((l) => [l.from, ...l.to, l.text].join('\n')), [...ownOf(path.dirname(ref.folder), saved.map((l) => l.url)), ...saved.filter((l) => l.sent).flatMap((l) => addressesIn(l.from))]);
  });
  return linkedLetters(ref, changed, marked);
}

export function addLetterEmails(a: Application, texts: string[], own: string[]): void {
  const emails = addEmails(a.emails ?? [], texts.join('\n'), 'letter', [...own, ...(a.emailsRemoved ?? [])]);
  if (emails.length) a.emails = emails;
}

export const linkedLetters = ({ app }: ApplicationRef, ids: Set<string>, marked: Set<string>): LinkedLetter[] =>
  (app.mail ?? []).filter((m) => ids.has(m.id)).map((letter) => ({ application: shownSession(app), company: app.company, title: app.title, letter, marked: marked.has(letter.id) }));

/** `text`: false for a vacancy folder renamed or deleted by hand (its row is still there): the letter is listed without its text. */
export function writeLetter(folder: string, l: JudgedLetter, toTrash: boolean, dir = 'mail', text = true): MailRef {
  const site = l.from.replace(/^.*@/, '').replace(/[^\w.-]/g, '');
  const file = `${dir}/${stamp(new Date(l.date))}_${site}_${l.id}.md`;
  const head = [
    `# ${l.subject}`, '', `From: ${l.from}`, `To: ${l.to.join(', ')}`, `Date: ${l.date}`, `Gmail: ${l.url}`,
    ...(l.attachments.length ? [`Attachments: ${l.attachments.join(', ')}`] : []),
  ];
  if (text) {
    fs.mkdirSync(path.join(folder, dir), { recursive: true });
    fs.writeFileSync(path.join(folder, file), `${head.join('\n')}\n\n${l.text}\n`);
  }
  return { ...briefly(l), threadId: l.threadId, file, addresses: addressesIn([l.from, ...l.to, l.text].join('\n')), ...(toTrash && { trash: 'wanted' }), ...(l.asks !== undefined && { asks: l.asks }), ...(l.meeting && { meeting: l.meeting }) };
}

/** Letters taken away from their vacancies, or never linked, to be linked by hand: their texts are here. */
export const unlinkedDir = (rootDir: string) => path.join(rootDir, 'mail', 'unlinked');
/** Adds them to `unlinked` of the mail state, in place of the same letters. */
export const addUnlinked = (s: State, letters: MailRef[]) => {
  const ids = new Set(letters.map((m) => m.id));
  s.unlinked = [...(s.unlinked ?? []).filter((m) => !ids.has(m.id)), ...letters];
};

/** Kept to be linked by hand (as a thread taken away): an unsure kind is 'other'. Returns them for the report. */
export function keepUnlinked(rootDir: string, letters: JudgedLetter[]): MailBrief[] {
  const kept = letters.map((l) => writeLetter(path.join(rootDir, 'mail'), l.sure ? l : { ...l, kind: 'other' }, false, 'unlinked')); // in unlinkedDir
  changeState(rootDir, (s) => addUnlinked(s, kept));
  return letters.map((l) => briefly({ ...l, kind: 'other' }));
}

/** A letter as writeLetter saved it; null when its file was deleted. */
export function readLetter(folder: string, m: MailRef): SavedLetter | null {
  let md: string;
  try {
    md = fs.readFileSync(path.join(folder, 'mail', path.basename(m.file)), 'utf8').replace(/\r\n/g, '\n');
  } catch (e) {
    if (isMissing(e)) return null;
    throw e;
  }
  // "# subject", an empty line, the head, an empty line, the text (which can look like a head itself).
  const [, , head = '', ...text] = md.match(/^(.*)\n\n([^]*?)\n\n([^]*)$/) ?? [];
  return { to: head.match(/^To: (.*)$/m)?.[1] ?? '', text: (text[0] ?? md).trim() };
}

/** A saved letter's sender, recipients and text, for the addresses in them. */
export const savedText = (folder: string, m: MailRef) => [m.from, ...Object.values(readLetter(folder, m) ?? {})].join('\n');

/** The letters as they are in the application now (moved to the trash since). */
export const refreshed = (list: LinkedLetter[], apps: ApplicationRef[]): LinkedLetter[] => {
  const now = new Map(apps.flatMap(({ app }) => (app.mail ?? []).map((letter) => [letter.id, { letter, application: shownSession(app), company: app.company, title: app.title }])));
  return list.map((x) => ({ ...x, ...now.get(x.letter.id) }));
};

/**
 * Asks about what is not certain, then saves what is (in this order: a saved letter is not looked at again).
 * `thread`: how many letters it has; `asked`: the user has just said which vacancy it is (its letters are labelled already).
 */
export function settle(rootDir: string, threadId: string, thread: number, decided: { ref: ApplicationRef; certain: boolean; letters: JudgedLetter[] } | null, asked = false): LinkedLetter[] {
  const questions: Question[] = [];
  if (decided) {
    const application = decided.ref.app.sessionIds[0]!;
    if (!decided.certain) questions.push({ id: threadId, application, linked: false, letters: decided.letters });
    // Not when that mark is set already: the answer would change nothing (the user's decision: never ask what is known).
    else for (const l of decided.letters) if (!l.sure && isStatus(l.kind) && !decided.ref.app[`${l.kind}At`]) questions.push({ id: l.id, application, linked: true, letters: [l] });
  }
  changeState(rootDir, (s) => {
    if (decided && !asked) s.toLabel = toLabel(s, decided.letters.map(briefly)); // an asked one got it when it was asked
    const refused = (q: Question) => !q.linked && s.refused?.includes(pair(q.id, q.application));
    // A newer letter of the thread: the question about all of it is asked anew, or not at all.
    s.questions = [...s.questions.filter((q) => (q.linked || q.id !== threadId) && !questions.some((x) => x.id === q.id)), ...questions.filter((q) => !refused(q))];
  });
  // A kind that is not certain is not written down before the answer.
  // Unsure (its quote is not in it): 'other', never moved to the trash; asked about only when its mark is not set yet.
  return decided?.certain ? saveLetters(decided.ref, decided.letters.map((l) => (l.sure ? l : { ...l, kind: 'other' as const })), thread) : [];
}

/** Once saved, see `trashable`; never one the user wrote, and a conversation's receipt is never moved. */
const toTrash = (l: JudgedLetter, thread: number) => !l.sent && trashable(l, thread === 1);
