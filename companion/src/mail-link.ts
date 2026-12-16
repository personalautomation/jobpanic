// Linking letters to a vacancy by hand, on its page: a conversation is found in Gmail (or among the saved ones), linked,
// moved from another vacancy, or taken away. The user's choice is certain; only what each letter means is judged as in a check.
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../../shared/i18n.ts';
import { type FoundThread, gmailUrl, type LinkedLetter, type MailAnswer, type MailRef, type MailSearch, addLinked, inTelegram, trashWanted } from '../../shared/mail.ts';
import { applyMark } from '../../shared/marks.ts';
import { once } from '../../shared/once.ts';
import { errorText, messageOf } from '../../shared/problems.ts';
import { type Application, type ApplicationRef, listApplications, onDisk, shownSession, updateApplication } from './applications.ts';
import { write } from './store.ts';
import { type Letter, type MailDeps, changeState, pair, readState, shown, knownMailbox, ownOf, stateWritable } from './mail-state.ts';
import { addInvites, readThread } from './mail-read.ts';
import { decide, judge, linkedTo } from './mail-judge.ts';
import { addLetterEmails, addUnlinked, isStatus, linkedLetters, refreshed, savedText, settle, unlinkedDir } from './mail-save.ts';
import { trashReceipts } from './mail-trash.ts';
import { contactsIn, keepEmails } from './mail-contacts.ts';
import { isMissing } from './vacancy-match.ts';

const PAGE = 25;
const MAX_QUERY = 200;


/** Gmail's ids begin with the time in milliseconds (its list has no dates). Not documented: only to show. */
function dateOf(threadId: string): string {
  if (!/^[0-9a-f]{16}$/.test(threadId)) return '';
  const ms = Number(BigInt(`0x${threadId}`) >> 20n);
  return ms > Date.parse('2004-04-01') && ms < Date.parse('2100-01-01') ? new Date(ms).toISOString() : '';
}

const lettersOf = (list: MailRef[], threadId: string) => list.filter((m) => m.threadId === threadId);

/** The conversations of this search in Gmail (its own search language), then the saved ones with all its words, which may be in the trash there. */
export async function searchMail(rootDir: string, given: string, d: Pick<MailDeps, 'gmail'>): Promise<MailSearch> {
  const query = given.replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY);
  if (!query) throw new Error(tr('Введите, что искать.', 'Enter what to look for.'));
  let listed: any[] = [];
  let problem: string | undefined;
  try {
    const [r] = (await d.gmail('search_threads', [{ query, pageSize: PAGE }])).results;
    const found = r && 'data' in r && r.data && typeof r.data === 'object' ? (r.data.threads ?? []) : null;
    if (Array.isArray(found)) listed = found;
    else problem = r && 'error' in r ? r.error : '?';
  } catch (e) {
    console.warn(`mail: not searched: ${errorText(e)}`);
    problem = messageOf(e);
  }
  const apps = listApplications(rootDir);
  const linkOf = (threadId: string) => {
    const app = linkedTo(apps, threadId)?.app;
    return app && { application: shownSession(app), company: app.company, title: app.title };
  };
  const threads = new Map<string, FoundThread>();
  // In the user's mailbox (the one the mail check keeps, else the saved letters' links'): account 0 of the browser may be another one.
  const mailbox = knownMailbox(readState(rootDir), apps.flatMap(({ app }) => (app.mail ?? []).map((m) => m.url)));
  for (const t of listed) {
    const [first] = t.messages ?? [];
    if (typeof t.id !== 'string' || !first) continue;
    threads.set(t.id, { threadId: t.id, url: gmailUrl(mailbox, `all/${t.id}`), date: dateOf(t.id), from: first.sender ?? '', subject: first.subject ?? '', letters: t.messageCount ?? t.messages.length, linked: linkOf(t.id) });
  }
  const words = query.toLowerCase().split(' ');
  const saved = [...apps.flatMap(({ app }) => (app.mail ?? []).map((m) => ({ m, about: `${app.company} ${app.title}` }))), ...(readState(rootDir).unlinked ?? []).map((m) => ({ m, about: '' }))];
  for (const { m, about } of saved) {
    if (threads.has(m.threadId) || !words.every((w) => `${m.from} ${m.subject} ${about}`.toLowerCase().includes(w))) continue;
    const letters = saved.filter((x) => x.m.threadId === m.threadId).length;
    threads.set(m.threadId, { threadId: m.threadId, url: m.url, date: m.date, from: m.from, subject: m.subject, letters, linked: linkOf(m.threadId) });
  }
  return { threads: [...threads.values()], ...(problem && { problem }) };
}

