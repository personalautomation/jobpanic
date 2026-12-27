# Hirify
The user finds vacancies on hirify.me (its alerts come to Telegram). `hirifyKey` on the options page, checked there by `/me` (shows what is left).
`lib/hirify.ts` calls the official Agent API from the pages, never with the site's cookies (Hirify's terms). The key goes to the
companion only with the settings it keeps for the queue prepared ahead (`/settings`, below); every other request drops it. The log gets only fixed words and the status: answers
hold contacts. The contract (`api.hirify.me/api/agent/openapi.json`) leaves the answers open; the fields are those Hirify's CLI reads (npm `hirify-cli`).
- With a key, on `hirify.me/jobs/<slug>`: "↗ Открыть оригинал" (`lib/HirifyOriginal.tsx`) instead of the search for the original. One reveal,
  only on a click (100 a day, carried over up to 200; the same vacancy again is free). The API takes the slug of the address as the id.
- Hirify rewrites the texts, so the page is compared with the employer's text (`/original`, its field is not documented: the longest text).
  In the Hirify window (the user's decision, 2026-12-18: a tab that opened and closed took the focus) the window reveals first,
  with no tab (`revealAndSave` in `HirifyOriginal`): contacts and Hirify's own application stay in the window, and a tab opens only
  for a link, in the same click while Chrome still lets it open the panel (about 5 s after the click: tried, 3 s yes, 6 s no),
  else by one more click on «↗ Откликнуться»; a vacancy revealed before opens its link at once. Elsewhere (the panel, the vacancy's page)
  the click only opens a tab (`openOriginalTab`, on `waiting.html`: an icon click there opens the panel, not the dashboard) with its panel and
  its job in `storage.session`, under a key named in its address (the user's decisions, 2026-12-02/03: at once; and its panel does the work, since the panel clicked goes away
  with its tab in the back): that panel reveals, follows the first link and links it only when `confident` (the first link's text is read from that very tab once it loads, a page the user went on to from it meanwhile (its form to apply) included: that is still this vacancy's, linked only when its text matches (the user's decision, 2026-12-11); never from a second tab of the same page: the user's request, 2026-12-10; the other links, rare, each in a background tab), as any original (`runOriginalJob`,
  `lib/original-job.ts`); when no link is confident, the tab still knows the vacancy it was opened for, by the address it came to or its form to apply there (`…/apply`, `…/apply.aspx`: `postingKey`; the user goes on to it before the panel analyses, 2026-12-15), when the posting's address names one vacancy (`namesOneJob`; `byLink` in `openedFrom`: its analysis gets `sourceOf` and counts as the original, main link and company too, no source.json; the user's decisions, 2026-12-04), shows what Hirify gave (the block «Hirify»; when the panel's 📍 banner says the page counts as this vacancy by the link, the block leaves out its line on the text match, and is gone once its 8 s of cost news pass when it has no contact and no other link: the user's request, 2026-12-17), then analyses the page. In the Hirify window "↗ Откликнуться" (`inPlace`) is one click (the user's decision, 2026-12-08, instead of "Контакты" and then "Откликнуться"): the window reveals and the tab opens only for a link (above); the vacancy counts as revealed in the window once the reveal is saved (a failed first reveal decides nothing, its message stays unread), and on the click when it was revealed before (saving the same reveal again fires no `onChanged`); only contacts are shown in the window (Telegram, e-mail) to apply to there; with a link and contacts both, the tab opens and the window shows the contacts too. A tab so opened from the window (`backTab`; the window's tab and the vacancy's slug kept by tab as `hirifyBack:<tabId>` in `storage.session` once the job is done, `lib/hirify-back.ts`) goes back once the user marks its vacancy sent in its panel (the sent button or "📨 Отправлен" of the decision bar, not History's; the user's request, 2026-12-10): after the mark is written it brings the window's tab to the front, tells it (`hirifySentBack`) and closes itself; when the window was closed meanwhile, it stays. The window, if it still shows that vacancy and the browser's copy has it sent, decides it `elsewhere`, shows a green flash with a tick («Отклик отправлен») and goes on to the next vacancy not decided. When the copy does not have it sent but the page marked sent is the very link Hirify gave for it or that link's form (both by `postingKey`: `job-25557.aspx` and `job-25557/apply.aspx` too; the tab tells it with `hirifySentBack`), it is this vacancy: the same flash, counted read, no question and nothing linked (the user's decision, 2026-12-16: recruiters' pages differ from Hirify's text and their addresses often were not known to name one job). Otherwise (the employer's page was not confirmed as its and was analysed as a vacancy of its own, or the tab moved on to another job), the window asks «Отклик отправлен на эту вакансию?» (the user's decision, 2026-12-10: pessimistic, as letters): "✓ Да, к следующей" counts it read (`seen`) with the same flash, nothing is linked; "Нет" leaves it as it is; when the copy cannot be read, nothing happens (the error is logged). What a reveal gave is kept in `storage.local` (`hirifyRevealed:<slug>`, `savedReveal`; the window follows it, `onReveal`): the window shows a revealed vacancy with "↗ Откликнуться" (the link's tab, the reveal again is free) and the Telegram contacts to apply to here. Back in the window (focus, not only visibility: the tab may open in another window) it reads the browser's copy again: a vacancy sent or given an outcome in the tab counts as decided elsewhere, and the analysis shown gets its application as it is now (`sentOf`; so the resume made and its changes accepted go into the browser's copy at once, or that reading would undo them; marks and sendings are stored there by themselves). A LinkedIn short link Hirify gives is opened where it leads (`unshorten`: lnkd.in -> t.me is a contact, no page). Without a link (only contacts; opened from the side panel, not the Hirify window) the panel's tab stays on `waiting.html`, which shows what the reveal gave, and its panel shows the analysis of Hirify's page (a repeat: `analyzePage` with the job's page, kept with the outcome in `storage.session` for later runs, `doneOriginalJob`), for the resume and the message to the contact; "Open the original" is not offered there, the yellow "Hirify ↗" is. Chats and e-mails are shown; its Telegram
  contacts are also saved as the analysis's `hirify.json` (in the database, docs/storage.md) (`/sessions/:id/hirify`; skipped when the companion is off or lacks it) and linked by themselves (docs/telegram.md).
- A vacancy scoring above 50 is revealed by the background, for its form prepared ahead (docs/forms.md): a reveal of
  its own (`hirifyAutoRevealed:<slug>`, `autoRevealedKey`), which decides nothing in the queue (no `hirify.json`, no
  `onReveal`); `savedReveal` gives it when there is no reveal of the user's, so the window shows the contacts and
  "Apply" at once (the user's decision, 2026-12-15), and saves its contacts as the analysis's `hirify.json` then (with
  `auto`: not "revealed" for the queue, `readHirifyFile`; never over the user's, which replaces it), so that
  "✈ Send in Telegram" offers them; the click on "Apply" decides it as before (the reveal again is free), a sending or
  "read" as any.
- MCP is for Claude only (OAuth, no key): the options page just shows its address. A webhook needs a public address, which the companion does not have.
- The queue (the user's decisions, 2026-12-02): new vacancies are the messages of Hirify's bot (@hirifyme_bot, alerts of the saved
  searches) not read yet in Telegram, the oldest first (`hirifyQueue` in telegram.ts, `/hirify/queue`; never by Hirify's ids or the feed:
  their logic is not known; read back to the last one read, all of them: the "read" mark covers every older one; and the 20 messages read before them, `read`, shown first so that ← goes back: the window opens on the first one not decided; "read in Telegram" is not shown, and the choice made before is highlighted on its button (filled, with ✓: docs/dashboard.md), also by the outcome or the "Later" list). "Разобрать Hirify" in the dashboard's "What to do" (the number not decided) opens its window
  (`entrypoints/hirify`; on the phone tabs instead of the columns, «Отклик» among them, docs/mobile.md): on the left the vacancy to read, from the API (read by the companion, `companion/src/hirify-vacancy.ts`, one of 1000 reads a day; no
  tab): the employer's own text (`/original`, its own 1000 a day; the user's decision, 2026-12-03: Hirify's `description` is its AI's
  retelling, shown folded, and the text only when there is no original), shown and analysed, so the original posting found later is
  usually a repeat; above it Hirify's facts, skills and the salary against its market; on the right the side panel's `Analysis` (sidepanel/Analysis.tsx; a little wider; its score's card goes over the vacancy's top right corner, `scoreSlot`, the user's decision 2026-12-10), prepared by the companion ahead (below), with
  ← → through the queue. The user: the yellow "Hirify ↗" (`HirifySite`: its page on hirify.me, no reveal), "↗ Откликнуться" (= "Открыть оригинал", short to keep the row on one line) in the row of actions (`HirifyOriginal.tsx`; the reveal in the new tab, `original-job.ts`), "Дубль" (applied to already; also
  kept as a duplicate, below),
  "Не моё" or "Позже" ("Later": an attribute of the vacancy by its keys, as its outcome, `later` in lib/duplicates.ts and in the companion's database (`user-marks.ts`); the list «Отложенные» is made of them, each named by its analysis, without one by the title kept with the mark: the first line of the bot's message, a letter's subject). A vacancy the API does not know is read from its page by the companion (the bot's link, no cookies; `fromSite`): taken
  down only on Hirify's own word (410 "Job no longer available" for that id, or the page's banner «Подозрительная вакансия… сняли её с
  публикации»), the status `gone`, decided by itself and not shown (any other failure may be Hirify broken); a live page is analysed from its
  text and shown itself in a frame on the left. A page so read that says «Эта вакансия в архиве» (`ARCHIVED`, the user's decision 2026-12-08) is analysed and shown as well,
  with "🪦 Снята" in the row of actions once analysed (or its analysis failed, then without a pulse), pulsing in place of any other suggestion (the q8 resume link's too) unless the vacancy was sent (its process may go on) or nothing is to be done (`archived` in lib/likely.ts; a vacancy sent since the window first showed it, back from its original's page, pulses "Следующая" instead, also after a reload of the window or with a reveal decided: docs/vacancies.md): it sets the outcome `gone` (as the panel's "Снята") and goes on; a vacancy decided so is left out of the window later, as one taken down. In the API's text the analysis's quotes are marked (`lib/highlight.ts`): red what
  speaks against it (a failed filter, q9), green what speaks for it (a passed filter, a strength found, q10). ← → count as read (`seen`) for a vacancy whose analysis was shown. The window is a Chrome tab of its own; its address names the vacancy shown (`?job=<Hirify's slug>`), and opens on it. A decision is the vacancy's own attribute, read where it is kept (`decisionsOf` in shared/hirify.ts, the user's decision 2026-12-09: no list of the window's): its outcome ("Не моё", "Дубль", "Снята", any other = decided elsewhere), its "Later", its reveal (the companion keeps what the reveal gave as `hirify.json` of the analysis, links and contacts, the browser a copy `hirifyRevealed:<slug>`), taken down (the companion's `gone`), a vacancy decided outside the window by its folder; only "read" (`seen`), which is no attribute of the vacancy, waits in the companion's database (the window's decisions, docs/storage.md) as a list of items (`seen`, `/hirify/seen`; `/hirify/read` drops those of the messages it marked read). The companion reads the same to know what is decided (`decidedNow` in hirify-prepare.ts), a page of any folder counting as decided (pessimistic: no paid analysis for it); a message is marked read (`/hirify/read`, audited
  as `read`, channel telegram) once every one before it is decided too (`readUpTo`): Telegram keeps one "read up to" per chat.
  One message may name several vacancies (a list of a new company's): each is an item of its own (`vacanciesOf` in telegram.ts),
  decisions are kept by `itemKey` (message:slug), and the message is marked read once all of them are decided. A vacancy decided
  anywhere else (`isDecided`: sent, an outcome, q1 no; `decidedPages`; a vacancy sent says so in green at the top of the window, «📨 Отклик отправлен» with its date, in place of any decision's label («✓ решена вне окна»…) and the message's date: the user's request, 2026-12-17) is decided in the queue too (`elsewhere`, the user's decision
  2026-12-05), when the window opens, when it is shown again, and at once while it is in sight (then not the vacancy shown). The bot's unread messages without a vacancy are shown whole under
  the window (`skipped`), so that one the code missed is seen.
- Letters offering a job are vacancies of the same queue (the user's decision, 2026-12-07): the mail check's model says `offer` (a person
  offers one job they did not apply to) of a thread linked to no application; `offerOf` keeps its newest letter of a person (not the
  user's, not no-reply) in `offers` of the mail state (`MailOffer`: its text with From:/Subject: lines; once per thread), `/mail/offers`
  lists those not decided, `/mail/offers/decide` decides one (Gmail is not touched). The window (`QueueItem.mail`, `mailItem`, `pageOf`) shows
  the letter on the left and analyses its text with the address of its thread, `offerUrl` = `…#all/<thread id>`, whose key is
  `gmail:<thread>` (`canonicalUrl`, one vacancy); never part of Telegram's "read up to". Any decision, ← → too, takes it out of the list.
  The reply (`replyLetter` in mail-draft.ts, `rules/email-reply.json`): the usual "✉ Draft in Gmail" / "📨 Send" after "Принять все правки",
  of the analysis made from such a letter (`offerAt` its own address in its meta; another vacancy may list the thread after Дубль or a join),
  goes into that thread (`replyToMessageId`, "Re:" its subject): yes, interested in the position (linked to the vacancy when it has an address not in Gmail), the analysis's step D `reply` (short answers to the
  letter's questions, from the profile; empty when it asks none), the resume. The sender's address is `apply` (step C), so it is ticked;
  the user's own letters stay out of the offer's text, and their own address is never offered (`vacancyEmails`). No search for the original posting. A Gmail thread is never the vacancy's link in
  an application (`vacancyLink`): it names the user's mailbox.
- The queue prepared ahead (the user's decisions, 2026-12-09; `companion/src/hirify-prepare.ts`): the companion reads and
  analyses the vacancy the window shows and the next `AHEAD` (10) not decided (Hirify's and the letters), one at a time, so
  the window shows each one ready. In batches (the user's decision, 2026-12-24): the next ones are prepared only once `AHEAD_LOW` (5) or
  fewer are ready ahead (a failed one counts too: it is tried again only when shown), then up to 10 again; the one shown, ↻ and a changed prompt do not wait for a batch. Not the whole queue: the prompt may be tuned meanwhile. The window moves that part: each
  vacancy it shows is the `cursor` (`/hirify/prepare`), and going on prepares the next batch when it is due. Also a minute after the companion's
  start, every 15 minutes and when the settings come, with the cursor saved (without one, or one that left the queue: from
  the first vacancy open, never the messages read before), also with Chrome closed. It keeps the extension's
  settings for that (`~/.config/jobpanic/settings.json`, 600: the analysis's settings, the Claude and Hirify keys; sent by
  the extension on every sync and on saving the settings: `pushSettings`).
  Where things are kept (the master copy is the companion's, on the disk; the browser's storage is no place for one):
  what belongs to an analysis is in its session: `ahead` (made for the queue), `createdAt`, `prompt` (the fingerprint of the
  system prompt, rules, resumes and language, with the questions' schema: `promptPrint`, written for every analysis the
  companion makes) and `commit` in its meta (docs/storage.md), which never changes once saved; when it was shown to the user in `shown.json`
  (`/sessions/:id/shown`, the first time; the window writes it when the analysis is on its screen, one moved past while
  it was being prepared when the window comes back to it; the companion when a panel shows it, a repeat or a call joined:
  `shownNow`). The browser has the same as attributes of its rows of analyses (`ahead`,
  `shownAt`: `/memory` gives them, `putShown`), and the dashboard leaves out a row made ahead and not shown (`readDashboard`).
  What belongs to the queue's item before it has an analysis is a row of the companion's database (`hirify_item`, docs/storage.md; by `itemKey`, the bot's
  Telegram message id and the slug: what Hirify gave, the status, the analysis's session, the error); the window's "read"
  until its message is marked read, and the cursor, in a document of it (`hirify-decisions`); every other decision is the vacancy's attribute (above).
  Each item is done once: done, failed or taken down, it is not done again by itself; a failed one is tried again when the
  window shows it, and ↻ in the window (also beside an error) analyses it again (`force`, `requeue`). When the prompt of now is another one than an analysis made ahead was made with, every such vacancy not decided
  yet is analysed again, with `force`, wherever it is in the queue; a repeat of an analysis made elsewhere is kept as it is.
  The window never analyses: it asks the companion, shows the item's state (`/hirify/item`, every 1.5 s) and then the
  analysis; it waits while the companion is busy with another one, and says so when the companion has no settings or nothing is on its way (its work stopped); an extra paid analysis in such a moment is accepted (the user's decision, 2026-12-09: kept simple). The page of a vacancy only Hirify's site has is read by the companion without
  a DOM (`textOfPage`). Nothing is decided by it: the vacancy stays unread, and its q1 "no" decides nothing until the
  window has shown it; an analysis made ahead for this very page is given as new (no repeat, no "Duplicate" suggested:
  `/hirify/item`), and it is on the dashboard and in History (☰) only once shown.
- The settings' Start tab shows its state (`lib/AheadStatus.tsx`, `/hirify/status`, `aheadStatus`): the one on its way, how many are ready ahead, not decided
  and failed, when the queue was last read and why it could not be. From the queue as last read: showing it asks neither Telegram nor Hirify.
- The dashboard's "Applications by day" (docs/dashboard.md) reads when each vacancy of the bot's alerts came over its days, read or not
  (`hirifyArrivals` in telegram.ts, `/hirify/arrivals`: only the times, never the texts; reading only, no "read" mark; null without Telegram).
- Applications sent through Hirify (the user's decisions, 2026-12-03): on each mail check the extension reads them (`hirifyApplications`, free:
  `/applications?source=hirify`, and each one's history: only its times count, never a date alone or "now") and sends them with `/mail/check` (`sentOnSite`).
  The companion first sets their marks (sent, interview, refused, by Hirify's dates, as waiting marks, never over a mark set already: its time
  links letters) only for vacancies analysed here, by the Hirify page (`hirifyMarks`); the others are not added. A letter of no-reply@hirify.me
  names `hirify.me/applications/<id>`: it is linked with certainty to the folder that lists an analysis of that page or has it (`hirifyOf` in
  mail.ts; letters of one thread naming two ids: the usual way); a refusal of an application never analysed here, to a company no application or analysis here is of, its name certain and in Latin letters (Hirify's stage refused,
  and the model calls it a refusal with its quote in the letter; one saved before is not moved again) is saved (its text kept,
  as any letter's) and moved to the trash (`trashLoose` in the mail state, audited without a vacancy; kept there once trashed, so one taken back from the trash is never trashed again). Hirify's letters are read once more
  when the list came (`revisited` "<thread> hirify").
Never judge its API by a headless test: headless Chromium gets ERR_HTTP2_PROTOCOL_ERROR, the same build in a window an answer (2026-12-01).

## Applying on Hirify itself (the user's decision, 2026-12-16)
A vacancy whose reveal gives no link and no contacts is applied to on Hirify's platform (`can_apply_directly` in its card;
seen on 1581643-it-project-manager-igaming). In the window, in place of "Hirify gave no link and no contacts", "✍ Apply on
Hirify" (`HirifyApply` in lib/HirifyOriginal.tsx) asks the companion for a cover letter (`/sessions/:id/hirify/cover`,
`companion/src/hirify-apply.ts`): the model of the saved settings writes it from the master resumes (the template the analysis
chose named), the vacancy's text (the session's, `session_text`), the profile, `rules/hirify-cover.md` (style and requirements;
a `.local` copy wins) and Hirify's own guidance (`/application-guidance`). The letter is shown in a field to edit; only
"📨 Send the application" applies (`/hirify/apply` → `POST /vacancies/{slug}/apply` with `cover_letter` and `profile_id`, one of Hirify's
applications; no application is taken without a profile since 2026-12-24: the completed ones, `/profiles`, are in a list beside the
button, the only one or the user's last pick for PM or Dir chosen, never guessed; Hirify's own reason of a refusal, "already applied", is shown), journaled (channel hirify, done or failed), then
the vacancy is marked sent (`setMark`) and the window flashes "Application sent" and goes on, as after a tab's "sent".
So too (the user's request, 2026-12-27) once it is sent from the window's own panel: in Telegram, by a letter, or marked with the button (`changedHere`); one sent in Telegram or by a letter from
the panel of a tab the window opened brings the window back, as the mark there does (`backAfterSent`). A decision («Не моё», «Дубль», «Снята», «Позже») has its own shorter flash (0.8 s, `flashOf`), then the next vacancy.
Needs the companion (the model, the key from the saved settings, the journal).
