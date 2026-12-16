import fs from 'node:fs';
import path from 'node:path';
import { type LinkedLetter, type MailBrief, type MailKind, type MailRef, type SavedLetter, trashable } from '../../shared/mail.ts';
import { addressesIn } from '../../shared/mail-address.ts';
import { applyClick, applyMark } from '../../shared/marks.ts';
import { type Application, type ApplicationRef, shownSession, updateApplication } from './applications.ts';
import { addEmails } from './mail-contacts.ts';
import { stamp } from './sessions.ts';
import { readIn, store, write } from './store.ts';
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
 * Saves the letters to the vacancy, their texts with them, and its marks, in one write: a letter that is there has been
 * dealt with. One saved before is never saved or (unless `confirmed`) marked again.
 */
export function saveLetters(ref: ApplicationRef, letters: JudgedLetter[], thread: number, confirmed = false): LinkedLetter[] {
  const marked = new Set<string>();
  const changed = new Set<string>();
  ref.app = updateApplication(ref.folder, (a) => {
    const mail = [...(a.mail ?? [])];
    for (const l of [...letters].sort((x, y) => x.date.localeCompare(y.date))) {
      const saved = mail.find((m) => m.id === l.id);
      if (saved && !confirmed) continue;
      if (saved) {
        saved.kind = l.kind;
        if (l.asks !== undefined) Object.assign(saved, { asks: l.asks, meeting: l.meeting });
        if (toTrash(l, thread) && !saved.trash) saved.trash = 'wanted';
      } else mail.push(writeLetter(l, toTrash(l, thread)));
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

/**
 * Keeps its text in the database (store.ts, `letter_text`: as it is, by its id alone, whatever vacancy it is linked to).
 * `file`: the name it has as a file (`dir` for one of no vacancy): the vacancy's folder in deleted\ gets it so, and the
 * page opens it so (`letterFile`).
 */
export function writeLetter(l: JudgedLetter, toTrash: boolean, dir = 'mail'): MailRef {
  const site = l.from.replace(/^.*@/, '').replace(/[^\w.-]/g, '');
  const file = `${dir}/${stamp(new Date(l.date))}_${site}_${l.id}.md`;
  const head = [
    `# ${l.subject}`, '', `From: ${l.from}`, `To: ${l.to.join(', ')}`, `Date: ${l.date}`, `Gmail: ${l.url}`,
    ...(l.attachments.length ? [`Attachments: ${l.attachments.join(', ')}`] : []),
  ];
  setText(l.id, `${head.join('\n')}\n\n${l.text}\n`);
  return { ...briefly(l), threadId: l.threadId, file, ...(toTrash && { trash: 'wanted' }), ...(l.asks !== undefined && { asks: l.asks }), ...(l.meeting && { meeting: l.meeting }) };
}

const setText = (id: string, text: string) => write(() => void store().prepare('INSERT OR REPLACE INTO letter_text (message_id, text) VALUES (?, ?)').run(id, text));
/** The letter's text as it was saved (the .md file of before); null when there is none. */
export const letterText = (id: string): string | null => (store().prepare('SELECT text FROM letter_text WHERE message_id = ?').get(id) as { text: string } | undefined)?.text ?? null;
/** Adds them to `unlinked` of the mail state, in place of the same letters. */
export const addUnlinked = (s: State, letters: MailRef[]) => {
  const ids = new Set(letters.map((m) => m.id));
  s.unlinked = [...(s.unlinked ?? []).filter((m) => !ids.has(m.id)), ...letters];
};

/** Kept to be linked by hand (as a thread taken away): an unsure kind is 'other'. Returns them for the report. */
export function keepUnlinked(rootDir: string, letters: JudgedLetter[]): MailBrief[] {
  const kept = letters.map((l) => writeLetter(l.sure ? l : { ...l, kind: 'other' }, false, 'unlinked'));
  changeState(rootDir, (s) => addUnlinked(s, kept));
  return letters.map((l) => briefly({ ...l, kind: 'other' }));
}

/** A letter as writeLetter saved it; null when it has no text (one saved before the database whose file was deleted). */
export function readLetter(m: Pick<MailRef, 'id'>): SavedLetter | null {
  const md = letterText(m.id)?.replace(/\r\n/g, '\n');
  if (md == null) return null;
  // "# subject", an empty line, the head, an empty line, the text (which can look like a head itself).
  const [, , head = '', ...text] = md.match(/^(.*)\n\n([^]*?)\n\n([^]*)$/) ?? [];
  return { to: head.match(/^To: (.*)$/m)?.[1] ?? '', text: (text[0] ?? md).trim() };
}

/** A saved letter's sender, recipients and text, for the addresses in them. */
export const savedText = (m: MailRef) => [m.from, ...Object.values(readLetter(m) ?? {})].join('\n');

/**
 * The texts saved as files before the database (`mail\*.md` of each vacancy folder, also one moved back from deleted\,
 * `<root>\mail\unlinked` and `<root>\mail\hirify`), read in and removed (store.ts, `readIn`): by the id their name ends with.
 */
export function importLetters(rootDir: string, folders: string[]): void {
  for (const dir of [path.join(rootDir, 'mail', 'unlinked'), path.join(rootDir, 'mail', 'hirify'), ...folders.map((f) => path.join(f, 'mail'))]) {
    let names: string[];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue; // none
    }
    for (const name of new Set(names.map((n) => n.replace(/\.importing$/, '')).filter((n) => n.endsWith('.md'))))
      readIn(path.join(dir, name), (text) => setText(name.slice(name.lastIndexOf('_') + 1, -3), text));
    try {
      fs.rmdirSync(dir); // when empty
    } catch {}
  }
}

/** The letters' texts as files again, as they were (a vacancy's folder moved to deleted\, `importLetters` reads them back). */
export function exportLetters(folder: string, letters: MailRef[]): void {
  for (const m of letters) {
    const text = letterText(m.id);
    if (text === null) continue;
    fs.mkdirSync(path.join(folder, 'mail'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'mail', path.basename(m.file)), text);
  }
}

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
