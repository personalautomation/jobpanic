# JobPanic

Chrome extension that analyses a job vacancy for one candidate (Lisbon, Portugal) and later (v2)
will build the tailored resume and track applications. The plan with all decisions:
`~/.claude/plans/pasted-content-id-0975-swirling-wadler-of-21ec6e31-3d3b-4cc4-a418-1f81a9444362.md`.

## Privacy (published: PRIVACY.md, README, the options page, the manifest's description)
JobPanic collects nothing and has no servers: data stays on the user's computer, and leaves it only for services the user set up
(Claude, public ATS job lists, Hirify, Gmail through Claude, Telegram through our own bridge). Whoever adds a new outside service or permission updates PRIVACY.md.

## What matters, and what does not (the user's rule, 2026-12-02; for writing and for reviews)
A helper for one person, not a product: keep it simple, do not cover every corner case, least of all layered ones
(a network cut in the middle, races, two clicks, a write cut off, a file damaged meanwhile). Two things must be right:
- **the audit of changes to the mailbox**: every change the extension makes in Gmail is in the journal, and nothing
  is changed that is not;
- **the work with letters**: a vacancy is analysed and tracked right (its letters, marks, addresses, status).
Matching letters to vacancies need not cover every case either, but is pessimistic: when the tool is not sure, it
asks the user rather than links. Wherever else a review keeps going deeper (the same class again, cases inside
cases), stop and ask the user, with ways to make it simpler: every case cannot be covered, and the tool must stay simple.

## When code cannot tell, ask the model in the analysis (the user's rule, 2026-12-04)
What the code cannot determine by itself (is this page's address this one vacancy's own, or a list's; is the company named;
…) may become one more question of the analysis (`shared/analysis.ts` schema, `rules/*.md`), its answer used by the code and
not shown to the user. Only about this vacancy: the context gets nothing from outside it (never other vacancies to compare,
"are these the same?"): the page as captured, its address and the rules, as now.

## Layout
- `extension/` WXT + React MV3. The side panel is per tab (disabled globally, enabled for the clicked
  tab with `?tabId=`; other tabs show no panel). Click on the icon opens it and captures the page
  (`lib/extract.ts`), gets the analysis (see "Working without the companion"), renders it. Settings page: `entrypoints/options`; its form (`lib/SettingsForm.tsx`) is also the dashboard's page ⚙ (`#settings`).
- `companion/` Node (Hono, run with plain `node`, type stripping) on `127.0.0.1:7878`, systemd user
  service `jobpanic-companion`. Builds the prompt, calls Claude (`claude -p` on the subscription or the
  Anthropic API), saves the session, opens follow-up chats (`src/launch.ts`).
- `shared/` what the companion and the extension must do the same way: `analysis.ts` (JSON schema, question wording,
  post-processing, report format), `company.ts` (same company), `prompt.ts`, `api.ts` (the API request and reading its answer; each side sends it with
  its own SDK client), `price.ts`, `match.ts` (repeats), `handoff.ts`, `source.ts` (web search prompt), `once.ts` (a paid call on its way is joined).
- `rules/*.md` the prompt. The companion reads them from disk on every request; the extension has its own copy (below).
  `rules/X.local.md` (or `.json`) is the user's own copy and wins over `rules/X.md` (`localRuleName` in shared/prompt.ts, used by `ruleFile` in config.ts and the built-in rules in engine.ts):
  the published files are an example (`profile.md` is made up), the `.local` ones stay out of git. Improve the rule in effect: the `.local` one when there is one.

