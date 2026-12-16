// The letters about the applications (the ✉ button of the panel): every new letter of every folder of Gmail but the
// trash is listed, those about an application are saved to its vacancy folder (`mail`, and in application.json), and
// a refusal or an invitation sets its mark. What is not certain is asked (the user's decision), so the model's word is
// checked here. An automatic "we got your application" goes to the trash in Gmail once it is saved (the user's
// decision), no other letter does. In <root>/mail/state.json: what was seen, and the questions with their letters.
import { isDeepStrictEqual } from 'node:util';
import { mentions, sameCompany } from '../../shared/company.ts';
import { tr } from '../../shared/i18n.ts';
import { addressesIn } from '../../shared/mail-address.ts';
import { type LinkedLetter, type MailAnswer, type MailBrief, type ReportedApplication, type MailCheck, type MailProgress, type MailQuestions, type MailRef, type MailReport, addLinked, addReported, inTelegram, TELEGRAM_CHAT } from '../../shared/mail.ts';
import { sentByProof } from '../../shared/marks.ts';
import { once } from '../../shared/once.ts';
import { sumCosts } from '../../shared/price.ts';
import { errorText, messageOf } from '../../shared/problems.ts';
import { type ApplicationRef, readApplication, scanApplications, shownSession, updateApplication } from './applications.ts';
import { GMAIL_MODEL, gmail } from './gmail.ts';
import { type LlmSettings, runStructured } from './llm.ts';
import { contactsIn, ownWords, readTexts, saveEmails, withAddress } from './mail-contacts.ts';
import { mustBeComplete } from './vacancy-match.ts';
import { type Judgement, type Letter, type MailDeps, addOffer, briefly, changeState, knownMailbox, offerOf, ownOf, pair, readState, shown, toLabel, workAddresses } from './mail-state.ts';
import { addInvites, byHirifyMail, chunks, daySearches, readThread, telegramLetter } from './mail-read.ts';
import { type Known, TRIAGE_SCHEMA, TRIAGE_SYSTEM, choose, decide, hirifyOf, judge, linkedTo, readOldFacts } from './mail-judge.ts';
import { keepUnlinked, refreshed, saveLetters, savedText, settle } from './mail-save.ts';
import { chatLetters, vacancyChats } from './mail-telegram.ts';
import { type Trashed, labelWork, trashLoose, trashReceipts, writerIsMe } from './mail-trash.ts';

/** Every letter from them is an advertisement of other jobs. Never a sender that also writes about applications (jobs-noreply@linkedin.com). */
const DIGESTS = /^(?:jobalerts-noreply@linkedin\.com|team@hi\.wellfound\.com|hello@workingnomads\.com|donotreply@match\.indeed\.com|.*jobnotification@.*jobs2web\.com)$/i;

/** The most the search gives, and it has no next page: the letters are listed day by day. */
const PAGE = 50;
const DAYS_PER_RUN = 10;
const THREADS_PER_RUN = 6;

/** Raised with each new rule that can link letters left out before: the next check lists them all again (and reads few). 2: addresses, 3: those of the letters. */
const RULES = 3;

export const mailDeps = (s: LlmSettings, sessionsDir: string): MailDeps => ({
  gmail,
  sessionsDir,
  ask: (system, user, schema) => runStructured({ ...s, model: GMAIL_MODEL }, system, user, schema, { effort: 'medium' }),
  now: () => new Date(),
});

interface Listed {
  /** The new ones. */
  ids: string[];
  from: string;
  subject: string;
  /** All that its letters in the list are from and to. */
  addresses: string[];
}

// ---- The requests (for linking by hand see mail-link.ts)

/** `apps`: read already by the request (they are read once per request). */
export function mailQuestions(rootDir: string, apps?: ApplicationRef[]): MailQuestions {
  const { questions, until } = readState(rootDir);
  return { questions: questions.length ? shown(questions, apps ?? scanApplications(rootDir).apps) : [], checkedAt: until };
}

const running = new Map<string, MailProgress>();
export const mailProgress = (rootDir: string): MailProgress | null => running.get(rootDir) ?? null;

