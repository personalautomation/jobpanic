# Dashboard, notes, applications added by hand (the user's decisions)
A click on the icon over an empty tab (`lib/empty-tab.ts`; by `pendingUrl` first: a tab may be on its way to a page) turns that tab
into `entrypoints/dashboard`, without the panel; over the dashboard it updates it. Everything is made in the browser (`lib/dashboard.ts`, a pure
function, over the engine's `dashboard`: the copies of the applications with the waiting marks, and every analysis), so it works without the companion. With it: `sync` at
the start and when the user comes back, and `/mail/questions` (no check, nothing paid).
- Every vacancy is one row of a table, two lines at most (the user's decision: neither tall rows nor one column per fact, and never a horizontal
  scroll: the least important columns are hidden on narrower screens, under 720px the rows are blocks), which opens its page. A click on the company
  lists all its vacancies (`shareCompany`), "+N откликов" = the other ones sent to it. Columns include its cost (`costOf`: every analysis its application lists, else its own analyses, by `costs` in the browser's
  copy of `/history`, which has all of them, not only History's newest 50; `?` when any is unknown) and its actions, icons in one column (the three marks, 📂 the folder, 📄 the resume for one
  without an application, or with only its row, not sent (`noFolder`: docs/vacancies.md); the last two need the companion). Under the list: what the rows shown cost together. The first 100 rows are drawn, the next ones as the end of them comes near
  (`ROWS` in Table.tsx: a thousand at once held the page for a second at each change); the search, the filters and the sums are over all. An analysis belongs to the application that lists it, else has its address; the
  rest are one vacancy only with the same address and company (an address can be of a list of jobs: none may be hidden), or when one is
  the original posting found from another (its `source.json`, `sourceUrl`).
  The site under the position is the main link's (`links`, the main first; the search looks in them too, and in e-mail addresses (`foundBy`: the vacancy's, those in its analyses' texts, those that wrote its letters; also in «Дубликат»)); the "Site" share keeps where it was found (`site`).
- "Дубль" (the user's decision, 2026-12-02: it fits, but an application was sent before, so nothing to do): set in the Hirify window or
  on the vacancy's page (a toggle until it is sent), an outcome kept as the others are (below: the folder, else the browser by the vacancy's canonical addresses and analysis ids; a repeat found by its text has another address); the row is grey with
  the outcome `duplicate`, no todo and no buttons to apply in its row, unless the vacancy was sent after it (the vacancy's page keeps them: below). Of a repeat of a vacancy sent already it is no outcome: only the page's address is linked (docs/vacancies.md).
- The vacancy's page (its layout, the user's decision, 2026-12-17): a header with the title and, to its right, the state; under it the
  main link, the folder's path and the addresses; one row of actions in three groups — the next step (📄 Резюме filled, ↗ Откликнуться,
  📨 Откликнулся, the two switches below), what opens elsewhere as quiet links (📂 Папка, Hirify ↗, Продолжить в Claude, 💬 Чат), and
  "Итог:" to the right (❌ Отказ, the outcomes, «🔗 Та же, что…»). A mark, an outcome or a switch already set is filled, with ✓ in place
  of its icon (a mark in the lists pale green; the table's, an icon alone, has ✓ before it); a green or pulsing orange outline = suggested (the user, 2026-12-26).
  An outcome no longer in effect (a later sending, interview or refusal) is not shown as set, nor is ❌ Отказ after a later invitation (`refusedNow`; a click then records a new refusal). 📨 Откликнулся is there while the application's status is not
  sent; once the user set or took back the mark (`appliedChangedAt`) that status alone decides, not the dashboard's row (which may lag).
  Below, two columns from 1100 px: the main analysis's answers as in the side panel (the user's request, 2026-12-17: the
  groups, a line each with its justification under it, disputable; `Answers` in sidepanel/Analysis.tsx; the companion and the browser's
  memory send its `result`, an older companion the report alone), "Что они ищут", and the vacancy's text on the left; on the right the
  score (its ring and its breakdown open, not a card that pops up: `ScoreSummary`), then "Ход дела" (sticky, scrolled by itself): the tools 📝 Заметка, ＋ Событие, ✉ Письмо,
  ✎ Данные (one open at a time; a note being typed is kept while another is, the others start anew; Данные without an application is off, its title says why; Письмо makes its row (docs/mail.md);
  ＋ Событие is there while there is one to add; without the companion ＋ Событие alone, with a line saying why), then the timeline, where the main analysis
  is one line ("показать отчёт"), and a letter names the files attached to it (📎, the user's request, 2027-01-01; `attachedFiles` in companion/src/mail-save.ts: no invitations, signatures or pictures, which are a signature's logos; only their names are kept, a click opens the letter in Gmail); those the others sent are also in a line over the timeline, to find a job description sent as a file at once. On a narrower window one column, "Ход дела" first.
  Its buttons (the user's decisions, 2026-12-03, 2026-12-07): 📂, once sent "⏳ Ждём их" and "👉 Ждём меня", two switches
  (whose move by hand, `turn` in the application: both on = "⇄ Ждём друг друга", both off = "🗓 Ждём собеса"; until a letter (but an automatic one that asks for nothing) or a mark
  after it, "↺ по письмам" takes it back; with the folder and the companion) and the outcomes
  with "❌ Отказ" among them; until sent "📨 Откликнулся" (the sent mark now, the user's decision, 2026-12-17); otherwise the events are not buttons there but in the timeline: "＋ Событие" (sent at another time, or an
  interview at any time, ahead too: `meetings` in the application; it counts as an invitation from when it was added, for the
  sending, an answer and reopening an outcome set before it, `handInvitedAt`), ✎ the date (never ahead: a mark is what happened) and ✕ of the marks, the outcome and the interviews
  (of a letter: `/sessions/:id/letters` corrects its `meeting`, and its `asks` by a toggle under it); 📄 Резюме (no folder on the disk, not sent), Дубль, "Не моё"
  (kept like Дубль, the outcome `notMine`: no todo, unless sent after it; "Не моё" of the Hirify window sets it too) and, with a Hirify link,
  the yellow "Hirify ↗" (its page there); "↗ Откликнуться" (Open the original) with the analysis made from Hirify's page (each analysis
  carries its `url` and `sourceFound`), only while no other page of the vacancy is known (an analysed one or an address; LinkedIn's feed or another list of it, or a letter in Gmail, is none: `isNoPosting`) and no original was found; once the page to apply on is known (its first link not Hirify's nor such a one, the main one first), "↗ Откликнуться" opens it in a new tab with its panel, no reveal, and its form is read and filled in there (docs/forms.md; the user's decisions, 2026-12-18), until sent; both, 📄 Резюме and 📨 Откликнулся stay after an outcome without applying (Не моё, Дубль, Снята, Не работает): the user may apply at any stage (their decision, 2026-12-28).
- An outcome for every vacancy analysed (the user's decisions, 2026-12-04; `lib/decision.ts`, `lib/DecisionBar.tsx`): sent, "Не моё",
  "Дубль", "Снята" (the outcome `gone`; set after the sending it holds), "Не работает" (`broken`: the page's way to apply, its button or form, does not work; the user, 2026-12-18; as "Не моё", undone by a sending after it), "🔗 Дубликат: та же вакансия, что…"
  (`lib/JoinVacancy.tsx`, `/sessions/:id/join`, `companion/src/join.ts`: the one without a folder joins the other's folder, its
  analyses and addresses, the folder found as the dashboard groups (`listingFolder`); of two folders (the user's decision, 2026-12-16) this
  page's becomes a duplicate of the other's (but the other way round when only this page's is on the disk, `noFolder`: docs/vacancies.md; `duplicateOf`, `joinFolders`: in no list from then on): what is tracked goes to the other
  (analyses, addresses, letters, notes, Telegram, drafts, the company's names, a location and a main link by hand and a mark only it has, its manual id, and its resume with the cover letter, copied, when the other has none), its forms stay with it; the other's folder must be on the disk (renamed or deleted by hand: refused, as joining an analysis to it); two without a folder are not joined; 🗑 moves both folders to `deleted\` together, or neither when one is held open (one that cannot be moved back then stays there, said);
  it lets the tab go as "Позже" does), or "Позже" (only this time: the next analysis asks again).
  `isDecided` (dashboard.ts): sent, any outcome (resolution), the model's "not mine at all" (q1 no: needs no answer; another failed filter does, the user's report 2026-12-04); an analysis
  the browser has no row of yet, by the marks on its keys, and in the panel a sent application it shows. Until then
  the panel shows the outcomes above the analysis and holds its tab (`hold:<tabId>` in `storage.session`): the page's own "Leave site?"
  (`guardPage`, MAIN world; not within 5 s of a click or Enter on the page: a link or a form), and a tab closed all the same opens
  `vacancy.html?id=…&decide=1`, which asks the same and holds itself (the background, `tabs.onRemoved`). The Hirify window holds its
  vacancy while it has no decision there (a view is none). The vacancy's page always has all the outcomes but "Позже".
- A vacancy has a `Phase` (how far it got: fits/unfit, draft, sent, talk, interview with its `rounds`) and at most one `Resolution`
  (how it ended; none = in progress; the user's decision, 2026-12-05): rejected (the company: letter or mark), and the user's own,
  with their time, one per vacancy (a new one replaces the old): notMine, duplicate, gone, broken, offer, withdrawn (the last two once sent,
  on the vacancy's page); and `silent` («без ответа», 2026-12-27): only sent, nothing from the company for over `SILENT_DAYS` (30), worked out each time and never kept, so a letter, a mark or "Ждём их" by hand reopens it. Interview rounds are counted (the user, 2026-12-07): the interviews of its timeline that took place or are set for a time ahead; once it ended, only those before its end (the user's decision, 2027-01-01: an invitation to the next round means the one before is passed; `lib/meetings.ts`: a letter says so,
  or its time passed; a last day does not count; one added by hand is changed only by the user, never by a letter, and one of the same day as a letter's is not shown beside it: their decision, 2027-01-01), at least one with the mark, at least the `interviewRounds` set by hand before. Both are kept in the folder's
  application (`outcome`, `interviewRounds`; `/sessions/:id/outcome`) when there is a folder and the companion answers
  (`lib/outcome.ts`), else in the browser by the vacancy's keys (`outcomes`, `interviewRounds` in `storage.local`, `lib/duplicates.ts`),
  moved to the folder by the dashboard once there is one (`moveToFolders`); the newer of the two counts. What the browser keeps of
  no folder (those, and "Later" of the Hirify window, an attribute of the vacancy too) is a row a mark in the companion's database (`user_mark`, docs/storage.md): a change goes to the
  browser's copy and a queue (`lib/user-data.ts`), a sync sends the queue and takes the rows changed since the last one; of one mark the later change wins, one taken away is a change too. The newest wins against the
  refusal too; an interview after it reopens it (but an offer), and a sending after notMine/duplicate/gone/broken. The funnel (the user's requests, 2026-12-08
  and 2026-12-27) is drawn around a zero line, on the left what stopped at each step, by how (an offer is no stop: on the right, green), on the right what went
  on to the next step, those still at it lighter; in two parts with scales of their own: the user's choice (every vacancy on the dashboard: on the left those decided without applying
  (`isDecided`), on the right the applications and, lighter, those going on unsent (a draft, a letter, an interview: a `turn`); those not decided yet are not drawn there),
  and what the companies did: sent → a live contact (`inContact`: a person wrote, not to refuse, or invited) → interview, counted once invited, then a step for each round, held or set for a time.
  A refusal is no step but an end, at the step it came at (before 2026-12-27 it was "answered", 44 of 62), and one a person signed is no conversation (the phase `talk`), unless the user took its mark back. Under it the shares of those
  sent 14 days ago or more (`SETTLED_DAYS`: nearly every answer comes within them), as the fresh ones lower the others. In the applications' row (the user's decisions, 2026-12-08) those ended by silence (`silent`) are on the left, red, hatched, and of those still waiting the ones with a "received" are amber;
  the lighter part says per row what it waits for (an answer, "in touch", this round or the next; of the last round "in process"). The applications' share is of the vacancies looked at, the other steps' of the applications. The table's
  filter "Не решено" (`undecided`, `isUndecided`: not `isDecided` and no `turn`, the user's decisions, 2026-12-08: what goes on always has whose move it is,
  a draft "me"; a vacancy not known as sent with a person's letter or an interview waits for them as a sent one; another letter is on a draft: "me") is a chip over the table. "Applications by day" (`workByDay`, the user's decisions, 2026-12-08): per day an outline of the vacancies
  the Hirify bot brought (`/hirify/arrivals`: only their times, read or not; none without Telegram) and, filled, the user's work, which may be less or
  more than that: the applications sent (by `appliedAt`) and every decision not to apply, on its day (the user's outcome but an offer, or q1 "no" on the
  day of the first analysis, the earliest; an outcome of a page never analysed once per click); the chips count the open ones by
  whose move it is (`turn`; the phase only of those only analysed), the others by resolution. The table has one column for it (its outcome, else whose move it is (`turn`: "Ждём меня" with a todo of the user's (what a letter asks is not settled by an automatic letter after it that asks for nothing, a receipt or a voluntary survey (not a recruiter's in Telegram, nor one about an interview, as its cancellation), however late, nor does one undo "Ждём их" set by hand: the user clears it, by the letter's toggle, "Ждём их" or a note; their decision, 2026-12-24), "Ждём их" once sent, or once a person wrote or an interview came), else its phase; under it what to do and the last
  event, only its date when it is what the first line says), and so have the top of the vacancy's page (its timeline has the steps
  and the outcome by date), the side panel's History and its earlier applications to the company (`lib/stage.ts`, `lib/vacancy-state.tsx`).
- The charts are filters of the table (the user's request, 2027-01-01; `ChartFilter` in common.ts, `Pick` in Charts.tsx): a click on a step, its "−N" or a part of a bar,
  on a day or a part of it, on a row or a number of "Where the answers come from" shows those vacancies, named over the table; the same again, ✕ or another filter takes it off
  (one filter at a time, the search narrows it). A part is counted by the same test the click filters by. Not filters: the bot's arrivals (only times) and the legends; decisions on pages never
  analysed are in no table, so the day's filter says how many there were (`loose`).
- `Todo` = what to do (only while unresolved): meeting (an interview the letters name is ahead: `nextMeeting`), reply (the last letter, but an automatic one that asks for nothing,
  waits for the user's step, the model's `asks`; of letters judged before 2026-12-07 a person's, not a no-reply address; a later letter of the
  user or a later note ends it), draft, quiet (`QUIET_DAYS`, and there is somebody to remind: a person wrote, or the application has an e-mail address or a Telegram contact, linked or named in the analysis; one only Hirify gave is not known here; 2026-12-27), fits. Otherwise a sent one, or one a person wrote about or with an interview, waits for the company (`waitingDays`):
  an interview ahead at a time puts the ball in the middle ("🗓 Собес <time>", `turn: 'meeting'`), and right after it, with nothing new
  since, the move is the company's (the user, 2026-12-07); `stepDetail` in `lib/stage.ts` says what the move is about, under the state on the vacancy's page and in the dashboard's row (the user's model,
  2026-12-07: events — sent, interview; outcomes; states — the user's move, waiting, only analysed). Numbers are filters too. Never "mark it as sent" (the user's decision, 2026-12-02):
  what proves it was sent marks it, below.
- An application counts as sent also when a refusal, an interview (a letter or a click on the mark), a receipt or the user's own letter says so: it is then
  marked as sent too (the user's decisions, 2026-12-02; `sentByProof` in `shared/marks.ts`, in every `updateApplication`, for the old ones at the
  start of each mail check, and in the browser's copy with waiting marks): with the earliest one's date and `appliedBy: 'letter'` or `'mark'`, until the user clicks the mark either way; taken away
  with its conversation or mark; nothing closed in Explorer or Word; never used as the time of sending (`isNear`). "Answered" never counts an automatic receipt alone (an interview counts, whoever wrote it).
- Notes (`shared/notes.ts`, `/sessions/:id/notes`, on the page of every vacancy): `notes` in the application. A note makes no folder: without
  one it is in `<root>\notes.json` under the analysis's id, and stays there (`notesOf` reads both; a change is made where the note is). A note's
  id is made in the page, so it is saved once. `/history` gives notes.json to the browser's copy. They are part of what to learn from.
  Addresses in a note are links (`lib/text-links.ts`; the user's request, 2026-12-30), to the extension's own pages too, also on the phone.
- "Добавить отклик вручную" (`companion/src/manual.ts`, `/manual`): a vacancy folder as any other, without a resume. `manual` = its id
  (`manual-...`, made in the form, so it is added once). Without an analysis this id is in `sessionIds` and stands for one
  everywhere (page, marks, letters, notes), but is never a session: not priced, not in ☰. An analysed vacancy without
  a folder gets its usual one; a later analysis joins by the address or the text. When there is such an application (address, text, or the same
  company and title) the user is asked: it is this one (then marked as sent, a time the user marked before stays; over a "sent" only the letters set, the form's date counts) or another one.
- Adding notes, letters and manual applications needs the companion. The page of a vacancy has "❌ Отказ" on top and the other marks in its timeline ("＋ Событие" over it, ✎, ✕), and «📨 Откликнулся» on top until sent.
- 🗑 in a row (the user's decision, 2026-12-02; `companion/src/remove.ts`, `/vacancy/delete`): the vacancy's folder and every analysis of it
  (the application's `sessionIds` and the row's `ids`) leave the lists, moved, never erased, to `<root>\deleted\<date time> <name>\` (the
  folder first, with its duplicates: when Word holds one, nothing moves (one that cannot be moved back stays in `deleted\`, said)); nothing
  is written into `deleted\`: the vacancy's row and its duplicates' stay in the database marked removed (`removed_at`, out of every list, with
  their text, letters and forms; their analyses and letters free for another vacancy; there is no undo: the user's decision, 2026-12-16);
  the browser forgets them by the next sync. Gmail and Telegram are not touched.
  ✎ next to the position (rows with an application, `noFolder` too): the application's `title` by hand (`/sessions/:id/title`); the folder's name stays.
- The vacancy's page edits it by hand (the user's decision, 2026-12-02; `companion/src/edit.ts`, `/sessions/:id/edit`, `EditVacancy.tsx`), only
  with an application (`noFolder` too): company, its other names (`companies`: the employer behind a platform or an agency, a name or a site, kept as typed, a page's address refused; "alteos.com" is the company "alteos" too, but in a letter only the site itself counts (its addresses' domain), never the word; the user's request, 2026-12-30; `companiesOf` and `shareCompany` in shared/company.ts:
  used by the letters, the earlier applications, "Same as…", the search and the company's filter; new letters only: those passed over are linked by hand; a vacancy joined brings its own and its company), title, position, location (over the analysis's), `urls` (the main link is made again; one of them the user picked, `pickedUrl`, is shown instead of it) and the description of the vacancy's text (`vacancy_text`,
  the head kept; the page shows the text under «Вакансия» and this one form edits it: there is no file to open); and what it is linked to, each list whole: `emails` (`source: 'user'`, as certain as one in the text, offered for
  the draft; no-reply and service addresses refused; any can be unlinked, and is then kept in `emailsRemoved`, never added again from
  the text or letters until linked by hand: the user's decision), `telegram.contacts` (offered for the application in Telegram), `telegram.chats` (picked from the newest 100, `/telegram/chats`,
  reading only). The folder's name and the resume stay.
  When chats or contacts are linked, their latest 40 messages each go into the timeline by date, marked ✈ Telegram and the chat, as letters are ✉ Gmail (`lib/TelegramThreads.tsx`, `/sessions/:id/telegram/messages`,
  `telegramThreads`: getChatHistory, never a "read" mark; a contact's private chat by searchPublicChat), read on opening; one the mail check saved as a letter (docs/mail.md) is shown only as that letter.
- A Hirify vacancy analysed ahead in the background and not shown in the Hirify window yet, or one of LinkedIn's job search not shown in the panel yet (docs/linkedin-list.md), is not on the dashboard: its row says it was made ahead (`ahead`) and not shown (`shownAt`; `readDashboard` in engine.ts, docs/hirify.md).
- "💬 Разобрать фидбек (N)" right of "✉ Проверить почту" (the user's decisions, 2026-12-10), while disagreements with the model wait: in
  the panel or on the vacancy's page (the score's card, a question's justification, the q1 banner, "What they look for"; CLAUDE.md, "Rules for the report") the user
  selects text and right-clicks it (in the score's card on the job page too: the form then opens in the panel, `onScoreDisputed` in lib/score-on-page.ts); a form under it offers the part's three ready answers and a comment. Saved (`shared/feedback.ts`:
  the analysis's id, title, the part and its name, the score of the score's, the text selected, the answer, the comment) it is kept in
  `storage.local` (`lib/feedback.ts`, no companion needed). The button sends them all to `/feedback/review` (`companion/src/feedback.ts`):
  they go into `<sessions>\..\feedback\<date_time>\` (`feedback.md`, `feedback.json` with each analysis's session folder) with a
  `CLAUDE.md` saying how to correct the rules, and Claude opens there as "Продолжить в Claude" does (`continueTarget`; with an API key the terminal); the ones the
  companion got are then forgotten in the browser.
  The user's own score (the user's request, 2026-12-27; `lib/MyScore.tsx`): a rim around the model's ring as a clock's face
  (`ScoreDial`), ten parts, a click on one gives 10–100, shown under the model's number («я 70»); a click on the centre opens the card as before, with
  0–100 in steps of 10 and an optional reason on top (always there on the vacancy's page). Saved at the click; the same number again takes it back. It is a `Feedback` with
  `mine` beside the model's `value`, one per analysis (`setMyScore`), reviewed with the rest; after the review the card no longer shows it (it stays
  in that review's `feedback.json`). Not on the phone, whose feedback does not reach the dashboard's button.
- The pages open keep in step (the user's request, 2026-12-26; `lib/changes.ts`): every write that changes the vacancies in the browser's memory
  gives it a new `revision` (`touch` in lib/store.ts, the same transaction) and tells the pages through `storage.local` (`dataChanged`); they, as with the user's marks, read the browser's
  copy again at once (a hidden page when it is seen again), without the companion: the dashboard, the Hirify window, the panel, the vacancy's page (which asks the companion only when
  its own application changed). A page says which revision it has (`have`), and the background sends only the parts that changed (the analyses,
  the big part, have their own); a sync that brought the same history changes nothing. `vacanciesOf` keeps the list worked out from the same data. A new write to a
  store that `readDashboard` reads must call `touch`, or the pages go on showing the old.
  Of each analysis the pages get only the vacancy and the yes or no of its answers (`verdictsOf` in shared/analysis.ts: a tenth of all of it), with the e-mail addresses of its text and the Telegram names to apply to.
  By the same revision the background keeps the analyses and the history in its memory (`kept` in lib/store.ts), read from
  IndexedDB again only once it changed: what they return is one object for all who read it, never to be changed (a list is copied before it is sorted).
