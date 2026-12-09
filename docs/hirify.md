# Hirify
The user finds vacancies on hirify.me (its alerts come to Telegram). `hirifyKey` on the options page, checked there by `/me` (shows what is left).
`lib/hirify.ts` calls the official Agent API from the pages, never with the site's cookies (Hirify's terms). The key is never sent to
the companion: `request` drops it, since some requests carry the whole settings. The log gets only fixed words and the status: answers
hold contacts. The contract (`api.hirify.me/api/agent/openapi.json`) leaves the answers open; the fields are those Hirify's CLI reads (npm `hirify-cli`).
- With a key, on `hirify.me/jobs/<slug>`: "↗ Открыть оригинал" (`lib/HirifyOriginal.tsx`) instead of the search for the original. One reveal,
  only on a click (100 a day, carried over up to 200; the same vacancy again is free). The API takes the slug of the address as the id.
- Hirify rewrites the texts, so the page is compared with the employer's text (`/original`, its field is not documented: the longest text).
  The click only opens a tab (`openOriginalTab`, on `waiting.html`: an icon click there opens the panel, not the dashboard) with its panel and
  its job in `storage.session`, under a key named in its address (the user's decisions, 2026-12-02/03: at once; and its panel does the work, since the panel clicked goes away
  with its tab in the back): that panel reveals, follows the first link and links it only when `confident`, as any original (`runOriginalJob`,
  `lib/original-job.ts`); when no link is confident, the tab still knows the vacancy it was opened for, by the address it came to, when that names one vacancy (`namesOneJob`; `byLink` in `openedFrom`: its analysis gets `sourceOf` and counts as the original, main link and company too, no source.json; the user's decisions, 2026-12-04), shows what Hirify gave, then analyses the page. In the Hirify window "↗ Откликнуться" (`inPlace`) is one click (the user's decision, 2026-12-08, instead of "Контакты" and then "Откликнуться"): it opens the tab as above at once (Chrome opens a side panel only right after a click, before the reveal says whether there is a link), with the window's id (`back` in the job); the vacancy counts as revealed in the window once the reveal is saved (a failed first reveal decides nothing, its message stays unread), and on the click when it was revealed before (saving the same reveal again fires no `onChanged`); when Hirify gives no link, only contacts, that tab closes itself and brings the window back, which shows them (Telegram, e-mail) to apply to there; with a link and contacts both, the tab stays and the window shows the contacts too. What a reveal gave is kept in `storage.local` (`hirifyRevealed:<slug>`, `savedReveal`; the window follows it, `onReveal`): the window shows a revealed vacancy with "↗ Откликнуться" (the link's tab, the reveal again is free) and the Telegram contacts to apply to here. Back in the window (focus, not only visibility: the tab may open in another window) it reads the browser's copy again: a vacancy sent or given an outcome in the tab counts as decided elsewhere, and the analysis shown gets its application as it is now (`applicationOf`). A LinkedIn short link Hirify gives is opened where it leads (`unshorten`: lnkd.in -> t.me is a contact, no page). Without a link (only contacts; opened from the side panel, not the Hirify window) the panel's tab stays on `waiting.html`, which shows what the reveal gave, and its panel shows the analysis of Hirify's page (a repeat: `analyzePage` with the job's page, kept with the outcome in `storage.session` for later runs, `doneOriginalJob`), for the resume and the message to the contact; "Open the original" is not offered there, the yellow "Hirify ↗" is. Chats and e-mails are shown; its Telegram
  contacts are also saved as `hirify.json` in the analysis (`/sessions/:id/hirify`; skipped when the companion is off or lacks it) and linked by themselves (docs/telegram.md).