/** All of them and one of them, as they are now. */
function read(rootDir: string, folder: string): { apps: ApplicationRef[]; ref: ApplicationRef } {
  const apps = listApplications(rootDir);
  const ref = apps.find((a) => a.folder === folder);
  if (!ref) throw new Error(tr('Папка этой вакансии не найдена.', 'The folder of this vacancy was not found.'));
  return { apps, ref };
}

/** Puts letters saved before (their texts are in `from`) into the vacancy folder, with their marks. The texts are copied first. */
function putIn(ref: ApplicationRef, letters: MailRef[], from: string): LinkedLetter[] {
  const dir = path.join(ref.folder, 'mail');
  fs.mkdirSync(dir, { recursive: true }); // the folder is there (`onDisk` in `link`)
  for (const { file } of letters)
    try {
      fs.copyFileSync(path.join(from, path.basename(file)), path.join(dir, path.basename(file)));
    } catch (e) {
      if (!isMissing(e)) throw e; // deleted by the user: the entry is still true
    }
  const marked = new Set<string>();
  ref.app = updateApplication(ref.folder, (a) => {
    const added = letters.filter((l) => !a.mail?.some((m) => m.id === l.id));
    a.mail = [...(a.mail ?? []), ...added].sort((x, y) => x.date.localeCompare(y.date));
    for (const l of added) if (isStatus(l.kind) && !a[`${l.kind}At`] && applyMark(a, { kind: l.kind, value: true, at: l.date })) marked.add(l.id);
    addLetterEmails(a, added.map((m) => savedText(ref.folder, m)), ownOf(path.dirname(ref.folder), added.map((m) => m.url)));
  });
  return linkedLetters(ref, new Set(letters.map((l) => l.id)), marked);
}

/**
 * Takes the conversation away from the vacancy, with what it brought: its marks (not one the user clicked since), unless
 * another letter says the same, and the addresses no other letter has (they would link more letters here).
 * Returns what it was; the files stay for the caller.
 */
function takeOut(ref: ApplicationRef, threadId: string): MailRef[] {
  const taken = lettersOf(ref.app.mail ?? [], threadId);
  ref.app = updateApplication(ref.folder, (a: Application) => {
    a.mail = (a.mail ?? []).filter((m) => m.threadId !== threadId);
    for (const kind of ['rejected', 'interview'] as const) {
      const at = a[`${kind}At`];
      if (!at || (a[`${kind}ChangedAt`] ?? at) !== at || !taken.some((l) => l.kind === kind && l.date === at)) continue;
      delete a[`${kind}At`];
      delete a[`${kind}ChangedAt`];
      const other = a.mail.find((l) => l.kind === kind);
      if (other) applyMark(a, { kind, value: true, at: other.date });
    }
    // Only with the texts at hand: a folder gone from the disk would lose every address a letter's body brought.
    if (a.emails && fs.existsSync(ref.folder)) a.emails = keepEmails(a.emails, a.mail.map((m) => savedText(ref.folder, m)).join('\n'));
  });
  return taken;
}

const removeFiles = (dir: string, letters: MailRef[]) => letters.forEach((l) => fs.rmSync(path.join(dir, path.basename(l.file)), { force: true }));

/** Links the conversation to the vacancy, whatever it was linked to. The letters are read in Gmail, but one that is moved is here. */
export const linkThread = (rootDir: string, folder: string, threadId: string, d: MailDeps): Promise<MailAnswer<ApplicationRef>> =>
  once(['link', rootDir, folder, threadId], () => link(rootDir, folder, threadId, d));