export const checkMail = (rootDir: string, d: MailDeps): Promise<MailCheck<ApplicationRef>> =>
  once(['mail', rootDir], () => check(rootDir, d).finally(() => running.delete(rootDir)));

async function check(rootDir: string, d: MailDeps): Promise<MailCheck<ApplicationRef>> {
  const startedAt = new Date().toISOString();
  const progress = (step: MailProgress['step'], share: number, done = 0, total = 0) => void running.set(rootDir, { step, share, done, total, startedAt });
  progress('list', 0);
  const scan = scanApplications(rootDir);
  mustBeComplete(scan.unreadable); // a letter could go to another application of the company
  const before = snapshot(scan.apps);
  // Proof from before "sent" followed it, letters and refusals or interviews clicked (sentByProof, in every write).
  for (const ref of scan.apps) if (sentByProof(structuredClone(ref.app))) ref.app = updateApplication(ref.folder, () => {});
  // Saved before refusals went to the trash too: never moved, so never taken back from it (that one has its time).
  const oldRefusal = (m: MailRef) => m.kind === 'rejected' && !m.trash && !writerIsMe(m) && !inTelegram(m.id);
  for (const ref of scan.apps)
    if (ref.app.mail?.some(oldRefusal)) ref.app = updateApplication(ref.folder, (a) => a.mail?.filter(oldRefusal).forEach((m) => (m.trash = 'wanted')));
  changeState(rootDir, (s) => {
    if (s.labeledOld) return;
    s.toLabel = toLabel(s, scan.apps.flatMap((a) => (a.app.mail ?? []).map(briefly)));
    s.labeledOld = true;
  });
  // One without an analysis cannot be asked about.
  const apps = scan.apps.filter((a) => a.app.sessionIds.length);
  const costs: (number | null)[] = [];
  const problems: string[] = [];
  let linked: LinkedLetter[] = [];
  const unlinked: MailReport['unlinked'] = [];
  const offers: MailBrief[] = [];
  const changed = new Set<ApplicationRef>();
  const state = readState(rootDir);
  const now = d.now();
  const first = apps.map((a) => a.app.createdAt).sort()[0];
  if (!first) return { report: { at: now.toISOString(), found: 0, digests: 0, notWork: 0, read: 0, linked, unlinked, trashed: 0, problems, costUsd: 0 }, questions: [], applications: [] };

  const refusedPairs = () => new Set(readState(rootDir).refused ?? []);
  let refused = refusedPairs();
  const isIn = (pairs: Set<string>, threadId: string, ref: ApplicationRef) => ref.app.sessionIds.some((id) => pairs.has(pair(threadId, id)));
  const texts = readTexts(apps, d.sessionsDir);
  // The user's mailbox, from every Gmail link known, kept in state.json (`knownMailbox`).
  const links = [...apps.flatMap(({ app }) => [...app.urls, ...(app.mail ?? []).map((m) => m.url)]), ...(state.offers ?? []).map((o) => o.url)];
  const mailbox = knownMailbox(state, links);
  if (mailbox && !state.mailbox) changeState(rootDir, (s) => void (s.mailbox = mailbox));
  // A resume that cannot be read keeps those known (an empty list is not saved).
  if (d.addresses?.length && !isDeepStrictEqual(d.addresses, state.addresses)) changeState(rootDir, (s) => void (s.addresses = d.addresses));
  const own = [...new Set(ownOf(rootDir, links))];
  for (const ref of saveEmails(texts, own, (ref) => ref.app.mail!.map((m) => savedText(ref.folder, m)).join('\n'))) changed.add(ref);
  const known: Known = {
    // As they are now: a letter just linked brings its addresses.
    get contacts() {
      return contactsIn(apps);
    },
    words: ownWords(texts),
    own,
    refused: (threadId, ref) => isIn(refused, threadId, ref),
    hirify: d.hirify,
  };
  // Asked about by older rules, or before "sent" was clicked: what they say now. (The model's "sure" is not kept.)
  for (const q of state.questions.filter((q) => !q.linked)) {
    if (linkedTo(apps, q.id)) continue;
    const asked = apps.find((a) => a.app.sessionIds.includes(q.application));
    // A message of a recruiter's chat is never decided by itself: it waits for the answer, or, its vacancy deleted, to be linked by hand.
    if (q.id.startsWith(TELEGRAM_CHAT)) {
      if (asked) continue;
      settle(rootDir, q.id, q.letters.length, null);
      keepUnlinked(rootDir, q.letters);
      unlinked.push(briefly({ ...q.letters.at(-1)!, kind: 'other' }));
      continue;
    }
    const vacancy = choose(q.letters, asked, false, apps, known);
    if (vacancy && !vacancy.certain) continue;
    linked.push(...settle(rootDir, q.id, q.letters.length, vacancy && { ...vacancy, letters: q.letters }));
    if (vacancy) changed.add(vacancy.ref);
    else unlinked.push(briefly({ ...q.letters.at(-1)!, kind: 'other' }));
  }

  // A day earlier: Gmail's days may be of another time zone.
  const from = new Date((state.rules === RULES && state.until) || first);
  from.setDate(from.getDate() - 1);
  const seen = new Set(state.seen);
  /** The new letters of each thread, with what the list says. */
  const threads = new Map<string, Listed>();
  const searches = chunks(daySearches(from, now), DAYS_PER_RUN);
  let listedAll = true;
  for (const [n, queries] of searches.entries()) {
    progress('list', (0.1 * n) / searches.length);
    const run = await d.gmail('search_threads', queries.map((query) => ({ query, pageSize: PAGE })));
    costs.push(run.costUsd);
    run.results.forEach((r, i) => {
      const listed = 'data' in r && r.data && typeof r.data === 'object' ? (r.data.threads ?? []) : null;
      if (!Array.isArray(listed)) {
        listedAll = false;
        return void problems.push(`${tr('Не прочитан список писем', 'The list of letters was not read')} (${queries[i]}): ${'error' in r ? r.error : '?'}`);
      }
      // Only said: the same day again would give the same letters.
      if (listed.length >= PAGE) problems.push(`${tr('Писем слишком много, прочитаны не все', 'Too many letters, not all were read')}: ${queries[i]}`);
      for (const t of listed)
        for (const m of t.messages ?? []) {
          const listed: Listed = threads.get(t.id) ?? { ids: [], from: m.sender ?? '', subject: m.subject ?? '', addresses: [] };
          if (!seen.has(m.id) && !listed.ids.includes(m.id)) listed.ids.push(m.id);
          listed.addresses.push(m.sender ?? '', ...(m.toRecipients ?? []), ...(m.ccRecipients ?? []));
          threads.set(t.id, listed);
        }
    });
  }
  const count = (list: Listed[]) => list.reduce((n, t) => n + t.ids.length, 0);
  const done = (ids: string[]) => changeState(rootDir, (s) => void (s.seen = [...new Set([...s.seen, ...ids])]));

  // With an address from a vacancy: read whatever its subject, and once again when it was left out before (the rule is
  // newer than the check, or the folder than the letter). Which of the addresses is the user's must be known: it is in every letter.
  const revisited = new Set(state.revisited ?? []);
  const asking = new Set(readState(rootDir).questions.map((q) => q.id));
  const addressed = new Map<string, ApplicationRef[]>();
  if (own.length) {
    const { contacts } = known;
    for (const [id, t] of threads) {
      const refs = withAddress(contacts, t.addresses, own).flatMap(({ ref }) => (known.refused(id, ref) ? [] : [ref]));
      if (refs.length && !linkedTo(apps, id)) addressed.set(id, refs);
    }
  }
  // Hirify's letters name the application only in their text: read once more when the extension gave its applications.
  const fromHirify = (id: string, t: Listed) => !!d.hirify?.length && byHirifyMail(t.from) && !linkedTo(apps, id) && !revisited.has(pair(id, 'hirify'));
  const hirifyRead = new Set([...threads].filter(([id, t]) => fromHirify(id, t)).map(([id]) => id));
  for (const id of hirifyRead) addressed.set(id, addressed.get(id) ?? []);
  for (const [id, t] of threads) {
    const again = !asking.has(id) && (addressed.get(id)?.some((ref) => !isIn(revisited, id, ref)) || fromHirify(id, t));
    if (!t.ids.length && !again) threads.delete(id);
  }

  // Only the letters that may be about work are read; the others' texts never leave Gmail.
  progress('choose', 0.1);
  // To the candidate's address for applications (the configuration's `workAddress`): about work, read and labelled; lists of new jobs still dropped.
  const work = workAddresses();
  const toWork = new Set([...threads].filter(([, t]) => !DIGESTS.test(t.from) && t.addresses.flatMap(addressesIn).some((a) => work.includes(a))).map(([id]) => id));
  const readAnyway = (id: string) => !!linkedTo(apps, id) || addressed.has(id) || toWork.has(id);
  const asked = [...threads].filter(([id, t]) => !DIGESTS.test(t.from) && !readAnyway(id));
  const toRead = [...threads.keys()].filter(readAnyway);
  if (asked.length) {
    const companies = [...new Set(apps.map((a) => a.app.company))].join('; ');
    const lines = asked.map(([, t], i) => `${i + 1}. ${t.from} | ${t.subject}`);
    const { result, costUsd } = await d.ask<{ threads: number[] }>(TRIAGE_SYSTEM, `COMPANIES: ${companies}\n\nTHREADS\n${lines.join('\n')}`, TRIAGE_SCHEMA);
    costs.push(costUsd);
    toRead.push(...new Set(result.threads.flatMap((n) => asked[n - 1]?.[0] ?? [])));
  }
  const reading = new Set(toRead);
  const unread = [...threads].filter(([id]) => !reading.has(id)).map(([, t]) => t);
  done(unread.flatMap((t) => t.ids));
  const digests = count(unread.filter((t) => DIGESTS.test(t.from)));

  let read = 0;
  let passed = 0;
  /** What one thread's judgement does: linked, asked about, or left; then it is dealt with. */
  /** `given`: the only vacancy of a Telegram chat. */
  const take = (letters: Letter[], judgement: Judgement | undefined, given?: ApplicationRef) => {
    const threadId = letters[0]!.threadId;
    if (!judgement) return void problems.push(`${tr('Письмо не разобрано', 'A letter was not understood')}: ${letters[0]!.subject}`);
    read++;
    const decided = decide(letters, judgement, apps, known, given);
    if (!decided) unlinked.push(briefly({ ...letters.at(-1)!, kind: 'other' }));
    if (!decided && (judgement.work || toWork.has(threadId))) changeState(rootDir, (s) => void (s.toLabel = toLabel(s, letters.map((l) => briefly({ ...l, kind: 'other' })))));
    const offer = !decided && judgement.offer ? offerOf(letters, own, mailbox) : null;
    if (offer && addOffer(rootDir, offer)) offers.push(briefly({ id: offer.messageId, url: offer.url, date: offer.at, from: offer.from, subject: offer.subject, kind: 'other' }));
    linked.push(...settle(rootDir, threadId, letters.length, decided));
    if (decided?.certain) changed.add(decided.ref);
    // A refusal of Hirify for an application that is no vacancy here: saved and to the trash (the user's decision).
    const hirify = !decided && hirifyOf(letters, d.hirify);
    // Only when no application or analysis here is of that company (the user's decision, 2026-12-03): one may be this
    // vacancy, analysed from another page; then the letter stays unlinked, to be linked by hand. A name that may be no
    // name, or in Cyrillic (the analyses name companies in Latin letters): kept.
    const { company } = hirify ? hirify.item : { company: '' };
    const sure = sameCompany(company, company) && !/[а-яё]/i.test(company);
    if (hirify && !hirify.item.sessionIds?.length && !hirify.ref(apps) && sure && !hirify.item.companyHere && !apps.some((a) => sameCompany(a.app.company, company)) && /reject/i.test(hirify.item.stage))
      trashLoose(rootDir, letters.filter((l, n) => judgement.letters.some((x) => x.letter === n + 1 && x.kind === 'rejected' && x.sure && !!x.quote && mentions(`${l.subject}\n${l.text}`, x.quote))));
    const pairs = [...(addressed.get(threadId) ?? []).map((ref) => pair(threadId, ref.app.sessionIds[0]!)), ...(hirifyRead.has(threadId) ? [pair(threadId, 'hirify')] : [])];
    if (pairs.length) changeState(rootDir, (s) => void (s.revisited = [...new Set([...(s.revisited ?? []), ...pairs])]));
    done([...(threads.get(threadId)?.ids ?? []), ...letters.map((l) => l.id)]);
  };
  const judgeAndTake = async (got: Letter[][]) => {
    const { result, costUsd } = await judge(d, got, apps, known);
    costs.push(costUsd);
    // A question may have been answered, or a mark clicked, since they were read; from here nothing waits.
    for (const ref of apps) ref.app = readApplication(ref.folder) ?? ref.app;
    refused = refusedPairs();
    got.forEach((letters, t) => take(letters, result.threads.find((j) => j.thread === t + 1)));
  };
  // Reading a part takes about a half of its time, judging it the other.
  const reached = (step: 'read' | 'judge', done: number) => progress(step, 0.2 + (0.7 * done) / toRead.length, passed, toRead.length);
  for (const ids of chunks(toRead, THREADS_PER_RUN)) {
    try {
      reached('read', passed);
      const run = await d.gmail('get_thread', ids.map((threadId) => ({ threadId })));
      costs.push(run.costUsd);
      const got = run.results.flatMap((r, i) => {
        const letters = 'data' in r ? readThread(r.data) : null;
        if (letters?.length) return [letters];
        problems.push(`${tr('Письмо не прочитано', 'A letter was not read')}: ${threads.get(ids[i]!)!.subject}${'error' in r ? ` (${r.error})` : ''}`);
        return [];
      });
      if (!got.length) continue;
      // Only letters not saved: one saved has the line in its saved text already (one only seen, asked about or left out, has not).
      costs.push(await addInvites(d.gmail, got.flat(), (l) => !linkedTo(apps, l.threadId)?.app.mail?.some((m) => m.id === l.id), problems));
      reached('judge', passed + ids.length / 2);
      await judgeAndTake(got);
    } catch (e) {
      // The others are still read; these are tried again by the next check.
      console.warn(`mail: letters not read: ${errorText(e)}`);
      problems.push(messageOf(e));
    } finally {
      passed += ids.length;
    }
  }
  // Hirify's bot in Telegram: its messages without a vacancy (news of the applications), as letters of their own threads.
  const fromGmail = read;
  let fromTelegram = 0;
  try {
    const since = new Date(state.telegramUntil ?? first);
    if (state.telegramUntil) since.setDate(since.getDate() - 1);
    const notices = await d.telegram?.(since);
    const fresh = (notices ?? []).map(telegramLetter).filter((l) => !seen.has(l.id) && !linkedTo(apps, l.threadId));
    fromTelegram = fresh.length;
    progress('judge', 0.85, passed, toRead.length);
    for (const part of chunks(fresh, THREADS_PER_RUN)) {
      const got = part.map((l) => [l]);
      await judgeAndTake(got);
    }
    // One the model left out is read again next time.
    if (notices && read - fromGmail === fresh.length) changeState(rootDir, (s) => void (s.telegramUntil = now.toISOString()));
  } catch (e) {
    console.warn(`mail: Hirify's messages in Telegram not read: ${errorText(e)}`);
    problems.push(`${tr('Сообщения Hirify в Telegram не разобраны', "Hirify's messages in Telegram were not read")}: ${messageOf(e)}`);
  }
  // The vacancies' chats in Telegram (mail-telegram.ts): a chat of one vacancy is about it; of several, each message is asked about.
  try {
    const targets = vacancyChats(apps, d.sessionsDir);
    const chats = targets.chats.length || targets.usernames.length ? await d.chats?.(targets.chats, targets.usernames) : null;
    for (const t of chats ?? []) {
      if (t.error) {
        problems.push(`${tr('Чат Telegram не прочитан', 'A Telegram chat was not read')}: ${t.title}: ${t.error}`);
        continue;
      }
      const owners = targets.owners(t);
      // Its one vacancy, unless the user took the chat away from it, or it is linked to another one (then each message is asked about).
      const chat = `${TELEGRAM_CHAT}${t.chatId}`;
      const holder = linkedTo(apps, chat);
      const sole = owners.length === 1 && !known.refused(chat, owners[0]!) && (!holder || holder === owners[0]);
      const letters = owners.length ? chatLetters(t, owners, (id) => seen.has(id), sole) : [];
      if (!letters.length) continue;
      if (sole) {
        const { result, costUsd } = await judge(d, [letters], apps, known, owners[0]);
        costs.push(costUsd);
        for (const ref of apps) ref.app = readApplication(ref.folder) ?? ref.app;
        take(letters, result.threads.find((j) => j.thread === 1), owners[0]);
        continue;
      }
      // Never linked by itself: the model's choice among the chat's vacancies is a question (refused once, never asked again).
      const { result, costUsd } = await judge(d, letters.map((l) => [l]), owners, known);
      costs.push(costUsd);
      letters.forEach((l, n) => {
        const j = result.threads.find((x) => x.thread === n + 1);
        if (!j) return void problems.push(`${tr('Письмо не разобрано', 'A letter was not understood')}: ${l.subject}`);
        read++;
        const chosen = owners[j.application - 1];
        const decided = chosen && decide([l], j, owners, known, chosen);
        if (decided) settle(rootDir, l.threadId, 1, { ...decided, certain: false });
        else if (j.work) {
          // About work, to be linked by hand (Gmail's search does not find it); chatter is left.
          keepUnlinked(rootDir, [{ ...l, kind: 'other', sure: true }]);
          unlinked.push(briefly({ ...l, kind: 'other' }));
        }
        done([l.id]);
      });
    }
  } catch (e) {
    console.warn(`mail: the vacancies' chats in Telegram not read: ${errorText(e)}`);
    problems.push(`${tr('Чаты вакансий в Telegram не разобраны', "The vacancies' chats in Telegram were not read")}: ${messageOf(e)}`);
  }
  progress('trash', 0.9, passed, toRead.length);
  const old = await readOldFacts(apps, d);
  costs.push(...old.costs);
  problems.push(...old.problems);
  for (const ref of old.changed) changed.add(ref);
  const labeled = await labelWork(rootDir, d);
  costs.push(labeled.costUsd);
  problems.push(...labeled.problems);
  const trashed: Trashed = await trashReceipts(rootDir, d);
  costs.push(trashed.costUsd);
  for (const t of trashed.changed) {
    const ref = apps.find((a) => a.folder === t.folder);
    if (ref) ref.app = t.app;
    changed.add(ref ?? t);
  }
  linked = refreshed(linked, apps);
  const since = changesSince(before, scanApplications(rootDir).apps);
  const report: MailReport = {
    at: now.toISOString(), found: count([...threads.values()]) + fromTelegram, digests, notWork: count(unread) - digests, read, linked, unlinked,
    trashed: trashed.moved, trashedLetters: trashed.letters, labeled: labeled.labeled.length, labeledLetters: labeled.labeled, offers, ...since,
    problems: [...problems, ...trashed.problems], costUsd: sumCosts(costs),
  };
  const didSomething = read > 0 || linked.length > 0 || unlinked.length > 0 || trashed.moved > 0 || labeled.labeled.length > 0 || since.sentMarked.length > 0 || since.newEmails.length > 0 || offers.length > 0;
  const { questions } = changeState(rootDir, (s) => {
    // Otherwise the same days again: what was dealt with is known.
    if (listedAll && fromGmail === reading.size) {
      s.until = now.toISOString();
      if (known.own.length) s.rules = RULES; // else the addresses in the list were not looked at
    }
    if (didSomething) s.report = report;
  });
  return { report, ...(!didSomething && { previous: withLinks(readState(rootDir).report, apps) }), questions: shown(questions, apps), applications: [...changed] };
}