## Interface language: two versions, always (Russian and English)
Setting `uiLanguage` (ru default / en) on the options page. Every user-facing string must exist in both
languages: write it as `tr('русский', 'English')` from `shared/i18n.ts` (both texts side by side, never one
alone), dates via `locale()`, quotes via `q()`. This covers the side panel, the options page, companion
messages and errors (the extension sends `x-jobpanic-lang` on every request; the companion keeps it per
request in AsyncLocalStorage), the report, `changes.md`, and the model's justifications (`buildPromptFrom(rules, page, lang)`
sets the output language; rules say "in the output language"). The copied report is rendered in the panel
in the current language. A cached repeat keeps the language it was analysed in. Not translated: session
files for follow-up chats (CLAUDE.md, launch prompts), `vacancy.md` (its «## Описание» heading is what
`vacancy-match.ts` splits on), folder names, the manifest, rules/*.md.

## Working without the companion (the user's decision, 2026-12-01)
The goal: as much as possible works with Ubuntu off; no Windows companion for now. With provider `api` and a key the
analysis never waits for the companion. `extension/lib/engine.ts` runs in the background worker (closing the panel
must not lose a paid answer); the panel talks to it through `lib/engine-client.ts`; its memory is IndexedDB (`lib/store.ts`).
1. Repeat (every provider): found in the browser's memory by URL or text, shown at once (`link: 'waiting'`); `/repeat`
   (never calls the model) adds status, folder, source. Deleted from the log = forgotten and analysed again. Every answer
   carries its `clientId`, so one analysis has one key before and after it gets a session id.
2. Otherwise the API is called from the browser (streaming, so that Chrome keeps the worker). 401/403 = the call
   (the web search too) is left to the companion; when it is off, the API's reason is shown. The subscription (`claude -p`) always needs the companion.
3. The answer is shown, remembered and queued (outbox) in one transaction. `/handoff` saves it as a normal session,
   processed again from the raw message; `clientId` in meta.json makes a repeated sending save it once, and a
   `sourceOf` that is a clientId becomes the session id. Queue: sent after each analysis, on a repeat, when a panel
   opens and when Chrome starts; an analysis waits for the one named in its `sourceOf`. The rules used are in the
   session's `rules-snapshot`. The companion writes `meta.json` last, by a rename: a folder without it is not a session. When the
   browser cannot store an answer, the panel keeps it and says so (`link: 'unsaved'`).
4. Sync in the background (Chrome start, panel open, after an analysis): `/rules` and `/memory` (missing analyses,
   ids of all, short selections too). The first analysis after a rules edit may use the old rules: accepted. Before the first sync the
   rules are the ones built in, and an old vacancy may be analysed again.
5. History (☰): the browser's copy at once (`/history` = rows + every application), then the companion's list; queued
   analyses are added to it. Without the companion a status is shown only with the date of that copy,
   and for a vacancy without an application only when a waiting "sent" mark will make its folder.
6. Marks ("Application sent", "Interview", "Rejected"; `shared/marks.ts`): with the companion a click goes to it directly; without
   it (or before it has the analysis) the mark waits with the time of the click, and `/marks` applies it unless a later
   change is there (`appliedChangedAt`, `interviewChangedAt` in application.json); a direct click always applies.
   `/marks` never closes anything in Word or Explorer. While marks wait, clicks in History join the queue, sent at once.
   Waiting "sent" marks go before the next analysis (its answer names the applications sent); the applications
   changed by marks (the answer of `/marks`) or by a direct click go into the browser's copy at once (`putApplications`).
   Marks, chats and searches are sent after the analysis they belong to (the outbox is read after them), so an id the
   companion does not know was deleted: a mark goes to the application that lists it, otherwise all are settled (an
   interview mark without a folder too, with a warning in the journal). A missing sessions folder is 503, never a
   deletion. Nor is an id that is not found while a session with a `meta.json` cannot be read (`findSession`,
   `/repeat`: an error, nothing is settled or forgotten; `/memory` still lists its id; an unreadable `application.json`
   keeps a mark that found no folder waiting, so it makes no second one); of `/marks` only such marks wait (the problem log and History say so); `/handoff` still saves.
   Each waiting mark counts for its whole vacancy, under any id of its analyses (`vacancyState`).
7. Chat in a new tab (`entrypoints/chat`, `shared/chat.ts`, API key only): the API keeps no conversation, so every
   question sends the analysis's own system, user message and answer (thinking blocks included, unchanged), then the
   turns so far, append-only. A 400 with thinking blocks is tried once without them, and the chat stays without them if
   that works. claude -p analyses start from the report. The prompts come from the analysis itself or `/contexts`
   (kept in IndexedDB under the stable id = clientId, else the session id; an analysis unknown to the browser is synced first; an error there is logged and shown, with the turns in the browser). The turns are saved to the session as
   `chat.json` (its cost counts in the history) and `chat.md`. The chat cannot change rules, only propose: read
   `chat.md` with `feedback.md` when improving the prompts. "Continue in Claude" stays for changing files.
Until the companion has answered (`link` is not `ok`) the panel offers only the chat and, when it is off, the sent mark.
Resume, Word, Explorer, Gmail, the chat in Claude, the subscription and Workday boards that refuse the browser need the companion.
When changing the stores in `lib/store.ts`, raise the IndexedDB version and keep the old data (tested).

## Problem log (read it first when the user reports an error)
`C:\Users\<user>\Downloads\JobPanic\logs\problems.json` (`/mnt/c/Users/<user>/Downloads/JobPanic/logs/`): every problem of
the extension with its build, place, action, error, HTTP status, session id, stack and count, plus the companion's
commit and start time (also in `/health`: a forgotten restart shows). `extension/lib/problems.ts`: every page writes to
`storage.local` by itself (the background may be the broken part; Web Locks keep two pages apart), the background sends
new and changed entries with the queue and on every change (by a counter, `n`: the clock can go back). One entry = same
place, build, action, error, status and session. Report errors with `logProblem('fixed words', e)`, never `console.warn`.
An error is logged once, where it happened (`logged`: the page only shows the background's). `expected: true` (companion
off, old background, a guard such as "open a job page") stays out of Chrome's error list. A refused connection is not
logged by the background; an answer of the companion that is late (15 s there) or unreadable still counts as "off" but
is a problem, except for `/problems` itself. Never private data in it: no key, vacancy, prompt, answer or chat,
of a page only its host (`shared/problems.ts`). An error whose text quotes the page or the model needs `withLog`; without
an HTTP status, one that mentions JSON is hidden by itself, whatever its name, as is the text of an error event in the API's stream (the
Anthropic SDK rewraps errors; create its client only with `claude()` in `engine.ts`, which turns off its console output).
A companion error is logged by route pattern (`/sessions/:id/source`), status and session id. Its cause: of `/analyze`
in that session's `error.txt` (when the session itself could not be saved, its kind is in the journal: `Error EACCES
mkdir`); of `/source/candidates` nowhere (it can quote the model); of every other route in the
companion's journal (`npm run service:logs` or `journalctl --user -u jobpanic-companion`), where every error answer
is one line with the route, the status and the cause, except for those two and the routes that read letters or notes
(`QUOTING_ROUTES` in server.ts: `/history`, `/sessions/:id/vacancy`, `/sessions/:id/notes`, `/sessions/:id/edit`, `/sessions/:id/telegram/messages`, `/audit`, `/mail/*`): of them only its kind (`Error EACCES`). "🐞 Скопировать для
Claude" next to an error copies the versions, the settings without the key and the latest entries. The build is not
minified, so stacks have function names. In tests against a separate companion set `rootDir` in the extension's
settings too: its default is the user's real folder.

## Companion access
Only our extension may call the companion: the first `chrome-extension://` origin is pinned in
`~/.config/jobpanic/allowed-origins.json` (or set `JOBPANIC_EXTENSION_IDS`); requests without an Origin
(curl, local tools) are allowed, web pages and other extensions get 403. Delete the file to re-pin.

## Session logs (use them to improve the prompts)
`C:\Users\<user>\Downloads\JobPanic\sessions\<date_time>_<company>_<title>\` (from WSL: `/mnt/c/Users/<user>/Downloads/JobPanic/sessions/`), one folder per analysis: `vacancy.md`, `prompt-system.md`,
`prompt-user.md`, `page.html` (the page as captured, scripts dropped — look here first when the text came out wrong), `response.json`, `result.json`, `report.md`, `meta.json` (with `effort`; `durationMs` is the model call only), `timings.json` (every step of the request in the companion), `rules-snapshot/`,
`feedback.md` (written during follow-up chats: what was wrong and which rule changed), `CLAUDE.md`
(instructions for the follow-up chat). Follow-up chats run in Claude for Windows (the `claude://code/new?folder=C:\...` link; it ignores
`\\wsl.localhost` folders; no `q=` prompt, since a prompt makes Desktop ask "Trust this workspace?" every time:
the folder's `CLAUDE.md`, rewritten from the template on each click, says what to read first and where earlier chats are;
opened through PowerShell `Process.Start`, not explorer.exe). Their transcripts: `/mnt/c/Users/<user>/.claude/projects/C--Users-<user>-Downloads-JobPanic-sessions-<folder name with non-alphanumerics as ->/*.jsonl`
(terminal follow-ups: `~/.claude/projects/-mnt-c-Users-<user>-Downloads-JobPanic-sessions-.../*.jsonl`).
When improving prompts, read `feedback.md` and `chat.md` (the chat in the browser) files and those transcripts first, change `rules/*.md`,
then re-run old vacancies to compare (POST the saved `vacancy.md` content to `/analyze` with
`"force": true` — without it a repeat vacancy is answered from the earlier session, unchanged).

## Commands
- `npm test` (root): vitest for `shared/`, `companion/src/*.test.ts` (docx edits, resume comparison, vacancy matching, sessions) and `extension/lib/*.test.ts` (work without the companion, the queues, Workday, the original posting; the API is faked).
- `cd companion && npm run typecheck`; `systemctl --user restart jobpanic-companion` after code changes
  (not needed for `rules/` edits); `npm run service:logs`.
- `cd extension && npx tsc --noEmit && npm run build:win` builds into `C:\Users\<user>\Downloads\JobPanic\extension`
  (Chrome loads it unpacked from there). Each build writes `build.json` with its build id; the panel
  compares it via the companion `/health` and shows «⟳ Обновить» (runtime.reload) when stale. A panel opened after
  the build is new while the background still runs the old one: every message to it carries the build id, and a
  mismatch (or no listener) shows «⟳ Обновить» too (`OldBackground` in `lib/engine-client.ts`).
  Its manifest is the old one too: the API of a newly added permission is `undefined`, so check it before use (an error
  thrown in an effect removes the whole panel, with that button; see `lib/forms.ts`).

## Vacancies, repeats and application status
- Same vacancy = same canonical URL (`shared/urls.ts`: LinkedIn job id from /jobs/view/<id> or currentJobId; other LinkedIn pages but a post (feed, saved items, searches) have no key, never the same; a text selected in a post of such a list is analysed with that post's own address, `/feed/update/<urn>/` from the post's block (`postUrl` in extract.ts); a post may offer several roles, so an analysis of a post is saved with the role the model named, `#role=<position>` (`withRole`, the user's decision 2026-12-04): one key per role, and a post without a role is no vacancy's key (namesOneJob); before the model call a post is a repeat only by its text; elsewhere
  known tracking parameters are dropped, those that name a job (any ...id, jobCode, token) are kept, then those that look
  like the visitor's source by name or whole value are dropped; unknown ones are dropped only when the path names the
  job itself (a job part such as /jobs/, and a last part that starts with a 5+ digit id or a UUID): merging two jobs is
  worse than missing a repeat. A key is its own key, and saved keys are brought to the current rules) or text
  similarity >= 85% (sessions whose saved text is under 200 characters never count; Jaccard of 3-word shingles of the description; 60-85% = "similar", shown as a hint).
  Thresholds in `shared/match.ts`. A repeat is answered from the earlier session
  (`cached: true`, no LLM call); "↻ Проанализировать заново" sends `force`. Its banner says how it was found (`cachedBy`: the same
  address, else the text's similarity; green when sure) and what became of that vacancy. "Дубль" of a repeat found by its text on another page
  (panel and Hirify window) marks that vacancy a duplicate and makes the page shown one of its folder's `urls` (`duplicateOfRepeat`,
  `/sessions/:id/address`; with the companion only, not queued; without a folder only the outcome is kept, on the page's address too). The user's likely next step pulses (`lib/likely.ts`, the user's decision
  2026-12-07): its outcome again (Не моё, Дубль, Снята), Дубль when sent or a repeat from another page (also over a failed filter: the user, 2026-12-07; never a repeat by its address: on the very page sent, or one not sent, which the Hirify window gives on every return: 2026-12-08), Не моё
  on a failed filter, else applying (the q8 resume link; "↗ Контакты" in the Hirify window).
- Speed: `/mnt/c` is slow from WSL (3-4 ms per file, a stat costs as much as a read). Saved sessions' `meta.json`
  and `vacancy.md` are kept in memory (never edit them in place, or restart the companion), as is each vacancy
  folder's `vacancy.md` (the key has `cvSessionId`: whoever replaces the file must change it right after);
  `application.json` is always read from disk, all of them once per request (`scanApplications`) in `/marks` and when
  an analysis is saved. The memory is filled when the service starts. Before the model
  call only the sessions are searched; the vacancy folder is looked up for a repeat or after the answer.
- A captured text under 200 characters (not a selection; any selection is the description) is refused
  before the model call and saved as an error session; its page.html shows what the page held.
- One folder per vacancy in the root: `<Company> (<Position>) YYYY-MM-DD HHmm`, self-describing
  `application.json` (urls, sessionIds, notes, cvFile, status prepared -> ready -> applied, dates). No central
  index: `companion/src/applications.ts` scans folders. Found as `applicationOf` says (below).
- One link of the vacancy is the main one, shown everywhere its link is (the user's decision, 2026-12-02): `mainUrl` in application.json
  (`companion/src/main-url.ts`, `{ url, why }`): the confirmed original posting (`original`: the page of an analysis with `sourceOf`, not one another
  original was found from; a session's `source.json` found / already_source; a page on an ATS), else the page of the newest recorded form
  when it is one of `urls` (`applied`; a form's frame or step address is not), else the first of `urls` (`first`). Never an unconfirmed candidate. Its inputs are too many files
  for every list, so it is made again for one folder where they change: `ensureApplication`, a `/sessions/:id/source` result (written only when
  the link changes), a form that comes into the folder (`placed` of `moveForms` / `saveForm`); at the start for the folders without it. The extension
  orders the links by `vacancyLinks` (`shared/urls.ts`): a copy without `mainUrl` starts with the first of `urls`.
- Status: prepared (CV copy made), ready ("Принять все правки"), applied (user's "📨 Отклик отправлен"; it also closes every Explorer window showing the vacancy folder, matched by path, and saves and closes the copy if it is open in Word).
- History list (☰ in the panel): each row shows the cost of the application, i.e. all analyses of the vacancy
  (every session in its application.json; a new analysis of a vacancy that has a folder joins it at once) plus their web searches for the original posting and chats in the browser (`companion/src/cost.ts`, prices in `shared/price.ts`:
  the API price from the response usage, list prices in the file; `≈` = claude -p's own API-equivalent estimate;
  saved as `costUsd` in meta.json and source-web.json, older sessions priced from response.json; no cost shown when any part is unknown). Button
  "🎤 Собес" / "Interview" (rows with status applied, or with the mark already set) sets `interviewAt` in application.json.
  Rows with a folder but not sent yet (prepared, ready) show "📨 Отклик отправлен" / "Application sent" instead (same action as in the panel); after the click the row gets "🎤 Собес".
  Sent rows (status applied) also have "📂" (`OpenSentButton`): one click opens Explorer on the resume (`/open-folder`, clipboard untouched,
  just the folder when the file is missing) and the vacancy's page in a new Chrome tab (`entrypoints/vacancy`, `/vacancy`). On top: the statuses, every link of the vacancy (the main one first,
  larger and highlighted, with why: «оригинал вакансии», «с неё отправлен отклик»; the others smaller, by their site), the folder, the
  addresses, "Continue in Claude" (with the companion) and the chat. Then everything by date, the newest first (`lib/timeline.ts`, the user's
  decision): letters with their saved texts (Gmail may have them in the trash, or no more), marks above their letter, "sent" with the resume changes
  (else "ready"), the folder (its `createdAt` is not when the resume was made), notes, every question of an analysis's chat in the browser with its answer (its `chat.json`; the newest one has "Continue the chat"), and every analysis with its report and, but for the main one
  (the one asked for, else the newest), its own buttons. Everything opens by a click (`/open`, `companion/src/open.ts`; the page names
  a thing, never a path, and only .docx and .md are opened): the folder, the resume ("ready", "sent"; in Word, not for review), `changes.md`, the saved letter,
  the analysis's folder, `vacancy.md`; a subject opens Gmail, an address a search there, a mark the letter it comes from. Texts open in
  Notepad: Windows has no program for .md. Always last: the text of the folder's `vacancy.md` (readable after the ad is gone; a text under 200 characters is replaced by the newest full one from
  the vacancy's sessions). It works for an analysis without a folder too, and from the browser's memory when the companion is off or fails (one analysis, no texts of letters, resume changes or "Continue in Claude", the status with its date).
  The panel opens it in a window of its own (`ApplicationLink`) from a similar vacancy (with its title, company and status) and from
  each earlier application to the company. Rows without a folder (successful analyses) show "📄 Резюме" / "Resume" instead: the same as the q8 link
  (`prepareCv`: folder, tailored copy, Word), then the list reloads and the row gets "📨 Отклик отправлен".

## Hirify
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
  `lib/original-job.ts`); when no link is confident, the tab still knows the vacancy it was opened for, by the address it came to, when that names one vacancy (`namesOneJob`; `byLink` in `openedFrom`: its analysis gets `sourceOf` and counts as the original, main link and company too, no source.json; the user's decisions, 2026-12-04), shows what Hirify gave, then analyses the page. In the Hirify window "↗ Контакты" (`inPlace`) reveals first itself (the user's decision, 2026-12-08: that window stays): only contacts are shown there, the Telegram ones saved as `hirify.json`, no tab; a link is offered for a second click, which opens the tab as above (Chrome opens a side panel only right after a click; the reveal again is free). What a reveal gave is kept in `storage.local` (`hirifyRevealed:<slug>`, `savedReveal`): the window shows a revealed vacancy with "↗ Откликнуться" / "Apply" (the link's tab) and the Telegram contacts to apply to here, no "Контакты" (the user's decision, 2026-12-08). A LinkedIn short link Hirify gives is opened where it leads (`unshorten`: lnkd.in -> t.me is a contact, no page). Without a link (only contacts) the panel's tab stays on `waiting.html`, which shows what the reveal gave, and its panel shows the analysis of Hirify's page (a repeat: `analyzePage` with the job's page, kept with the outcome in `storage.session` for later runs, `doneOriginalJob`), for the resume and the message to the contact; "Open the original" is not offered there, the yellow "Hirify ↗" is. Chats and e-mails are shown; its Telegram
  contacts are also saved as `hirify.json` in the analysis (`/sessions/:id/hirify`; skipped when the companion is off or lacks it) and linked by themselves (Telegram section).
- MCP is for Claude only (OAuth, no key): the options page just shows its address. A webhook needs a public address, which the companion does not have.
- The queue (the user's decisions, 2026-12-02): new vacancies are the messages of Hirify's bot (@hirifyme_bot, alerts of the saved
  searches) not read yet in Telegram, the oldest first (`hirifyQueue` in telegram.ts, `/hirify/queue`; never by Hirify's ids or the feed:
  their logic is not known; read back to the last one read, all of them: the "read" mark covers every older one; and the 20 messages read before them, `read`, shown first so that ← goes back: the window opens on the first one not decided; "read in Telegram" is not shown, and the choice made before is highlighted on its button, also by the outcome or the "Later" list). "Разобрать Hirify" in the dashboard's "What to do" (the number not decided) opens its window
  (`entrypoints/hirify`): on the left the vacancy to read, from the API (`readHirifyVacancy`, one of 1000 reads a day; no
  tab): the employer's own text (`/original`, its own 1000 a day; the user's decision, 2026-12-03: Hirify's `description` is its AI's
  retelling, shown folded, and the text only when there is no original), shown and analysed, so the original posting found later is
  usually a repeat; above it Hirify's facts, skills and the salary against its market; on the right the side panel's `Analysis` (exported from App.tsx; a little wider), analysed when shown (`lib/analyze-page.ts`), with
  ← → through the queue. The user: the yellow "Hirify ↗" (`HirifySite`: its page on hirify.me, no reveal), "↗ Контакты" (= "Открыть оригинал", short to keep the row on one line) in the row of actions (`HirifyOriginal.tsx`; the reveal in the new tab, `original-job.ts`), "Дубль" (applied to already; also
  kept as a duplicate, below),
  "Не моё" or "Позже" (the browser's list `hirifyLater`). A vacancy the API does not know is read from its page (the bot's link, no cookies; `fromSite`): taken
  down only on Hirify's own word (410 "Job no longer available" for that id, or the page's banner «Подозрительная вакансия… сняли её с
  публикации»), the status `gone`, decided by itself and not shown (any other failure may be Hirify broken); a live page is analysed from its
  text and shown itself in a frame on the left. In the API's text the analysis's quotes are marked (`lib/highlight.ts`): red what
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

## Dashboard, notes, applications added by hand (the user's decisions)
A click on the icon over an empty tab (`lib/empty-tab.ts`; by `pendingUrl` first: a tab may be on its way to a page) turns that tab
into `entrypoints/dashboard`, without the panel; over the dashboard it updates it. Everything is made in the browser (`lib/dashboard.ts`, a pure
function, over the engine's `dashboard`: the copies of the applications with the waiting marks, and every analysis), so it works without the companion. With it: `sync` at
the start and when the user comes back, and `/mail/questions` (no check, nothing paid).
- Every vacancy is one row of a table, two lines at most (the user's decision: neither tall rows nor one column per fact, and never a horizontal
  scroll: the least important columns are hidden on narrower screens, under 720px the rows are blocks), which opens its page. A click on the company
  lists all its vacancies (`sameCompany`), "+N откликов" = the other ones sent to it. Columns include its cost (`costOf`: the application's `applicationCostUsd` from the browser's
  copy of `/history`, else the sum of its analyses'; `?` when any is unknown) and its actions, icons in one column (the three marks, 📂 the folder, 📄 the resume for one
  without an application; the last two need the companion). Under the list: what the rows shown cost together. An analysis belongs to the application that lists it, else has its address; the
  rest are one vacancy only with the same address and company (an address can be of a list of jobs: none may be hidden), or when one is
  the original posting found from another (its `source.json`, `sourceUrl`).
  The site under the position is the main link's (`links`, the main first; the search looks in them too); the "Site" share keeps where it was found (`site`).
- "Дубль" (the user's decision, 2026-12-02: it fits, but an application was sent before, so nothing to do): set in the Hirify window or
  on the vacancy's page (a toggle until it is sent), an outcome kept as the others are (below: the folder, else the browser by the vacancy's canonical addresses and analysis ids; a repeat found by its text has another address); the row is grey with
  the outcome `duplicate`, no todo and no buttons to apply, unless the vacancy was sent after it.
- The vacancy's page has its buttons at the top (the user's decisions, 2026-12-03, 2026-12-07): 📂, once sent "⏳ Ждём их" and "👉 Ждём меня", two switches
  (whose move by hand, `turn` in application.json: both on = "⇄ Ждём друг друга", both off = "🗓 Ждём собеса"; until a letter or a mark
  after it, "↺ по письмам" takes it back; with the folder and the companion) and the outcomes
  with "❌ Отказ" among them; the events (sent, interviews) are not buttons there but in the timeline: "＋ Добавить событие" (sent, or an
  interview at any time, ahead too: `meetings` in application.json; it counts as an invitation from when it was added, for the
  sending, an answer and reopening an outcome set before it, `handInvitedAt`), ✎ the date (never ahead: a mark is what happened) and ✕ of the marks, the outcome and the interviews
  (of a letter: `/sessions/:id/letters` corrects its `meeting`, and its `asks` by a toggle under it); 📄 Резюме (no folder), Дубль, "Не моё"
  (kept like Дубль, the outcome `notMine`: no todo, unless sent after it; "Не моё" of the Hirify window sets it too) and, with a Hirify link,
  the yellow "Hirify ↗" (its page there); "↗ Контакты" (Open the original) with the analysis made from Hirify's page (each analysis
  carries its `url` and `sourceFound`), only while no other page of the vacancy was analysed and no original was found.
- An outcome for every vacancy analysed (the user's decisions, 2026-12-04; `lib/decision.ts`, `lib/DecisionBar.tsx`): sent, "Не моё",
  "Дубль", "Снята" (the outcome `gone`; set after the sending it holds), "🔗 Дубликат: та же вакансия, что…"
  (`lib/JoinVacancy.tsx`, `/sessions/:id/join`, `companion/src/join.ts`: the one without a folder joins the other's folder, its
  analyses and addresses, the folder found as the dashboard groups (`listingFolder`); two folders are not merged, nor two without one;
  it lets the tab go as "Позже" does), or "Позже" (only this time: the next analysis asks again).
  `isDecided` (dashboard.ts): sent, any outcome (resolution), the model's "not mine at all" (q1 no: needs no answer; another failed filter does, the user's report 2026-12-04); an analysis
  the browser has no row of yet, by the marks on its keys, and in the panel a sent application it shows. Until then
  the panel shows the outcomes above the analysis and holds its tab (`hold:<tabId>` in `storage.session`): the page's own "Leave site?"
  (`guardPage`, MAIN world; not within 5 s of a click or Enter on the page: a link or a form), and a tab closed all the same opens
  `vacancy.html?id=…&decide=1`, which asks the same and holds itself (the background, `tabs.onRemoved`). The Hirify window holds its
  vacancy while it has no decision there (a view is none). The vacancy's page always has all the outcomes but "Позже".
- A vacancy has a `Phase` (how far it got: fits/unfit, draft, sent, talk, interview with its `rounds`) and at most one `Resolution`
  (how it ended; none = in progress; the user's decision, 2026-12-05): rejected (the company: letter or mark), and the user's own,
  with their time, one per vacancy (a new one replaces the old): notMine, duplicate, gone, offer, withdrawn (the last two once sent,
  on the vacancy's page). Interview rounds are counted (the user, 2026-12-07): the interviews of its timeline that took place (`lib/meetings.ts`: a letter says so,
  or its time passed; a last day does not count), at least one with the mark, at least the `interviewRounds` set by hand before. Both are kept in the folder's
  application.json (`outcome`, `interviewRounds`; `/sessions/:id/outcome`) when there is a folder and the companion answers
  (`lib/outcome.ts`), else in the browser by the vacancy's keys (`outcomes`, `interviewRounds` in `storage.local`, `lib/duplicates.ts`),
  moved to the folder by the dashboard once there is one (`moveToFolders`); the newer of the two counts. What the browser keeps of
  no folder (those, and Hirify's "Later" list) is on the disk too, `<root>\user-marks.json` (`lib/user-data.ts`, `/user-marks`,
  `companion/src/user-marks.ts`): every change and every sync sends the browser's copy, and the newer copy wins whole. The newest wins against the
  refusal too; an interview after it reopens it (but an offer), and a sending after notMine/duplicate/gone. The funnel (sent → answered → interview, an interview counted
  once held, then a step for each round) draws in colour how the vacancies ended at each step; the chips count the open ones by
  whose move it is (`turn`; the phase only of those only analysed), the others by resolution. The table has one column for it (its outcome, else whose move it is (`turn`: "Ждём меня" with a todo of the user's, "Ждём их" once sent), else its phase; under it what to do and the last
  event, only its date when it is what the first line says), and so have the top of the vacancy's page (its timeline has the steps
  and the outcome by date), the side panel's History and its earlier applications to the company (`lib/stage.ts`, `lib/vacancy-state.tsx`).
- `Todo` = what to do (only while unresolved): meeting (an interview the letters name is ahead: `nextMeeting`), reply (the last letter
  waits for the user's step, the model's `asks`; of letters judged before 2026-12-07 a person's, not a no-reply address; a later letter of the
  user or a later note ends it), draft, quiet (`QUIET_DAYS`), fits. Otherwise a sent one waits for the company (`waitingDays`):
  an interview ahead at a time puts the ball in the middle ("🗓 Собес <time>", `turn: 'meeting'`), and right after it, with nothing new
  since, the move is the company's (the user, 2026-12-07); `stepDetail` in `lib/stage.ts` says what the move is about, under the state on the vacancy's page and in the dashboard's row (the user's model,
  2026-12-07: events — sent, interview; outcomes; states — the user's move, waiting, only analysed). Numbers are filters too. Never "mark it as sent" (the user's decision, 2026-12-02):
  what proves it was sent marks it, below.
- An application counts as sent also when a refusal, an interview (a letter or a click on the mark), a receipt or the user's own letter says so: it is then
  marked as sent too (the user's decisions, 2026-12-02; `sentByProof` in `shared/marks.ts`, in every `updateApplication`, for the old ones at the
  start of each mail check, and in the browser's copy with waiting marks): with the earliest one's date and `appliedBy: 'letter'` or `'mark'`, until the user clicks the mark either way; taken away
  with its conversation or mark; nothing closed in Explorer or Word; never used as the time of sending (`isNear`). "Answered" never counts automatic receipts.
- Notes (`shared/notes.ts`, `/sessions/:id/notes`, on the page of every vacancy): `notes` in application.json. A note makes no folder: without
  one it is in `<root>\notes.json` under the analysis's id, and stays there (`notesOf` reads both; a change is made where the note is). A note's
  id is made in the page, so it is saved once. `/history` gives notes.json to the browser's copy. They are part of what to learn from.
- "Добавить отклик вручную" (`companion/src/manual.ts`, `/manual`): a vacancy folder as any other, without a resume. `manual` = its id
  (`manual-...`, made in the form, so it is added once). Without an analysis this id is in `sessionIds` and stands for one
  everywhere (page, marks, letters, notes), but is never a session: not priced, not in analysis-session.txt, not in ☰. An analysed vacancy without
  a folder gets its usual one; a later analysis joins by the address or the text. When there is such an application (address, text, or the same
  company and title) the user is asked: it is this one (then marked as sent, a time the user marked before stays; over a "sent" only the letters set, the form's date counts) or another one.
- Adding notes, letters and manual applications needs the companion. The page of a vacancy has "❌ Отказ" on top and the other marks in its timeline ("＋ Добавить событие", ✎, ✕).
- 🗑 in a row (the user's decision, 2026-12-02; `companion/src/remove.ts`, `/vacancy/delete`): the vacancy's folder and every analysis of it
  (the application's `sessionIds` and the row's `ids`) leave the lists, moved, never erased, to `<root>\deleted\<date time> <name>\` (the
  folder first: when Word holds it, nothing moves); the browser forgets them by the next sync. Gmail and Telegram are not touched.
  ✎ next to the position (rows with a folder): the application's `title` by hand (`/sessions/:id/title`); the folder's name stays.
- The vacancy's page edits it by hand (the user's decision, 2026-12-02; `companion/src/edit.ts`, `/sessions/:id/edit`, `EditVacancy.tsx`), only
  with a folder: company, title, position, `urls` (the main link is made again) and the description in vacancy.md (the head kept,
  `forgetSavedText`); and what it is linked to, each list whole: `emails` (`source: 'user'`, as certain as one in the text, offered for
  the draft; no-reply and service addresses refused; any can be unlinked, and is then kept in `emailsRemoved`, never added again from
  the text or letters until linked by hand: the user's decision), `telegram.contacts` (offered for the application in Telegram), `telegram.chats` (picked from the newest 100, `/telegram/chats`,
  reading only). The folder's name and the resume stay.
  When chats or contacts are linked, their latest 40 messages each go into the timeline by date, marked ✈ Telegram and the chat, as letters are ✉ Gmail (`TelegramThreads.tsx`, `/sessions/:id/telegram/messages`,
  `telegramThreads`: getChatHistory, never a "read" mark; a contact's private chat by searchPublicChat), read on opening, not saved yet.

## Earlier applications to the same company
The panel says when applications (status applied, except this vacancy's own) were sent to this company, and what each sent resume
changed against its template: `previous.sent`, `companion/src/cv-diff.ts`. The docx files are compared, never
`changes.md`: the user edits the copies in Word too. Everything from the "Position" paragraph on is left out (the
user's decision); renamed job titles are shown. The template's lines at the time of the copy are `master.json` in the
vacancy folder (written by `prepareCv`); older folders are compared with today's master, and the panel says so if it
was edited after the copy. A resume that cannot be compared gives its reason, never an error of the analysis.
Same company = `sameCompany` in `shared/company.ts`: the whole name without legal forms and "Group" at the end,
or the other's abbreviation in brackets (BCG); never a part of the name, never a name that may be no name (`UNSURE`,
a short list of words, not to be grown: when a match is not certain there must be none, the user's decision). When the
analysis does not name the company, the name in the vacancy's own application counts; the original posting's
analysis sets it there (never an aggregator's: an agency). Without the companion
(`link: 'offline'`): the same list from the last copy of `/history` and the waiting marks, without the resume changes.
Only the application shown as this vacancy's own is left out of the list; one sent for the same vacancy from another folder
is in it whatever its company (with the companion). When unsure, it stays (maybe of this same vacancy,
without the companion maybe twice): a sent application must never be shown nowhere (the user's decision).

## Original posting search
After each new analysis (setting `findSource`), right after the answer is shown and without waiting for the companion to save it (a repeat: only once the companion says it was not searched), `extension/lib/source.ts`: step 0 ATS host = already the
source (`shared/urls.ts` isAtsHost); step 1 LinkedIn external apply link (`extract.ts` applyUrl);
step 2 the company's ATS boards (`extension/lib/boards.ts`, no model, no companion): looked up in the vendored
company→board tables (`extension/public/ats-scrapers`, MIT, 9 ATS; a Workday board that refuses
the browser is asked by the companion's `/source/workday`, with curl, and skipped without it. The user's Chrome got 5 of
5 boards, a headless Chromium 1 of 5 (429): never judge Workday by a headless test), else slug
guesses on Greenhouse/Lever/Ashby/SmartRecruiters/Workable; competitors and API notes: docs/competitors.md; step 3 web search by Claude (a separate short prompt, not a
continued dialogue: other tools and schema would miss the cache; from the browser with an API key, else `runStructured(..., { web: true })`; setting
`sourceWebSearch`; its own model `sourceModel`, default claude-haiku-5-5, older web tool versions for Haiku). Every candidate is opened in a background tab and compared by text
(confident: similarity >= 0.8, or >= 0.5 with title overlap >= 0.5). Confirmed on the same site, or
this very page named by a board, or by the web search when it is on the company's own site (`isCompanySite`) =
already the source; otherwise a new tab opens with its own panel, which runs a
fresh analysis linked by `sourceOf` to the aggregator session: one application folder lists both and their addresses,
whichever page it was made from. `vacancyGroup` = the analyses joined by links and equal addresses, in any number of steps;
`applicationOf` is the only lookup of an analysis's folder, for the panel, its buttons and the vacancy's page: the one that
lists it, else has its address, lists one of its group, has its text, lists a copy of one of the group. (History rows
only use the lists in application.json.) Unconfirmed candidates are plain links, never linked (but a link Hirify gave for the vacancy, below its `byLink`). What a tab was opened from is in `storage.session` by its id (`openedFrom`), not in the panel's path (a click on
the icon sets that again), and counts only while the tab shows that posting. An analysis made since the tab was opened (`since`,
in the browser and in `/analyze`, `/repeat`) is a repeat (any earlier one too when the analysis it was found from was made from the
employer's own text, a Hirify original: `sameText`, the user's decisions, 2026-12-03: then that analysis is the repeat, looked up by its
address whatever the texts' similarity, since Hirify says they are one), and one on its way is joined, so opening the panel again pays nothing; ↻ has no `sourceOf`. Result
saved as `source.json` in the session and shown again on repeats. What is found in the browser waits in its own queue
(`searches` in IndexedDB): the paid web search as soon as the model answers (closing the panel does not lose it, and it
is not paid for twice), the result when the candidates are checked; `/sessions/:id/source` takes either, more than once.
The companion's `/source/candidates` pays once per analysis too (`searchOnce`, by the stable id: the search on
its way, else the saved `source-web.json`; the session is looked for again at the end, it may be saved meanwhile; one that ends
before its analysis is saved is not kept). When the companion is needed and off, nothing is saved: the next ↻ or panel searches again.

## Recorded application forms (to learn to fill them in; filling is not built yet)
Only while the panel is open (the user's decision) it records the forms in its tab: the questions, options and answers.
They belong to the vacancy (the user's decision): `<vacancy folder>\forms\<date_time>_<site>_<id>\`, one folder per form, where
`applicationOf` says. A form never makes a vacancy folder: until there is one (and without an analysis) it waits in
`<root>\forms\`, and `takeForms` moves it after everything that makes or joins a folder, and at the companion's start (a move can
fail while Windows has a file open). Once in a vacancy folder it stays there, with its first analysis. In it:
`form.json` (sessionId, company and title of the analysis;
each field with section, question, type, options, `attrs` to find it again, and `byUser`: changed by the user, otherwise
the site's own value), `form.md` (the same to read), `page-N.html` (the markup of each step without typed values: look here
first when a question came out wrong). Read all of them (`<root>\*\forms\*`, `<root>\forms\*`) when learning to fill forms in.
- `lib/forms.ts` (panel) puts `form-recorder.js` into every frame and holds a port to each (`webNavigation`: new frames); the ports
  close with the panel and the recorders stop. Never a content script in the manifest. `lib/form-recorder.ts` = events,
  `lib/form-scan.ts` = reading the fields by labels, roles and groups (a site's classes only when a widget shows its answer no
  other way), `shared/forms.ts` = merging. After changing the scan, check it on real forms (Ashby, Greenhouse, Recruitee,
  Rippling, Teamtailor), reading only: made-up pages hid most of its bugs.
- Nothing is sent before the user changes a field, or presses a button of a form the site filled in (2+ answers, no password in it). The page
  is read in the capture phase of a press, before "Next" takes the step away. Fields that are gone are earlier steps and stay; an
  answer the site cleared (a form reset after it was sent) and file names stay too. A reload or another canonical URL = a new record.
- Never recorded: passwords (also when shown), hidden fields, codes, bank cards, captchas, cookie banners, site search, anything in Gmail. On
  LinkedIn only dialogs (Easy Apply) and `/apply` pages. The log gets only the site and the analysis's id.
- The form belongs to the analysis shown when it began, also on another site (the job and its form often differ), but never to
  another LinkedIn job; without an analysis it is saved without one. It waits in `forms` in IndexedDB and goes to
  `/forms` after its analysis, the whole record each time. The panel lists what was recorded ("📝", ✎ = by the user).

## Letters in Gmail (the ✉ button, left of ↻)
Only on a click (the user's decision): on ✉, or on the icon over mail.google.com (`open` in App.tsx), or on ↻ there. Gmail is never analysed in the panel, not even a selected text (the user's decision; a letter offering a job is analysed in the Hirify window's queue, see Hirify): `run` also looks at the address of the
page it has read, before anything is sent (a tab still loading has its old address). Only with the companion. `companion/src/mail.ts`, types in `shared/mail.ts`. A check:
1. Lists every new letter of every folder but the trash (the Gmail connector in Claude shows neither it nor its letters), day by day:
   the search gives at most 50 threads, has no next page and no hours. Never search by words or senders. The first check starts a day
   before the oldest application; `<root>\mail\state.json` has the date of the last full check (the next one starts a day before
   it), the letters dealt with (nothing is paid for twice) and the questions with their letters. What failed is tried by the next check.
2. Letters of `DIGESTS` (lists of new jobs) are dropped by code; of the others Haiku sees only the sender and the subject and leaves out what is
   certainly not about work. Only the rest (and every linked thread) is read. jobs-noreply@linkedin.com is not a digest: it also answers applications.
3. Haiku (the provider of the settings, no tools, letters as data) names the application and each letter's kind: received, rejected,
   interview, other. Its choice is weighed by code (`weigh`, all the user's decisions). The company must be named: its whole name, or its first word when
   no vacancy of another company has that word (`ownWords`: "cambium", but not "global" or "siemens"; no list of words to keep), in the letters or
   their addresses; then the model's "sure" or the time is enough. Time (`isNear`): the thread began from 5 minutes before to 10 minutes after "sent" was clicked
   (5 of the first 7 letters came up to a minute before the click). 56 of 72 applications were sent within 10 minutes of another one, so
   time alone is only asked about. Of each new letter the model also says whether it waits for the user's step (`asks`) and the
   time of an interview it names (`meeting`: its time, or with `by` the last day of a recorded one; `held` when one took place),
   kept in `MailRef` (`cancelled`: a cancellation, of its time or of the one named last before it; `unsure`: not clear, the model's
   word or a held one with a later time, flagged ⚠ in the report, the vacancy's page and its row, cleared by ✎, ✕ or "✓ проверено":
   no more rules for the shapes of letters, the user's decision 2026-12-07); the vacancy's page puts these
   interviews into the timeline at their time, also ahead (`lib/meetings.ts`). Letters saved before these were asked are read once more
   by the next checks from their saved texts, never Gmail (`readOldFacts`, 30 applications a check). Without the company: a sure model, the position and the time together. The position alone is nothing,
   not even a question. Several applications to the company: the position tells them apart, else the time. Open questions are weighed again by
   each check. A kind counts only when its quote is in the letter. A thread once linked stays linked.
   Every e-mail address of a vacancy is saved as `emails` in its application.json (the user's decision; `mail-contacts.ts`): those in its text (the folder's
   vacancy.md and those of its analyses, `source: 'vacancy'`) by each check, those of its letters (from, to, copies, texts; `'letter'`) when they
   are saved; never one the user unlinked (`emailsRemoved`); such an address does not decide alone for any vacancy (the user is asked),
   unless the user linked it to that vacancy by hand. A letter from one, or the user's to one, is about that vacancy, and such a thread is read whatever its subject. (`choose`:)
   - one in the text decides without the model. Not when several vacancies have it (then it only counts as the company's name), nor when the
     letters name the position of another application to the company and not this one;
   - one only in letters is the company's or a recruiter's: also not when there are several applications to the company (then the position or
     the time), nor when the letters name another application's company; when the model chose another application, that one is weighed or the user asked.
   Not saved: no-reply and the like (`NOBODY`), and services that write for many companies (ATS, schedulers, job sites: `SERVICES`, `isAtsHost`): the
   address of BambooHR would link the letters of all its companies to one; but on myworkday.com the part before the @ is the company. Never the user's own address (from `authuser` in Gmail's links: of every one known, letters, vacancies' addresses, offers, kept as
   `mailbox` in state.json, `knownMailbox`, `ownOf`, also for the recipients of an application by e-mail, the user's decision 2026-12-07; until it is known the addresses in
   the list are not used) or a no-reply one. Every address is kept and compared in lower case (the user's decision, 2026-12-02; `addressKey`), and compared without the dots before the @: Gmail's list leaves them out. A no of the user is
   stronger. Pending questions are answered by it first. A thread left out before is read once more when an address fits (`revisited`), if it is in the
   days listed; after a new rule (raise `RULES`) all days are listed again.
4. Certain: the whole thread is saved to `<vacancy folder>\mail\*.md` and listed in `mail` of application.json (`MailRef`: thread, Gmail
   link, date, kind). Not certain: a question (yes / no) in the ✉ view, kept until it is answered or the rules decide it; nothing is written before the answer.
   An uncertain kind of a linked letter is `other` until then. A letter never makes a folder; "sent" it sets only as above (Dashboard).
5. Marks: `rejected` (`rejectedAt`, `rejectedChangedAt`) and `interview`, by the letter's date, so the user's later click wins; a yes always
   applies; the first date stays. History shows the letters and takes a mark back ("✓ Отказ" only then).
6. Only an automatic "received" letter that asks for nothing and is its whole thread (one that asks for a step, a link to click or a questionnaire, has `asks`: it stays, waits for the user, "👉 Ждём меня", a red ❗ wherever letters are listed (the ✉ report, History) and a toggle on the vacancy's page as other letters; the user's decision, 2026-12-08), and a refusal (that letter only; 2026-12-02, also
   those saved before; and Hirify's refusals of applications that are no vacancy here, see Hirify), go to the trash in Gmail, once the text is in the folder (the user's decisions; `toTrash`). Never a letter of the user;
   no other letter is ever moved. `trash: 'wanted'` is tried again by each check.
   Every letter about work gets the user's label «B Work» (`labelWork`, before the trash; letter by letter: Gmail refuses `label_thread` for many
   threads, "The caller does not have permission", never `label_message`; made when missing, its id in `workLabel` of state.json;
   its sub-labels are the user's, of former employers): each linked or asked about (`settle`), and one the model calls `work` without an application
   (a recruiter's offer). `toLabel` in state.json is tried again by each check; the letters linked before got it once (`labeledOld`).
   The report lists the letters moved to the trash and those labelled (`trashedLetters`, `labeledLetters`), the vacancies marked "sent" by the
   letters (`sentMarked`) and the addresses newly saved to them (`newEmails`): both are set in every write, so they are found by comparing the
   applications before and after the check (`changesSince`; an answer to a question adds its own, `addReported`).
   The day searches have no `in:`, so they already list archived letters under any label.
   Vacancies in the ✉ view open their page in a window of its own (`ApplicationLink`; `application` = `shownSession`).
   While a check goes on the panel asks `/mail/progress` every second (in the companion's memory; `share` is a guess). Analyses show their
   step and the time (`LoadingStep`), no share: how long Claude takes is not known. Both use `Progress.tsx`.
7. Audit (the dashboard's «🔍 Аудит», `#audit`, `entrypoints/dashboard/Audit.tsx`, `/audit`, `companion/src/mail-audit.ts`): every
   call that changes Gmail (`trash_message`, `label_message`, `create_label`, `create_draft`, `send_message`), done or failed, and one the model made with
   an input nobody asked for (`unasked`: it may have changed Gmail all the same; the user's decision, 2026-12-02), is a line of the shared journal `<root>\audit.jsonl`
   (`companion/src/audit.ts`: `audit(root, channel, …)`, only appended to; `channel` gmail or telegram (see Telegram); the older Gmail lines stay in
   `<root>\mail\audit.jsonl`, read first, never written); what was done before it is restored from the trash times in application.json and the last report's labels (↺).
   Tabs: the changes in Gmail and the sendings in Telegram (with what waits for the next check), the linked letters, the vacancies' addresses, the unlinked letters and the no's.
8. The report of a check (`MailReport`) says what was done. The last one that did something is kept in `state.json` with the answers given
   since, and shown as `previous` when there was nothing to do (or the panel was closed during that check).
Hirify's bot in Telegram (the user's decision, 2026-12-05): each check also reads its messages that name no vacancy (`hirifyNotices`,
read or not; the first time since the first application, then from a day before its own last full reading, `telegramUntil`; reading only) as letters of their own threads (`telegramLetter`, ids `tg-<message>`, url
t.me/hirifyme_bot, links in the text): judged, linked (a refusal's button names hirify.me/applications/<id>: `hirifyOf`), asked about and
marked as any letter, saved to the folder, but never trashed or labelled in Gmail (`inTelegram`); one linked to nothing is not linked by hand. A message that links to hirify.me/applications/ is such news, never a vacancy of the queue.
No letter is dealt with twice: `seen`; a check on its way is joined (`once`); a letter in application.json is never saved or marked
again, even when `state.json` is lost (its text, entry and mark are one write, after its question is saved); the applications are
read again right before they are changed (a question can be answered during a check); a thread is linked to one vacancy; a no holds for
that thread and vacancy (`refused`); only `trash: 'wanted'` is moved, so one taken back from the trash stays. A linked or asked-about thread is
read whole again when it gets a new letter, as context. What failed before it was saved is read (and paid for) again.
A letter left out or linked to nothing is not looked at again when its vacancy's folder is made later, until its thread gets a new one or an address fits.
By hand (the vacancy's page, `companion/src/mail-link.ts`; the user's choice is certain, also after a no): `/mail/search` = one Gmail search (its language; 25
threads, about 7 s, $0.001; the list has no dates: they come from the thread's id, undocumented, only shown) and the saved letters with all the words (they may be
in the trash). `/mail/link` reads the thread and judges only the kinds, then goes on as a check (`settle`: questions, marks, receipts to the trash); when it cannot be
read or judged, nothing is saved. A thread of another vacancy is moved without Gmail. `/mail/unlink` takes the whole thread away and is a no for that
vacancy: with the mark it set (not one clicked since; another letter that says the same sets it again) and the addresses only it had, or they would link
more letters there. Nothing is deleted: its texts go to `<root>\mail\unlinked`, its entries to `unlinked` in state.json, and linking it again brings them back, also without Gmail.
`companion/src/gmail.ts`: `claude -p` makes exactly the calls it is given. Data come only from the tool results in its output, never from
its words (without the tool it makes up calls and results); a long result is whole only in `tool_use_result`. One tool per run through
an agent's `tools`: `--tools` does not limit connectors, and their hundreds of tools also cost $0.4 a call. Reading and the trash are
never in one run. `--setting-sources user` is needed (without it, or with `--strict-mcp-config`, there are no connectors), with the user's hooks off.
Checked 2026-12-01 on a week of the real mailbox: 123 letters, 130 s, $0.05; again: 31 s, $0.01. To try changes, run `checkMail` with a copy of
the `application.json` files and a `gmail` that refuses `trash_message`. /mail/* errors are not in the journal in words (they can quote letters).

## Resume tailoring (v2)
On the q8 link click (`companion/src/cv.ts`), a fresh copy of the master resume is edited as Word
tracked changes (author JobPanic, `companion/src/docx-xml.ts`, pure XML edits, tested):
the title line "Name | Role" gets the clean position (`vacancy.position` from the model, fallback
`cleanPositionTitle`); the "Position" section (bold paragraph at 20 pt + plain text, appended at
the end) gets text B when step A found >= `positionMinKeywords` (setting, default 15), otherwise an
old section is deleted; the summary gets an industry clause (crypto, pharma, banking: only when its question is yes with
confidence >= 50% — q6 pharma; q7 is asked as two questions, q7_crypto and q7_banking, crypto winning;
the panel shows them as one line 7; `summaryIndustry` in cv.ts) inserted right after an anchor, as one pinpoint insertion — anchors and clauses
in `rules/cv-tailoring.json`. When question 4 (AI) is yes, `aiTitleSuffixes` are appended to the 1st and 2nd job
titles (Heading2 paragraphs after the "Experience" heading — by structure, never by title text),
formatted by `aiTitleSuffixFormat` (not bold, 10 pt) on top of the title run's own formatting.
For the templates in `renameTitles` (standard: 2) the same first job titles are renamed to the vacancy's
position (as in the header), "Senior " in front unless the name has its level (Senior, Sr, Principal,
Staff, Head, or a Lead that starts the name or stands before "… Manager"/"… Coordinator"); "/" alternatives (`splitAlternatives`): next to Project or Program, Product and any other alternative are dropped, Project and Program split between the 1st and 2nd title, "Product/X" -> Product; a group with a role word ("Manager/Product") is not split;
only names with Manager, Coordinator (counts as Manager) or Lead — otherwise the titles stay
and the panel says so under line 8 (`titleEditsFor` in cv.ts). Suffix first, then the rename, so the
two insertions never nest.
Tracked changes must stay minimal: only the changed characters/words.
`changes.md` in the vacancy folder says what changed and why. An existing copy is not touched again, except one built from an older analysis and not yet accepted or
sent (`cvSessionId` in application.json): a re-analysis rebuilds it on the next q8 click (not the source tab's own analysis, `sourceOf`):
the old copy, its changes.md and vacancy.md move to `old\`, position and master are decided again from
the new analysis, vacancy.md is replaced. Rejecting all changes must give back the master exactly.
The small red "⇄PMO" / "⇄PM" right before the answer in line 8, always on its line (`template` in `/sessions/:id/cv`; not shown once the application is sent, and refused then)
does what the q8 link does, from the other template. The choice is `chosenTemplate` in application.json: it wins over q8, also
of a newer analysis, until switched again; the answer in line 8 and the report stay the model's. An existing copy, accepted too, moves to `old\` with its
changes.md; the new one is built from the same analysis (`cvSessionId`), with the same position and vacancy.md, unless the panel's is newer.
Word is driven via COM from Windows PowerShell (`companion/src/word.ts`, scripts written to
`%TEMP%\jobpanic`): `open-review.ps1` opens the copy with All Markup, the vertical Revisions pane and
the Review tab (UI Automation, id `TabReviewWord`; never by keys: Alt+R does nothing with the Russian keyboard) and the English keyboard (both best effort); `accept-all.ps1` = Accept All Changes and Stop Tracking + save
(panel button "Принять все правки" under line 8, next to "📨 Отклик отправлен"; it turns green with ✅ when done; then Explorer opens the folder with the resume selected and its path goes to the clipboard, for the application form). After accepting and saving in Word no "JobPanic" trace is left
in the file (verified: no people.xml, core.xml author/lastModifiedBy stay the user's). Never add a
customUI part to the copy: Word keeps it on save, and it would be a trace.

## Rules for the report
Format is fixed by the user: `N. <question> **Да**/**Нет** — NN%: justification`, only the answer bold
(in English: English wording and **Yes**/**No**).
In the panel every line is a `<details>` with the justification, collapsed unless confidence < 70%.
When the vacancy is not mine at all (q1 Нет), the red banner «Вакансия совсем не моя» is an open `<details>`
with q1's justification under it.
In the copied report filters 1-3 show the justification on Нет, questions 4-8 on Да (with quotes).
q8 "PM or PMO?" answers **PM**/**PMO** and links to the master resume: the click creates
`<root>\<Company> (<Position>) YYYY-MM-DD HHmm\` with a copy of it, `vacancy.md`, `analysis-session.txt`, and opens it
in Word (never overwrites). q9 red flags: shown only when a filter failed. q10 unique fit: shown only
when the role is mine and the model found something beyond q4-q7. No "Шаблон:" line on top. Text B starts with
"The company is looking for a", plain text, no dashes, quotes, brackets, links. Keywords come only from
role and requirement sections, never from perks, hiring process, culture or about-us sections.

## Telegram (plan: `~/.claude/plans/jobpanic-telegram.md`; the user's decisions, 2026-12-02)
Only official code or our own: Telegram's TDLib, built from its sources at a pinned commit (`companion/tg-bridge/build.sh`,
into `~/.local/lib/jobpanic/`), and our `companion/tg-bridge/tg-bridge.c`: JSON lines in and out, and the allowlist of
TDLib requests (login, reading, `sendMessage` with `inputMessageDocument` only). Never a third-party Telegram library or
wrapper, never the Bot API: the recruiter must see the user, not a bot (no Premium either). Never `openChat`, and
`viewMessages` (a "read" mark) only in the chat of Hirify's bot, in one shape, checked by the bridge itself (the Hirify queue, below). The companion (`companion/src/telegram.ts`, the only user of the bridge; it writes each
request as `{"@type", "@extra", ...}` in that order) starts it for a login or a job and closes it after 5 minutes idle.
The session (`~/.local/share/jobpanic/tdlib`) and api_id/api_hash (`~/.config/jobpanic/telegram.json`) never go to the browser.
Login in the settings (`lib/TelegramSettings.tsx`, `/telegram/status|login|logout`).
The one write (`companion/src/telegram-send.ts`, `/sessions/:id/telegram/send`): after "Принять все правки", "✈ Send in
Telegram" (`lib/TelegramSend.tsx`) sends ONE message, the resume file with the caption of `rules/telegram-message.json`
(by `vacancy.language`; `{position}` = the application's title (the user may have corrected it), else the analysis's, a link to the main link), to each ticked contact once
(`telegram.sent` in application.json; one Telegram did not confirm is `unconfirmed`, not ticked by itself, sent again only on
the user's tick), from the user's account, never to a channel (refused by the companion too); one that went out marks the
application sent (as its button). Only private chats are ticked at first.
Contacts come from the analysis (`contacts`, step C in `rules/ats-text.md`: `apply` or `other`) and count only when in the
folder's vacancy.md, or are linked by hand on the vacancy's page (`telegram.contacts`); invite links are none.
Linked by themselves (the user's decision, 2026-12-02; `autoTelegram`): only a contact to apply to (`apply`) in the text of one of the
vacancy's analyses that is in the folder's vacancy.md, and one Hirify gave (`hirify.json`); all others only by hand. They are offered for
sending and their messages shown like those linked by hand; one unlinked on the page is kept in `telegram.removed`, never linked or offered again. Every sending, done, failed or refused, is an audit line (channel telegram).
E-mail: next to it, "✉ Draft in Gmail" makes ONE Gmail DRAFT, and "📨 Send" (the user's decision, 2026-12-04: the text is shown, so the
user can judge it) sends that letter at once (`send_message`, `/sessions/:id/email/send`; audited as `send`, channel gmail; it marks the
application sent, as Telegram's does; an address gets it once, refused after). Before either, and before Telegram's, once their checks passed, the resume open in Word is saved and closed (`saveAndClose`).
The draft (`companion/src/mail-draft.ts`, `/sessions/:id/email/draft`, connector tool `create_draft` alone in its run), to the ticked
addresses (the letter sent the same way, its tool `send_message`) of the analysis's `contacts` that are written whole in the folder's vacancy.md, and those linked by hand (never one unlinked, `emailsRemoved`) (`apply` ticked at first): the resume
attached by a file reference (`sha256:<hash>:<path>`, filled in by Claude Code: its bytes never pass through the model; only a file in
claude -p's own folder is attached, so a copy goes there for the call), the
text of `rules/email-message.json` by `vacancy.language` (the title as in the caption; a letter offering the job is answered in its thread, `rules/email-reply.json`, see Hirify), the user's signature. One draft is asked for, so
every `create_draft` call of the run is it (the user's decision: the model retypes the text): the one that made it is journaled with the
recipients it really used (to, cc, bcc), any other as unasked. Listed as `emailDrafts` in application.json
(a letter sent with `sent: true`); audited (channel gmail, action draft or send, done or failed or refused). A draft marks nothing: the
letter the user sends from it is found by the mail check.
Chats are linked by hand and their latest messages shown on the vacancy's page (Dashboard section). Next (the plan): saving them to the folder.