async function link(rootDir: string, folder: string, threadId: string, d: MailDeps): Promise<MailAnswer<ApplicationRef>> {
  stateWritable();
  let { apps, ref } = read(rootDir, folder);
  onDisk(ref.folder); // the letters' texts would have nowhere to go (and are removed where they were); unlinking needs no folder
  const stored = () => lettersOf(readState(rootDir).unlinked ?? [], threadId);
  let letters: Letter[] = [];
  let judgement;
  const problems: string[] = [];
  const known = () => ({ contacts: contactsIn(apps), words: new Map(), own: [], refused: () => false });
  // A message of Telegram is not in Gmail: only one taken away before can be linked, from its saved copy.
  if (inTelegram(threadId) && !linkedTo(apps, threadId) && !stored().length) throw new Error(tr('Это сообщение Telegram не сохранено: привязать его нельзя.', 'This Telegram message is not saved: it cannot be linked.'));
  if (!linkedTo(apps, threadId) && !inTelegram(threadId))
    try {
      const [r] = (await d.gmail('get_thread', [{ threadId }])).results;
      letters = (r && 'data' in r && readThread(r.data)) || [];
      if (!letters.length || letters.some((l) => l.threadId !== threadId)) throw new Error(`${tr('Письмо не прочитано', 'The letter was not read')}${r && 'error' in r ? `: ${r.error}` : ''}`);
      await addInvites(d.gmail, letters, () => true, problems);
      judgement = (await judge(d, [letters], apps, known(), ref)).result.threads.find((j) => j.thread === 1);
      if (!judgement) throw new Error(tr('Письмо не разобрано, попробуйте ещё раз.', 'The letter was not understood, try again.'));
      // It may have been linked meanwhile, by a check. From here nothing waits.
      ({ apps, ref } = read(rootDir, folder));
    } catch (e) {
      if (!stored().length) throw e;
      // Taken away before: its letters are here, also when Gmail does not have them any more.
      console.warn(`mail: a conversation taken away before was not read again: ${errorText(e)}`);
      problems.push(`${tr('Привязаны сохранённые письма, новых в Gmail прочитать не удалось', 'The saved letters are linked, new ones could not be read in Gmail')}: ${messageOf(e)}`);
      judgement = undefined;
      ({ apps, ref } = read(rootDir, folder));
    }

  const changed = new Set([ref]);
  let linked: LinkedLetter[] = [];
  const from = linkedTo(apps, threadId);
  if (from && from !== ref) {
    // Taken out first: a letter belongs to one vacancy (store.ts); in one transaction. Its texts are copied before they go.
    const moved = write(() => {
      const out = takeOut(from, threadId);
      linked = putIn(ref, out, path.join(from.folder, 'mail'));
      return out;
    });
    removeFiles(path.join(from.folder, 'mail'), moved);
    changed.add(from);
  } else if (!from) {
    const back = stored();
    if (back.length) linked = putIn(ref, back, unlinkedDir(rootDir));
    const decided = judgement && decide(letters, judgement, apps, known(), ref);
    if (decided) linked = addLinked(linked, settle(rootDir, threadId, letters.length, decided));
    removeFiles(unlinkedDir(rootDir), back);
  }
  const ids = ref.app.sessionIds;
  const mine = new Set((ref.app.mail ?? []).filter((m) => m.threadId === threadId).map((m) => m.id));
  changeState(rootDir, (s) => {
    s.seen = [...new Set([...s.seen, ...mine])];
    s.unlinked = s.unlinked?.filter((m) => m.threadId !== threadId);
    s.refused = s.refused?.filter((p) => !ids.some((id) => p === pair(threadId, id)));
    // Not asked any more which vacancy it is; what a letter of it means is now asked about this one.
    s.questions = s.questions.filter((q) => q.linked || q.id !== threadId).map((q) => (q.linked && mine.has(q.id) ? { ...q, application: ids[0]! } : q));
  });
  return answer(rootDir, d, changed, linked, problems);
}

async function answer(rootDir: string, d: MailDeps, changed: Set<ApplicationRef>, linked: LinkedLetter[], problems: string[]): Promise<MailAnswer<ApplicationRef>> {
  const trashed = linked.some((l) => trashWanted(l.letter)) ? await trashReceipts(rootDir, d) : null;
  const apps = listApplications(rootDir);
  const applications = apps.filter((a) => [...changed].some((c) => c.folder === a.folder));
  return { questions: shown(readState(rootDir).questions, apps), linked: refreshed(linked, applications), trashed: trashed?.moved ?? 0, trashedLetters: trashed?.letters ?? [], problems: [...problems, ...(trashed?.problems ?? [])], applications };
}

/**
 * Takes the conversation away from the vacancy. It is never linked to it again by itself, only by hand. Nothing is
 * deleted: the texts move to <root>/mail/unlinked (a receipt may be in the trash in Gmail already).
 */
export function unlinkThread(rootDir: string, folder: string, threadId: string, d: MailDeps): Promise<MailAnswer<ApplicationRef>> {
  stateWritable();
  const { ref } = read(rootDir, folder);
  const letters = lettersOf(ref.app.mail ?? [], threadId);
  if (letters.length) {
    const dir = unlinkedDir(rootDir);
    const kept = letters.map((l) => path.basename(l.file));
    fs.mkdirSync(dir, { recursive: true });
    for (const file of kept)
      try {
        fs.copyFileSync(path.join(ref.folder, 'mail', file), path.join(dir, file));
      } catch (e) {
        if (!isMissing(e)) throw e;
      }
    const ids = new Set(letters.map((l) => l.id));
    changeState(rootDir, (s) => {
      addUnlinked(s, letters);
      s.refused = [...new Set([...(s.refused ?? []), pair(threadId, ref.app.sessionIds[0]!)])];
      s.questions = s.questions.filter((q) => q.id !== threadId && !ids.has(q.id));
    });
    removeFiles(path.join(ref.folder, 'mail'), takeOut(ref, threadId));
  }
  return answer(rootDir, d, new Set([ref]), [], []);
}