- MCP is for Claude only (OAuth, no key): the options page just shows its address. A webhook needs a public address, which the companion does not have.
- The queue (the user's decisions, 2026-12-02): new vacancies are the messages of Hirify's bot (@hirifyme_bot, alerts of the saved
  searches) not read yet in Telegram, the oldest first (`hirifyQueue` in telegram.ts, `/hirify/queue`; never by Hirify's ids or the feed:
  their logic is not known; read back to the last one read, all of them: the "read" mark covers every older one; and the 20 messages read before them, `read`, shown first so that ← goes back: the window opens on the first one not decided; "read in Telegram" is not shown, and the choice made before is highlighted on its button, also by the outcome or the "Later" list). "Разобрать Hirify" in the dashboard's "What to do" (the number not decided) opens its window
  (`entrypoints/hirify`): on the left the vacancy to read, from the API (`readHirifyVacancy`, one of 1000 reads a day; no
  tab): the employer's own text (`/original`, its own 1000 a day; the user's decision, 2026-12-03: Hirify's `description` is its AI's
  retelling, shown folded, and the text only when there is no original), shown and analysed, so the original posting found later is
  usually a repeat; above it Hirify's facts, skills and the salary against its market; on the right the side panel's `Analysis` (sidepanel/Analysis.tsx; a little wider), analysed when shown (`lib/analyze-page.ts`), with
  ← → through the queue. The user: the yellow "Hirify ↗" (`HirifySite`: its page on hirify.me, no reveal), "↗ Откликнуться" (= "Открыть оригинал", short to keep the row on one line) in the row of actions (`HirifyOriginal.tsx`; the reveal in the new tab, `original-job.ts`), "Дубль" (applied to already; also
  kept as a duplicate, below),
  "Не моё" or "Позже" (the browser's list `hirifyLater`). A vacancy the API does not know is read from its page (the bot's link, no cookies; `fromSite`): taken
  down only on Hirify's own word (410 "Job no longer available" for that id, or the page's banner «Подозрительная вакансия… сняли её с
  публикации»), the status `gone`, decided by itself and not shown (any other failure may be Hirify broken); a live page is analysed from its
  text and shown itself in a frame on the left. A page so read that says «Эта вакансия в архиве» (`ARCHIVED`, the user's decision 2026-12-08) is analysed and shown as well,
  with "🪦 Снята" in the row of actions once analysed (or its analysis failed, then without a pulse), pulsing in place of any other suggestion (the q8 resume link's too) unless the vacancy was sent (its process may go on) or nothing is to be done (`archived` in lib/likely.ts): it sets the outcome `gone` (as the panel's "Снята") and goes on; a vacancy decided so is left out of the window later, as one taken down. In the API's text the analysis's quotes are marked (`lib/highlight.ts`): red what
  speaks against it (a failed filter, q9), green what speaks for it (a passed filter, a strength found, q10). ← → count as read (`seen`) for a vacancy whose analysis was shown. The window is a Chrome tab of its own; its address names the vacancy shown (`?job=<Hirify's slug>`), and opens on it. Decisions wait in `hirifyDecided` (`lib/hirify-queue.ts`); a message is marked read (`/hirify/read`, audited
  as `read`, channel telegram) once every one before it is decided too (`readUpTo`): Telegram keeps one "read up to" per chat.
  One message may name several vacancies (a list of a new company's): each is an item of its own (`vacanciesOf` in telegram.ts),
  decisions are kept by `itemKey` (message:slug), and the message is marked read once all of them are decided. A vacancy decided
  anywhere else (`isDecided`: sent, an outcome, q1 no; `decidedPages`) is decided in the queue too (`elsewhere`, the user's decision
  2026-12-05), when the window opens and when it is shown again. The bot's unread messages without a vacancy are shown whole under
  the window (`skipped`), so that one the code missed is seen.
- Letters offering a job are vacancies of the same queue (the user's decision, 2026-12-07): the mail check's model says `offer` (a person
  offers one job they did not apply to) of a thread linked to no application; `offerOf` keeps its newest letter of a person (not the
  user's, not no-reply) in `offers` of `<root>\mail\state.json` (`MailOffer`: its text with From:/Subject: lines; once per thread), `/mail/offers`
  lists those not decided, `/mail/offers/decide` decides one (Gmail is not touched). The window (`QueueItem.mail`, `mailItem`, `pageOf`) shows
  the letter on the left and analyses its text with the address of its thread, `offerUrl` = `…#all/<thread id>`, whose key is
  `gmail:<thread>` (`canonicalUrl`, one vacancy); never part of Telegram's "read up to". Any decision, ← → too, takes it out of the list.
  The reply (`replyLetter` in mail-draft.ts, `rules/email-reply.json`): the usual "✉ Draft in Gmail" / "📨 Send" after "Принять все правки",
  of the analysis made from such a letter (`offerAt` its own address in meta.json; another vacancy may list the thread after Дубль or a join),
  goes into that thread (`replyToMessageId`, "Re:" its subject): yes, interested, the analysis's step D `reply` (short answers to the
  letter's questions, from the profile; empty when it asks none), the resume. The sender's address is `apply` (step C), so it is ticked;
  the user's own letters stay out of the offer's text, and their own address is never offered (`vacancyEmails`). No search for the original posting. A Gmail thread is never the vacancy's link in
  an application (`vacancyLink`): it names the user's mailbox.
- The queue prepared ahead (the user's decisions, 2026-12-09; `lib/hirify-prefetch.ts`): the background worker reads and analyses
  the vacancies of the queue not decided (Hirify's and the letters), one by one, at Chrome's start, every 15 minutes (`alarms`) and
  when the window or the dashboard opens, so the window shows each one ready. What Hirify gave is kept in `storage.local`
  (`hirifyPrefetch`, by `itemKey`: the bot's message id in Telegram and the slug, kept in the entry too; forgotten once the item
  leaves the queue) and the window reads it from there. One vacancy at a time, each tried once (the user's decisions, 2026-12-09):
  done, failed, or only on Hirify's page, it is never analysed again by the background; one the window analyses now (`started`,
  cut off after 10 minutes) is left alone, and the window waits for one the background analyses (`waitDone`) instead of a second
  call; the window marks what it analysed or read, so the background does not do it again; a vacancy only
  Hirify's page has is left to the window (a worker cannot parse a page). Nothing is decided by it: the vacancy stays unread, and
  its q1 "no" decides nothing until the window has shown it; its analysis is no repeat ("Duplicate" is not suggested: `asNew`), and
  it stays off the dashboard (`hideUnseen`, its ids in `ids` until `seen`) until the window shows it. The engine runs in the worker
  itself there (`runHere` in engine-client.ts).
- The dashboard's "Applications by day" (docs/dashboard.md) reads when each vacancy of the bot's alerts came over its days, read or not
  (`hirifyArrivals` in telegram.ts, `/hirify/arrivals`: only the times, never the texts; reading only, no "read" mark; null without Telegram).
- Applications sent through Hirify (the user's decisions, 2026-12-03): on each mail check the extension reads them (`hirifyApplications`, free:
  `/applications?source=hirify`, and each one's history: only its times count, never a date alone or "now") and sends them with `/mail/check` (`sentOnSite`).
  The companion first sets their marks (sent, interview, refused, by Hirify's dates, as waiting marks, never over a mark set already: its time
  links letters) only for vacancies analysed here, by the Hirify page (`hirifyMarks`); the others are not added. A letter of no-reply@hirify.me
  names `hirify.me/applications/<id>`: it is linked with certainty to the folder that lists an analysis of that page or has it (`hirifyOf` in
  mail.ts; letters of one thread naming two ids: the usual way); a refusal of an application never analysed here, to a company no application or analysis here is of, its name certain and in Latin letters (Hirify's stage refused,
  and the model calls it a refusal with its quote in the letter; one saved before is not moved again) is saved to
  `<root>\mail\hirify\` and moved to the trash (`trashLoose` in state.json, audited without a vacancy). Hirify's letters are read once more
  when the list came (`revisited` "<thread> hirify").
Never judge its API by a headless test: headless Chromium gets ERR_HTTP2_PROTOCOL_ERROR, the same build in a window an answer (2026-12-01).