type Snapshot = Map<string, { applied?: string; emails: Set<string> }>;

/** What the report says changed in the applications: "sent" and the addresses, which are set in every write (no step returns them). */
const snapshot = (apps: ApplicationRef[]): Snapshot =>
  new Map(apps.map(({ folder, app }) => [folder, { applied: app.status === 'applied' ? (app.appliedAt ?? '') : undefined, emails: new Set((app.emails ?? []).map((e) => e.address)) }]));

function changesSince(before: Snapshot, apps: ApplicationRef[]): Required<Pick<MailReport, 'sentMarked' | 'newEmails'>> {
  const sentMarked: MailReport['sentMarked'] & {} = [];
  const newEmails: MailReport['newEmails'] & {} = [];
  for (const { folder, app } of apps) {
    const was = before.get(folder);
    const who: ReportedApplication = { application: shownSession(app), company: app.company, title: app.title };
    if (app.status === 'applied' && app.appliedBy && !was?.applied) sentMarked.push({ ...who, at: app.appliedAt ?? '' });
    const added = (app.emails ?? []).map((e) => e.address).filter((a) => !was?.emails.has(a));
    if (added.length) newEmails.push({ ...who, addresses: added });
  }
  return { sentMarked, newEmails };
}

/** Reports saved before have no analysis to open the vacancy by. */
const withLinks = (r: MailReport | undefined, apps: ApplicationRef[]) => r && { ...r, linked: refreshed(r.linked, apps) };

