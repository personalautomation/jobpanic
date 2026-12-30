# Letters in Gmail (the ✉ button, left of ↻)
Only on a click (the user's decision; the one search made by itself, of the letters with the address an application may go to, is not a check and changes nothing: docs/telegram.md): on ✉, or on the icon over mail.google.com (`open` in App.tsx), or on ↻ there. Gmail is never analysed in the panel, not even a selected text (the user's decision; a letter offering a job is analysed in the Hirify window's queue, see docs/hirify.md): `run` also looks at the address of the
page it has read, before anything is sent (a tab still loading has its old address). Only with the companion. `companion/src/mail.ts` (the check's flow, `checkMail`, `answerMail`; its parts: `mail-state.ts` types, the mail state in the database and offers, `mail-read.ts` day searches, threads and Telegram letters, `mail-judge.ts` the model and matching (`hirifyOf`, `weigh`, `choose`, `decide`, `readOldFacts`), `mail-save.ts` saving letters, marks and questions (`settle`), `mail-trash.ts` the trash and the label (`trashReceipts`, `labelWork`, `trashLoose`)), types in `shared/mail.ts`. A check:
1. Lists every new letter of every folder but the trash and spam (the Gmail connector in Claude shows neither them nor their letters; spam is not read through the API either: the user's decision, 2026-12-30), day by day:
   the search gives at most 50 threads, has no next page and no hours. Never search by words or senders. The first check starts a day
   before the oldest application; the mail state (the companion's database, docs/storage.md: the letters seen a row each, the rest one document) has the date of the last full check (the next one starts a day before
   it), the letters dealt with (nothing is paid for twice) and the questions with their letters. What failed is tried by the next check.
2. Letters of `DIGESTS` (lists of new jobs) are dropped by code; of the others Haiku sees only the sender and the subject and leaves out what is
   certainly not about work. Only the rest (and every linked thread) is read. A thread with a letter to the configuration's `workAddress`
   (the address for applications, the user's decision 2026-12-15), not a list of new jobs, skips that: it is read, and labelled as about work even when it is linked to
   nothing; it decides no vacancy by itself (it is the user's own address, `ownOf`). jobs-noreply@linkedin.com is not a digest: it also answers applications.
3. Haiku (the provider of the settings, no tools, letters as data) names the application and each letter's kind: received, rejected,
   interview, other. Its choice is weighed by code (`weigh`, all the user's decisions). The company must be named: its whole name (or another one the user gave it, `companies`, docs/dashboard.md), or its first word when
   no vacancy of another company has that word (`ownWords`: "cambium", but not "global" or "siemens"; no list of words to keep), in the letters or
   their addresses; then the model's "sure" or the time is enough (the position instead is not: a short, common one, "Project Manager", is named by other openings of the company and recruiters' offers too; the user's decision 2026-12-08). Time (`isNear`): the thread began from 5 minutes before to 10 minutes after "sent" was clicked
   (5 of the first 7 letters came up to a minute before the click). 56 of 72 applications were sent within 10 minutes of another one, so
   time alone is only asked about. Of each new letter the model also says whether it waits for the user's step (`asks`; never what is voluntary, as an account on the candidate portal to follow the status or a diversity survey: the user's decision, 2026-12-24; `step`: which one, in a few words, shown beside "👉 Ждём меня", the user's request, 2026-12-24; letters without it are read once more at the next check, `readOldFacts`) and the
   time of an interview it names (`meeting`: its time, or with `by` the last day of a recorded one; `held` when one took place),
   kept in `MailRef` (`cancelled`: a cancellation, of its time or of the one named last before it, only of the candidate's own interview, not a recruiter's meeting with the company; `unsure`: not clear, the model's
   word or a held one with a later time, flagged ⚠ in the report, the vacancy's page and its row, cleared by ✎, ✕ or "✓ проверено":
   no more rules for the shapes of letters, the user's decision 2026-12-07); the vacancy's page puts these
   interviews into the timeline at their time, also ahead (`lib/meetings.ts`). A calendar invitation attached to a letter not saved yet (`.ics`: Teams, Zoom, Google Calendar often name the time only there) is downloaded (`download_gmail_attachment`, one run for a part's letters) and its start added to the letter's text as one line (`addInvites`, `inviteLine` in mail-read.ts; its time zone as written, the model gives the offset), so the model reads it and the saved letter keeps it (the user's decision, 2026-12-09); the file claude -p saves is read only among its own tool results and deleted (`readSaved` in gmail.ts; that run keeps its session, since claude -p without one deletes the files at its exit, and the companion deletes the session after reading). Letters saved before these were asked are read once more
   by the next checks from their saved texts, never Gmail (`readOldFacts`, 30 applications a check). Without the company: a sure model, the position and the time together. The position alone is nothing,
   not even a question. Several applications to the company: the position tells them apart, else the time. Open questions are weighed again by
   each check. A kind counts only when its quote is in the letter. A thread once linked stays linked.
   Every e-mail address of a vacancy is saved as `emails` in its application (the user's decision; `mail-contacts.ts`): those in its text (the vacancy's
   and those of its analyses, in the database, `source: 'vacancy'`) by each check, those of its letters (from, to, copies, texts; `'letter'`) when they
   are saved; never one the user unlinked (`emailsRemoved`); such an address does not decide alone for any vacancy (the user is asked),
   unless the user linked it to that vacancy by hand. A letter from one, or the user's to one, is about that vacancy, and such a thread is read whatever its subject. (`choose`:)
   - one in the text decides without the model. Not when several vacancies have it (then it only counts as the company's name), nor when the
     letters name the position of another application to the company and not this one;
   - one only in letters is the company's or a recruiter's: also not when there are several applications to the company (then the position or
     the time), nor when the letters name another application's company; when the model chose another application, that one is weighed or the user asked.
   Not saved: no-reply and the like (`NOBODY`), and services that write for many companies (ATS, schedulers, job sites: `SERVICES`, `isAtsHost`): the
   address of BambooHR would link the letters of all its companies to one; but on myworkday.com the part before the @ is the company. Never the user's own address (from `authuser` in Gmail's links: of every one known, letters, vacancies' addresses, offers, kept as
   `mailbox` in the mail state, `knownMailbox`, `ownOf`; and those in the master resumes, where letters come too, kept as `addresses` by each check, `resumeAddresses`, the user's decision 2026-12-09;
   one saved before is taken out of the vacancies by the next check; one glued to the words around it in a letter, `addressme@gmail.comphone` (letters after the domain), is the user's too; also for the recipients of an application by e-mail, the user's decision 2026-12-07; until it is known the addresses in
   the list are not used) or a no-reply one. Every address is kept and compared in lower case (the user's decision, 2026-12-02; `addressKey`), and compared without the dots before the @: Gmail's list leaves them out. A no of the user is
   stronger. Pending questions are answered by it first. A thread left out before is read once more when an address fits (`revisited`), if it is in the
   days listed; after a new rule (raise `RULES`) all days are listed again.
4. Certain: the whole thread is saved (its texts in the database, `letter_text`: docs/storage.md) and listed in `mail` of the application (`MailRef`: thread, Gmail
   link, date, kind). Not certain: a question (yes / no) in the ✉ view, kept until it is answered or the rules decide it; nothing is written before the answer.
   An uncertain kind of a linked letter is `other` until then. A letter never makes a folder; "sent" it sets only as docs/dashboard.md says.
   The vacancies' chats in Telegram (`companion/src/mail-telegram.ts`, the user's decision 2026-12-16: a recruiter wrote there that the
   vacancy was closed) are read by each check too, when Telegram is set up and signed in (`readVacancyChats` in telegram.ts, reading only, no
   "read" marks): every chat linked to an open vacancy (no refusal or outcome in effect: a later interview, or a sending after an outcome without applying, takes it back, `takenBack` in shared/marks.ts, as on the dashboard; its folder made in the last 90 days: the user's decision,
   2026-12-16, fewer lookups in Telegram; whose a chat is still counts every vacancy) (the contacts the resume went to, `telegram.sent`; those linked by hand or by themselves,
   `autoTelegram`; the chats linked by hand), its latest 40 messages, only the other side's, since the folder of its first vacancy was
   made. Each message is a letter (`tg-c<chat id>-<message id>`, its link the chat). A chat of one vacancy is its thread (`tg-c<chat id>`):
   its letters are that vacancy's without a question, the model gives their kind. A chat of several vacancies, one the user took away from
   its vacancy, or one linked to another vacancy than its only one is never linked by itself (the user's decision): each message is its
   own thread, and the model's choice among them is a question, never weighed again by a check (only the answer decides). A message about
   work the model chose no vacancy for (listed as unlinked), one the user said no to, or one whose vacancy was deleted before the answer is kept in `unlinked` of the mail state (`keepUnlinked`), to be found and linked by
   hand on a vacancy's page. Never trashed or labelled: Gmail does not have them.
5. Marks: `rejected` (`rejectedAt`, `rejectedChangedAt`) and `interview`, by the letter's date, so the user's later click wins; a yes always
   applies; the first date stays, but the last letter decides between a refusal and an interview (invited, refused, invited again: the user's decision, 2026-12-28): read from the letters each time (`outcomeNow` in shared/marks.ts, the dashboard's too). History shows the letters and takes a mark back ("✓ Отказ" only then).
6. Only an automatic "received" letter that asks for nothing and is its whole thread (one that asks for a step, a link to click or a questionnaire, has `asks`: it stays, waits for the user, "👉 Ждём меня", a red ❗ wherever letters are listed (the ✉ report, History) and a toggle on the vacancy's page as other letters; the user's decision, 2026-12-08), and a refusal (that letter only; 2026-12-02, also
   those saved before; and Hirify's refusals of applications that are no vacancy here, see docs/hirify.md), go to the trash in Gmail, once the text is in the folder (the user's decisions; `toTrash`). Never a letter of the user;
   no other letter is ever moved. `trash: 'wanted'` is tried again by each check.
   Every letter about work gets the user's label, `gmailLabel` of the configuration («B Work», docs/config.md) (`labelWork`, before the trash; letter by letter: Gmail refuses `label_thread` for many
   threads, "The caller does not have permission", never `label_message`; made when missing, its id in `workLabel` of the mail state;
   its sub-labels are the user's, of former employers): each linked or asked about (`settle`), and one the model calls `work` without an application
   (a recruiter's offer). `toLabel` in the mail state is tried again by each check; the letters linked before got it once (`labeledOld`).
   The report lists the letters moved to the trash and those labelled (`trashedLetters`, `labeledLetters`), the vacancies marked "sent" by the
   letters (`sentMarked`) and the addresses newly saved to them (`newEmails`): both are set in every write, so they are found by comparing the
   applications before and after the check (`changesSince`; an answer to a question adds its own, `addReported`).
   The day searches have no `in:`, so they already list archived letters under any label.
   Vacancies in the ✉ view open their page in a window of its own (`ApplicationLink`; `application` = `shownSession`).
   While a check goes on the panel asks `/mail/progress` every second (in the companion's memory; `share` is a guess). Analyses show their
   step and the time (`LoadingStep`), no share: how long Claude takes is not known. Both use `Progress.tsx`.
7. Audit (the dashboard's «🔍 Аудит», `#audit`, `entrypoints/dashboard/Audit.tsx`, `/audit`, `companion/src/mail-audit.ts`): every
   call that changes Gmail (`trash_message`, `label_message`, `create_label`, `create_draft`, `send_message`), done or failed, and one the model made with
   an input nobody asked for, or a second time for a letter or a draft (`unasked`: it may have changed Gmail all the same; the user's decision, 2026-12-02), is a row of the shared journal, the `audit` table of the companion's database
   (`companion/src/audit.ts`: `audit(channel, …)`; the database refuses to change or delete a row, docs/storage.md; `channel` gmail, telegram (docs/telegram.md)
   or hirify); what was done before it is restored from the trash times in the application and the last report's labels (↺).
   Tabs: the changes in Gmail and the sendings in Telegram (with what waits for the next check), the linked letters, the vacancies' addresses, the unlinked letters and the no's.
8. The report of a check (`MailReport`) says what was done. The last one that did something is kept in the mail state with the answers given
   since, and shown as `previous` when there was nothing to do (or the panel was closed during that check).
Hirify's bot in Telegram (the user's decision, 2026-12-05): each check also reads its messages that name no vacancy (`hirifyNotices`,
read or not; the first time since the first application, then from a day before its own last full reading, `telegramUntil`; reading only) as letters of their own threads (`telegramLetter`, ids `tg-<message>`, url
t.me/hirifyme_bot, links in the text): judged, linked (a refusal's button names hirify.me/applications/<id>: `hirifyOf`), asked about and
marked as any letter, saved to the folder, but never trashed or labelled in Gmail (`inTelegram`); one linked to nothing is not linked by hand. A message that links to hirify.me/applications/ is such news, never a vacancy of the queue.
No letter is dealt with twice: `seen`; a check on its way is joined (`once`); a letter in the application is never saved or marked
again, even when the mail state is lost (its text, entry and mark are one write, after its question is saved); the applications are
read again right before they are changed (a question can be answered during a check); a thread is linked to one vacancy; a no holds for
that thread and vacancy (`refused`); only `trash: 'wanted'` is moved, so one taken back from the trash stays. A linked or asked-about thread is
read whole again when it gets a new letter, as context. What failed before it was saved is read (and paid for) again.
A letter left out or linked to nothing is not looked at again when its vacancy's folder is made later, until its thread gets a new one or an address fits.
By hand (the vacancy's page, `companion/src/mail-link.ts`; the user's choice is certain, also after a no): `/mail/search` = one Gmail search (its language; 25
threads, about 7 s, $0.001; the list has no dates: they come from the thread's id, undocumented, only shown) and the saved letters with all the words (they may be
in the trash). `/mail/link` reads the thread and judges only the kinds, then goes on as a check (`settle`: questions, marks, receipts to the trash); when it cannot be
read or judged, nothing is saved. A thread of another vacancy is moved without Gmail. `/mail/unlink` takes the whole thread away and is a no for that
vacancy: with the mark it set (not one clicked since; another letter that says the same sets it again) and the addresses only it had, or they would link
more letters there. Nothing is deleted: its entries go to `unlinked` in the mail state (the texts stay where they are kept, by the letters' ids), and linking it again brings them back, also without Gmail. A vacancy only analysed can be linked to as well (the user's decision, 2026-12-24): it gets its row in the database without a folder on the disk (`pageVacancy`, `noFolder`: docs/vacancies.md; the row stays when the letter could not be read then), and the next checks match letters to it as to any other. Linking to a vacancy whose folder was renamed or deleted by hand is refused (unlinking from it is not). The addresses taken away are those the taken letters have (their sender and their saved text, recipients included: `letter_text`, `keepEmails`) that no other letter of the vacancy has.
`companion/src/gmail.ts`: `claude -p` makes exactly the calls it is given. Data come only from the tool results in its output, never from
its words (without the tool it makes up calls and results); a long result is whole only in `tool_use_result`. One tool per run through
an agent's `tools`: `--tools` does not limit connectors, and their hundreds of tools also cost $0.4 a call. Reading and the trash are
never in one run. `--setting-sources user` is needed (without it, or with `--strict-mcp-config`, there are no connectors), with the user's hooks off. The first turn waits for the
connectors up to 30 s (`MCP_CONNECTION_NONBLOCKING=0`, `MCP_CONNECT_TIMEOUT_MS`; measured 2026-12-22: without it 2 runs of 14 began with Gmail still connecting, with it none of 15). On a computer without IPv6 of its own (WSL) claude looks up only IPv4 addresses
(`RES_OPTIONS=no-aaaa`, `runClaude`): with both, a slow network left it no time to connect and it started without connectors (measured 2026-12-28). A run that starts
without the connector all the same is tried once more; a draft or a letter only when that run came to its end without a single call of the tool (`idle`), so there is never a second one. A call made without Gmail's answer (the run cut off, also by our 5 minutes) is journaled as that, to be checked in Gmail, never as not made.
With the provider `api` none of that: `gmailOf` (gmail.ts) gives `companion/src/gmail-api.ts`, Gmail's own API with the user's Google login
(the user's decision, 2026-12-30: with `api` nothing goes by the subscription, so an unconnected Gmail is an error, never a quiet fall back to it; wherever it shows, `MailError` of GmailHint.tsx puts the button «Подключить Gmail» beside it, known by `needsGmail`). Same calls, same answers, so
the check, the audit and mail-draft.ts are the same; the ids are the same too. No model makes the calls: nothing is `unasked`, nothing costs. Reads, labels and the trash are
tried again after a network error, a 5xx or Gmail's limit of a minute (6000 units, about 150 threads listed or 50 read whole: waited out, up to 2 minutes a request); a draft, a letter or a new label only when Gmail refused it (401, limit), and one without an answer is `lost`. It does itself what the connector did: up to 5 letters
a thread in a search, no trash, no spam, no drafts, the signature, the letter answered quoted. Login (`gmail-auth.ts`, `/gmail/*`, `GmailSettings.tsx`): a Google client of the
user's, type Desktop, PKCE, back to `http://localhost:7878/gmail/callback`; kept in `~/.config/jobpanic/gmail.json`. An app left in "Testing" lets in only its test users and loses the access every 7 days. Another account than the mail state's `mailbox` is refused: the label's id, the letters seen and the last check are that mailbox's; until a check has named it (from the Gmail links known before that check), any account is taken and a login starts the check from the beginning.
Checked 2026-12-01 on a week of the real mailbox: 123 letters, 130 s, $0.05; again: 31 s, $0.01. To try changes, run `checkMail` with a copy of
the database (`JOBPANIC_DB`, docs/storage.md) and a `gmail` that refuses `trash_message`. /mail/* errors are not in the journal in words (they can quote letters).