/** Yes: the letters are saved and the marks set as the question says. No: nothing, and it is not asked again. */
export async function answerMail(rootDir: string, id: string, yes: boolean, d: MailDeps): Promise<MailAnswer<ApplicationRef>> {
  const { apps } = scanApplications(rootDir);
  const q = readState(rootDir).questions.find((x) => x.id === id);
  const ref = q && apps.find((a) => a.app.sessionIds.includes(q.application));
  let linked: LinkedLetter[] = [];
  const before = snapshot(ref ? [ref] : []);
  if (q && yes) {
    if (!ref) throw new Error(tr('Папка этой вакансии не найдена.', 'The folder of this vacancy was not found.'));
    // About the vacancy: now certain, and what a letter means is weighed (or asked about) as for any certain one.
    // About a letter's kind: that kind, as the user confirmed it.
    linked = q.linked ? saveLetters(ref, q.letters, q.letters.length, true) : settle(rootDir, q.id, q.letters.length, { ref, certain: true, letters: q.letters }, true);
  }
  changeState(rootDir, (s) => {
    // Only the one answered: a thread's first letter has its id, and a yes about the thread may have just asked about that letter.
    s.questions = s.questions.filter((x) => !(x.id === id && x.linked === q?.linked));
    if (q && !yes && !q.linked) s.refused = [...new Set([...(s.refused ?? []), pair(q.id, q.application)])];
  });
  // A recruiter's message said no to: kept, to be linked by hand to another of the chat's vacancies.
  if (q && !yes && !q.linked && q.id.startsWith(TELEGRAM_CHAT)) keepUnlinked(rootDir, q.letters);
  const trashed: Trashed | null = linked.length ? await trashReceipts(rootDir, d) : null;
  if (ref && linked.length) {
    ref.app = readApplication(ref.folder) ?? ref.app;
    linked = refreshed(linked, [ref]);
  }
  const since = changesSince(before, ref && yes ? [{ ...ref, app: readApplication(ref.folder) ?? ref.app }] : []);
  const { questions } = changeState(rootDir, (s) => {
    if (s.report) s.report = { ...s.report, ...addReported(s.report, since), linked: addLinked(s.report.linked, linked), trashed: s.report.trashed + (trashed?.moved ?? 0), trashedLetters: [...(s.report.trashedLetters ?? []), ...(trashed?.letters ?? [])] };
  });
  return { questions: shown(questions, apps), linked, trashed: trashed?.moved ?? 0, trashedLetters: trashed?.letters ?? [], ...since, problems: trashed?.problems ?? [], applications: ref && yes ? [ref] : [] };
}
