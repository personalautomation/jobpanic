# JobPanic

Chrome extension that analyses a job vacancy for one candidate (Lisbon, Portugal) and later (v2)
will build the tailored resume and track applications. The plan with all decisions:
`~/.claude/plans/pasted-content-id-0975-swirling-wadler-of-21ec6e31-3d3b-4cc4-a418-1f81a9444362.md`.

## Privacy (published: PRIVACY.md, README, the options page, the manifest's description)
JobPanic collects nothing and has no servers: data stays on the user's computer, and leaves it only for services the user set up
(Claude, public ATS job lists, LinkedIn's public job pages, Hirify, the employers' pages, Gmail through Claude or, with an API key, the user's own Google login, Telegram through our own bridge). Whoever adds a new outside service or permission updates PRIVACY.md.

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
  (`lib/extract.ts`), gets the analysis (see "Working without the companion"), renders it. Settings page: `entrypoints/options`; its form (`lib/SettingsForm.tsx`: tabs, a "?" hint at each field; the configuration's editor in `lib/ConfigEditor.tsx`; the first-run wizard is its `#wizard`, opened on install; guide `docs/quick-start.md`) is also the dashboard's page ⚙ (`#settings`).
- `companion/` Node (Hono, run with plain `node`, type stripping) on `127.0.0.1:7878`, systemd user
  service `jobpanic-companion`. Builds the prompt, calls Claude (`claude -p` on the subscription or the
  Anthropic API), saves the session, opens follow-up chats (`src/launch.ts`). `src/server.ts` is the app's setup (middleware,
  `/health`, `/problems`, `/perf`, start); the routes are in `src/routes/*.ts` by group, their shared helpers in `src/routes/common.ts`.
- `android/` the phone's own app (Kotlin; docs/android.md), built by `android/build.sh`.
- `shared/` what the companion and the extension must do the same way: `config.ts` (the user's configuration: profile,
  questions, master resumes, Gmail label, answers for forms; `default-config.ts` the first one), `analysis.ts` (JSON schema, question wording,
  post-processing, report format), `company.ts` (same company), `prompt.ts`, `api.ts` (the API request and reading its answer; each side sends it with
  its own SDK client), `price.ts`, `match.ts` (repeats), `hirify.ts` (the Hirify queue's state), `handoff.ts`, `source.ts` (web search prompt), `once.ts` (a paid call on its way is joined; `oneByOne`: a queue, one job after another), `url-id.ts` (the vacancy's id and «Неверно»: the model proposes a rule for a site, `urlRules` of the configuration).
- The user's configuration (`docs/config.md`): `<root>\config\jobpanic.json`, edited in the browser, cached there, the newer
  copy wins (`/config` with each sync). Everything about the one candidate is there: the profile, the fit rules, each
  question's rule, short name and wording, the master resumes (PM/Dir), the Gmail label, the time zone. The code reads the
  one in effect with `config()`; the companion writes the first one from what was in effect (`firstConfig`).
- `docs/wiki/` the GitHub wiki's pages (Install EN/RU; with `docs/quick-start.md`), copied by `.github/workflows/wiki.yml`; a tag `v*` makes a release (`release.yml`). An install step or a user-visible label that changes updates them.
- `rules/*.md` the generic prompt (`questions.md` has the places of the configuration's questions, `{{filters}}`…). The companion reads them from disk on every request; the extension has its own copy (below).
  `rules/X.local.md` (or `.json`) is the user's own copy and wins over `rules/X.md` (`localRuleName` in shared/prompt.ts, used by `ruleFile` in config.ts and the built-in rules in engine.ts):
  the published files are an example (`profile.md` is made up), the `.local` ones stay out of git. Improve the rule in effect: the `.local` one when there is one.

## Features: each in its own document (read it before changing that part, and keep it in step)
The details of each part, with the user's decisions, are in `docs/`. Before changing a part, read its document; a change
that makes it say other than the code does updates it in the same commit, as this file. Reviews read the documents of the parts the change touches.
- `docs/config.md` — The user's configuration (for other users): its shape, where it lives, the phases (settings screens, wizard, install options, wiki). Code: shared/config.ts, default-config.ts, companion/src/user-config.ts, extension/lib/user-config.ts; moving the extension: extension/lib/transfer.ts, companion/src/transfer.ts.
- `docs/updates.md` — A new build of the extension: waiting beside the running one, «⟳ Обновить», by itself, the pages brought back. Code: extension/lib/update.ts, BuildBadge.tsx, scripts/copy-win.sh, companion/src/extension-update.ts.
- `docs/storage.md` — Where the companion keeps its data: the SQLite database (what is in it, what stays in files), its copy in Documents, the analyses synced at each start. Code: companion/src/store.ts, vitest.setup.ts, companion/scripts/export.ts.
- `docs/vacancies.md` — Same vacancy, repeats, vacancy folders, the main link, status, History (☰). Code: shared/urls.ts, shared/match.ts, companion/src/applications.ts, main-url.ts, cost.ts, extension History.
- `docs/linkedin-list.md` — LinkedIn's job search analysed ahead: the cards' scores, where the descriptions come from, `ahead` in the browser. Code: extension/lib/linkedin-list.ts, entrypoints/sidepanel/ListAhead.tsx, engine.ts (`ahead`, `scores`), store.ts (`shownNow`), companion/src/pages.ts (its pages kept in `~/.cache/jobpanic/linkedin`: look there first when it reads a page wrong).
- `docs/hirify.md` — Hirify: the API, the original, the queue window, letters offering a job, applications sent there. Code: extension/lib/hirify*.ts, HirifyOriginal.tsx, original-job.ts, entrypoints/hirify, shared/hirify.ts, companion/src/telegram.ts (queue), hirify-prepare.ts, hirify-vacancy.ts and prompt-print.ts (the queue prepared ahead), saved-settings.ts.
- `docs/dashboard.md` — Dashboard, the vacancy's page, outcomes, phase and todo, notes, manual applications, deletion, editing by hand. Code: extension/lib/dashboard.ts, decision.ts, stage.ts, outcome.ts, entrypoints/dashboard, entrypoints/vacancy, companion/src/manual.ts, remove.ts, edit.ts, join.ts.
- `docs/earlier-applications.md` — Earlier applications to the same company, resume differences. Code: companion/src/cv-diff.ts, shared/company.ts.
- `docs/original-posting.md` — Search for the original posting (ATS, boards, web search). Code: extension/lib/source.ts, boards.ts, original-job.ts.
- `docs/forms.md` — Recorded application forms; forms prepared ahead (score > 50) and filled in. Code: extension/lib/forms.ts, form-recorder.ts, form-scan.ts, form-prep.ts, form-apply.ts, form-fill.ts, form-offer.ts, form-letter.ts, entrypoints/form-prep.ts, shared/forms.ts, shared/form-prep.ts.
- `docs/mail.md` — Letters in Gmail: the check, matching letters to vacancies, marks, trash and labels, the audit, linking by hand. Code: companion/src/mail*.ts, gmail.ts (by the subscription), gmail-api.ts and gmail-auth.ts (with an API key), audit.ts, shared/mail*.ts, entrypoints/dashboard/Audit.tsx.
- `docs/resume.md` — Resume tailoring in Word (tracked changes, templates, accept all), a new application to a vacancy sent before, and the cover letter beside it. Code: companion/src/again.ts, companion/src/cover-letter.ts, extension/lib/CoverLetter.tsx, companion/src/cv.ts, docx-xml.ts, word.ts, pdf-follow.ts, rules/cv-tailoring.json.
- `docs/mobile.md` — The phone: the extension's pages built as a website (`extension/web/`, `ON_PHONE`), served by the companion at `/app/` through `tailscale serve`, the share target, what the phone does instead of Word, forms and Claude for Windows. Code: extension/web/*, lib/platform.ts, lib/CvUpload.tsx, companion/src/phone.ts, onedrive.ts.
- `docs/android.md` — The phone's own app: the icon checking Tailscale and the laptop, ✍ filling forms in Chrome through accessibility, the form link through it; the WebView planned. Code: android/ (build.sh), companion/src/phone.ts (`/app/jobpanic.apk`, `/android/dump`), FormsLine.tsx `formLink`.
- `docs/telegram.md` — Telegram: the bridge, login, sending the resume, the e-mail draft and sending, the message to a LinkedIn post's author. Code: companion/tg-bridge, companion/src/telegram*.ts, mail-draft.ts, extension/lib/TelegramSend.tsx.

## Interface language: two versions, always (Russian and English)
Setting `uiLanguage` (ru default / en) on the options page. Every user-facing string must exist in both
languages: write it as `tr('русский', 'English')` from `shared/i18n.ts` (both texts side by side, never one
alone), dates via `locale()`, quotes via `q()`. This covers the side panel, the options page, companion
messages and errors (the extension sends `x-jobpanic-lang` on every request; the companion keeps it per
request in AsyncLocalStorage), the report, `changes.md`, and the model's justifications (`buildPromptFrom(rules, page, lang)`
sets the output language; rules say "in the output language"). The copied report is rendered in the panel
in the current language. A cached repeat keeps the language it was analysed in. Not translated: session
files for follow-up chats (CLAUDE.md, launch prompts), the vacancy texts (`vacancy_text`, `session_text`: their
«## Описание» heading is what `vacancy-match.ts` splits on), folder names, the manifest, rules/*.md.

## Working without the companion (the user's decision, 2026-12-01)
The goal: as much as possible works with Ubuntu off; no Windows companion for now. With provider `api` and a key the
analysis never waits for the companion. `extension/lib/engine.ts` runs in the background worker (closing the panel
must not lose a paid answer); the panel talks to it through `lib/engine-client.ts`; its memory is IndexedDB (`lib/store.ts`).
1. Repeat (every provider): found in the browser's memory by URL or text, shown at once (`link: 'waiting'`); `/repeat`
   (never calls the model) adds status, folder, source. A match by the key alone, its text another (not on LinkedIn, Gmail, Hirify or a shared ATS), is no repeat: the page is analysed, and when the two models' titles are of another role (a collision of ids) the model reads the old record's address and text for a rule for the pages to come, and the new analysis is saved apart, its address kept but joining nothing (`shared/collision.ts`, docs/vacancies.md); the same role joins the record. Deleted from the log = forgotten and analysed again (its folder deleted by hand: forgotten at the companion's next start, `syncSessions`, unless the sessions folder is not the database's own: docs/storage.md). Every answer
   carries its `clientId`, so one analysis has one key before and after it gets a session id.
2. Otherwise the API is called from the browser (streaming, so that Chrome keeps the worker). 401/403 = the call
   (the web search too) is left to the companion; when it is off, the API's reason is shown. The subscription (`claude -p`) always needs the companion.
3. The answer is shown, remembered and queued (outbox) in one transaction. `/handoff` saves it as a normal session,
   processed again from the raw message; `clientId` in its meta makes a repeated sending save it once, and a
   `sourceOf` that is a clientId becomes the session id. Queue: sent after each analysis, on a repeat, when a panel
   opens and when Chrome starts; an analysis waits for the one named in its `sourceOf`. The rules used are in the
   session's `rules-snapshot`. The companion writes the analysis's meta and text into its database last, in one transaction
   (`session_doc`, docs/storage.md): an analysis without that row is not a session. When the
   browser cannot store an answer, the panel keeps it and says so (`link: 'unsaved'`).
4. Sync in the background (Chrome start, panel open, after an analysis): `/rules` and `/memory` (missing analyses,
   ids of all, short selections too). The first analysis after a rules edit may use the old rules: accepted. Before the first sync the
   rules are the ones built in, and an old vacancy may be analysed again.
5. History (☰): the browser's copy at once (`/history` = rows + every application), then the companion's list; queued
   analyses are added to it. Without the companion a status is shown only with the date of that copy,
   and for a vacancy without an application only when a waiting "sent" mark will make its folder.
6. Marks ("Application sent", "Interview", "Rejected"; `shared/marks.ts`): with the companion a click goes to it directly; without
   it (or before it has the analysis) the mark waits with the time of the click, and `/marks` applies it unless a later
   change is there (`appliedChangedAt`, `interviewChangedAt` in the application, docs/storage.md); a direct click always applies.
   `/marks` never closes anything in Word or Explorer. While marks wait, clicks in History join the queue, sent at once.
   Waiting "sent" marks go before the next analysis (its answer names the applications sent); the applications
   changed by marks (the answer of `/marks`) or by a direct click go into the browser's copy at once (`putApplications`).
   Marks, chats and searches are sent after the analysis they belong to (the outbox is read after them), so an id the
   companion does not know was deleted: a mark goes to the application that lists it, otherwise all are settled (an
   interview mark without a folder too, with a warning in the journal). A missing sessions folder is 503, never a
   deletion. The analyses known are the database's rows (`findSession`), so an id not there is a deleted one.
   Each waiting mark counts for its whole vacancy, under any id of its analyses (`vacancyState`).
7. Chat in a new tab (`entrypoints/chat`, `shared/chat.ts`, API key only): the API keeps no conversation, so every
   question sends the analysis's own system, user message and answer (thinking blocks included, unchanged), then the
   turns so far, append-only. A 400 with thinking blocks is tried once without them, and the chat stays without them if
   that works. claude -p analyses start from the report. The prompts come from the analysis itself or `/contexts`
   (kept in IndexedDB under the stable id = clientId, else the session id; an analysis unknown to the browser is synced first; an error there is logged and shown, with the turns in the browser). The turns are saved to the session as
   `chat.json` (its cost counts in the history) and `chat.md`. The chat cannot change rules, only propose: read
   `chat.md` with `feedback.md` when improving the prompts. "Continue in Claude" stays for changing files.
Until the companion has answered (`link` is not `ok`) the panel offers only the chat and, when it is off, the sent mark.
A companion that is off may be only starting, so a page says so only after 30 s (the user's request, 2026-12-14): `request` in a page first
asks `/health` each second (`companionUp`) and sends the request itself once; the background, and what has the browser's copy or a queue to
go on with (marks, the vacancy's page, saving settings, Hirify's contacts), does not wait (`wait` false). The pages shown from the browser's copy go on asking and
update by themselves when it answers (`lib/companion-back.ts`; the panel: `whenUp` in App.tsx).
Resume, Word, Explorer, Gmail, the chat in Claude, the subscription and Workday boards that refuse the browser need the companion.
When changing the stores in `lib/store.ts`, raise the IndexedDB version and keep the old data (tested).

## Problem log (read it first when the user reports an error)
`<root>\logs\problems.json` (root: `C:\Users\<user>\Downloads\JobPanic` by default, the user's `C:\Users\<user>\OneDrive\JobPanic`; from WSL `/mnt/c/Users/<user>/OneDrive/JobPanic/logs/`): every problem of
the extension with its build, place, action, error, HTTP status, session id, stack and count, plus the companion's
commit and start time (also in `/health`: a forgotten restart shows). `extension/lib/problems.ts`: every page writes to
`storage.local` by itself (the background may be the broken part; Web Locks keep two pages apart), the background sends
new and changed entries with the queue and on every change (by a counter, `n`: the clock can go back). One entry = same
place, build, action, error, status and session. Report errors with `logProblem('fixed words', e)`, never `console.warn`.
An error is logged once, where it happened (`logged`: the page only shows the background's). `expected: true` (companion
off, old background, a guard such as "open a job page") stays out of Chrome's error list. A refused connection is not
logged by the background; an answer of the companion that is late (15 s there) or unreadable still counts as "off" but
is a problem, except for `/problems` and `/perf`, the logs' own. Never private data in it: no key, vacancy, prompt, answer or chat,
of a page only its host (`shared/problems.ts`). An error whose text quotes the page or the model needs `withLog`; without
an HTTP status, one that mentions JSON is hidden by itself, whatever its name, as is the text of an error event in the API's stream (the
Anthropic SDK rewraps errors; create its client only with `claude()` in `engine.ts`, which turns off its console output).
A companion error is logged by route pattern (`/sessions/:id/source`), status and session id. Its cause: of `/analyze`
in that session's `error.txt` (when the session itself could not be saved, its kind is in the journal: `Error EACCES
mkdir`); of `/source/candidates` nowhere (it can quote the model); of every other route in the
companion's journal (`npm run service:logs` or `journalctl --user -u jobpanic-companion`), where every error answer
is one line with the route, the status and the cause, except for those two and the routes that read letters or notes
(`QUOTING_ROUTES` in server.ts: `/url-id`, `/history`, `/hirify/item`, `/sessions/:id/vacancy`, `/sessions/:id/notes`, `/sessions/:id/edit`, `/sessions/:id/telegram/messages`, `/sessions/:id/telegram/with`, `/sessions/:id/email/with`, `/sessions/:id/hirify/cover`, `/sessions/:id/cover`, `/forms/answer`, `/audit`, `/mail/*`): of them only its kind (`Error EACCES`). "🐞 Скопировать для
Claude" next to an error (every error banner is `ErrorBanner` of lib/CopyForClaude.tsx; a short error text beside a button has none, the user's decision, 2026-12-09) copies the versions, the settings without the key and the latest entries. The build is not
minified, so stacks have function names. In tests against a separate companion set `rootDir` in the extension's
settings too: its default is the user's real folder; `JOBPANIC_DB` (its own database: docs/storage.md), and a `HOME` of its own: its own logs go to the root in
`~/.config/jobpanic/settings.json`, which every extension that syncs with it overwrites (a new Chrome profile asks port 7878 first, before any setting).

An entry has a `trail`: the last 15 pieces of work before it and what was still running (from the log of times). Crashes: a page that breaks
while drawing says so instead of going empty (`lib/PageGuard.tsx`, "page not drawn", with the components); long work of the background cut off when Chrome stops
the worker ("the background was stopped during: analyze", `lib/unfinished.ts`); the companion's own ("the companion crashed" / "was killed", with the
routes at work and the memory: `companion/src/crash.ts`, its last state in `running.json` beside the database; a stop of Ubuntu is no crash).

## Log of times (read it first when the user says something is slow)
`<root>\logs\perf.jsonl` (full at 10 MB: `perf.old.jsonl`), one entry a line, `shared/perf.ts` says the kinds; the summary: `cd companion && npm run perf` (`-- <days> <kind>`).
Start from `wait` (what the user saw loading, `useWaited`), then what was at work at that time: `ask` → `op` → `request` (its `parts`: `start` waiting for the
companion, `companion` its own time) → `route` (its slow steps: Claude, PowerShell, Gmail, Telegram), `queue`, `freeze`. The extension keeps its entries in `storage.local` and
sends them with the queue; the companion writes its own once a minute, so the last minute may be missing. New slow work gets `timed(…)` (`extension/lib/perf.ts`, `companion/src/perf.ts`); names are fixed words, routes or sites, never private data.

## Companion access
Only our extension may call the companion: the id of the manifest's `key` (`khbiflcjmbkdflllnfkcompiepmgipbo`, docs/config.md)
and the ids listed in `~/.config/jobpanic/allowed-origins.json` (or only those of `JOBPANIC_EXTENSION_IDS`); requests without an
Origin (curl, local tools) are allowed, web pages and other extensions get 403.
Through Tailscale (the phone, docs/mobile.md) only the pinned login (`~/.config/jobpanic/phone.json`) from the app's address.

## Session logs (use them to improve the prompts)
`<root>\sessions\<date_time>_<company>_<title>\` (the user's: `/mnt/c/Users/<user>/OneDrive/JobPanic/sessions/`), one folder per analysis: `prompt-system.md`,
`prompt-user.md`, `page.html` (the page as captured, scripts dropped — look here first when the text came out wrong), `response.json`, `result.json`, `report.md`, `timings.json` (every step of the request in the companion), `rules-snapshot/` (with `config.json`, the configuration then),
`feedback.md` (written during follow-up chats: what was wrong and which rule changed), `CLAUDE.md`
(instructions for the follow-up chat). The vacancy's text is `prompt-user.md` (as sent to the model) and, as captured, in the
companion's database (`session_text`: `cd companion && npm run export -- text <session id>`).
The analysis's state is in the database too (`session_doc`, `npm run export`'s `sessions`): its meta (with `effort`; `durationMs` is the model call only;
`prompt` its fingerprint, `ahead` made for the Hirify queue or a card of LinkedIn's job search), `shown.json` (when one made ahead was shown to the user), the original posting found
(`source.json`, `source-web.json`), Hirify's reveal (`hirify.json`). Follow-up chats run, with the provider `api`, in Claude Code in the terminal with the user's key (`launch.ts`), else in Claude for Windows (the `claude://code/new?folder=C:\...` link; it ignores
`\\wsl.localhost` folders; no `q=` prompt, since a prompt makes Desktop ask "Trust this workspace?" every time:
the folder's `CLAUDE.md`, rewritten from the template on each click, says what to read first and where earlier chats are;
opened through PowerShell `Process.Start`, not explorer.exe). Their transcripts: `/mnt/c/Users/<user>/.claude/projects/C--Users-<user>-OneDrive-JobPanic-sessions-<folder name (before 2026-12-18: -Downloads-) with non-alphanumerics as ->/*.jsonl`
(terminal follow-ups: `~/.claude/projects/-mnt-c-Users-<user>-OneDrive-JobPanic-sessions-... (before: -Downloads-)/*.jsonl`).
When improving prompts, read `feedback.md` and `chat.md` (the chat in the browser) files and those transcripts first, change the configuration (a question's `rule`, `profile`, `fit`, `score`; set its `changedAt` to now) or the generic `rules/*.md`,
then re-run old vacancies to compare (POST the analysis's text, `cd companion && npm run export -- text <session id>`, to `/analyze` with
`"force": true` — without it a repeat vacancy is answered from the earlier session, unchanged).

## Commands
- `npm test` (root): vitest for `shared/`, `companion/src/*.test.ts` (docx edits, resume comparison, vacancy matching, sessions) and `extension/lib/*.test.ts` (work without the companion, the queues, Workday, the original posting; the API is faked).
- `cd companion && npm run typecheck`; `systemctl --user restart jobpanic-companion` after code changes
  (not needed for `rules/` edits); `npm run service:logs`.
- Testing in a browser: the test Chrome (`chrome-debug`, port 9222) loads the Linux build `extension/.output/chrome-mv3`
  (listed in `~/.config/chrome-debug/extensions`; id `khbiflcjmbkdflllnfkcompiepmgipbo` from the manifest's `key` (docs/config.md), pinned in allowed-origins.json).
  `npx wxt build` (build:win does it too), then `node scripts/cdp.mjs load` (Chrome drops the extension when the build replaces its folder) and `reload|open|shot|eval` from `extension/`: the
  chrome-devtools MCP refuses extension pages unless started with `--categoryExtensions`. It talks to the real companion:
  a click there changes the user's real data (marks, outcomes, folders, Gmail), and any page opened there syncs its own settings, without the user's keys, over
  `~/.config/jobpanic/settings.json`: copy that file before testing and put it back after.
- The phone (docs/mobile.md): `cd extension && npm run build:web` (build:win does it too); open `https://<node>.ts.net:7878/` on the phone. A user-facing
  string of the extension shows there too; a laptop-only action is hidden with `ON_PHONE`.
- `cd extension && npx tsc --noEmit && npm run build:win` builds into `<root>\extension-next`, which waits there until the extension takes it (docs/updates.md) and becomes `<root>\extension`; the root folder is the one set in the settings
  (`C:\Users\<user>\Downloads\JobPanic` by default; the user's is `OneDrive\JobPanic`; Chrome loads it unpacked from there: a
  new root means loading it from the new folder, docs/config.md). «⟳ Обновить» only where the code changed (the user's decision, 2026-12-08;
  `lib/BuildBadge.tsx`, `lib/version.ts`, `stamp` in `wxt.config.ts`): after the build each page gets the hash of its HTML,
  which names the code it loads by content hash (shared logic and the data model included; form-recorder.js is injected
  from the disk anew, so it needs no reload), the background the hash of
  background.js and the manifest, written into the pages' `<meta>`, background.js and `build.json`; nothing of it is bundled, so unchanged code
  stays byte for byte (the build is deterministic: never bake a time or a random value into the code). Each page reads
  `build.json` (its folder's own, and through the companion the waiting one's): the background or the manifest changed = the extension
  reloaded (`reloadExtension`, its pages brought back), only this page's code = location.reload, else nothing. `mount` puts the badge (`onlyStale`) in a corner of every page; a page with its own in the header (side panel, dashboard) passes `badge = false`. A page can still be newer than the background (a zip unpacked over the folder):
  every message to it carries the background's hash the page was built with, and a mismatch (or no listener) shows
  «⟳ Обновить» too (`OldBackground` in `lib/engine-client.ts`).
  Its manifest is the old one too: the API of a newly added permission is `undefined`, so check it before use (an error
  thrown in an effect removes the whole panel, with that button; see `lib/forms.ts`).

## Rules for the report
Format is fixed by the user: `N. <question> **Да**/**Нет** — NN%: justification`, only the answer bold
(in English: English wording and **Yes**/**No**). A note goes right after the percent: `— NN% (нужен PT): …` on line 3.
Ids and numbers: the questions are the configuration's (`docs/config.md`); the user's keep the ids q1-q10 (data, rules, code),
the pay `qs` came later and is line 4, and crypto and banking are two lines since 2026-12-11 (`q7_crypto`, `q7_banking`;
an older session's joined q7 is shown as them, `answerOf`), so the number a line shows is its place in `lineIds()`
(`lineNumber`): q4 is line 5, q7_crypto 8, q7_banking 9, q8 line 10, q9 line 11, q10 line 12. Below, qN is an id.
The overall score (`score`: value 0-100 and points, each with its tone; the user's decision, 2026-12-08) is collected to train a filter
that will later hide low scores from the manual review: shown in the panel as a ring beside the vacancy's title (a red dot on it = failed filters, which then have no banner of their own), never in the copied report. Its card (the user's decisions, 2026-12-10) is open for 40 seconds when the analysis is shown (not in a tab opened by «↗ Откликнуться»: the user has decided, 2026-12-15), then on hover (it stays a second after the mouse left the ring and the card, to get to it), kept open until ✕ by a click on the ring or a press in it (selecting its text); in the Hirify window it covers the vacancy's top right corner, in the side panel it hangs under the ring when hovered or clicked, while the one opened by itself for 40 s goes onto the job page at its right edge, beside the panel (`lib/score-on-page.ts`; the user's decision, 2026-12-17: the title and the ring are above the banners now, which it would cover; a page that takes no script, or one the tab has left, shows it in the panel; gone when the tab's address moves to another path); text selected in it there and right-clicked opens the card in the panel with the form (the user's request, 2026-12-24). The card shows its points, one a line, coloured by their tone for the candidate from a blocker in dark burgundy to a strong plus in green, a line, then `calculation`, how the value was reached step by step. A cap 25 in it that no far low pay, failed filter or blocker explains is dropped by the code (`withoutUnfoundedCap`, shared/analysis.ts; the user's decision, 2026-12-24); a failed filter's cap that the model forgot is put in by the code (`withFilterCap`: 15 when q2 is no at 90 or more, else 30; the user's decision, 2026-12-28). Text selected in it and a right click = the user disagrees with the model; so too in a question's justification (not q8), the q1 banner and "What they look for" (`lib/Disputable.tsx`): a form under it with the part's three ready answers (`feedbackPresets` in shared/feedback.ts, a question's own `disputes` in the configuration, mostly which way the model is wrong) and a comment, kept in the browser for "Разобрать фидбек" on the dashboard (docs/dashboard.md). The rim around the ring, as a clock's face, takes the user's own score in steps of 10 (`lib/MyScore.tsx`; the user's request, 2026-12-27), collected the same way.
The model judges it against the master resumes: the companion reads them from masterCV (PM, Director) as `resumes.md` of the
rules (`readResumes`, read again when a file changes; also sent with `POST /rules`, so the extension has them after a sync), and
they go first in the system prompt, cached for an hour apart from the rules (`RESUMES_END`, `systemBlocks` in shared/api.ts).
A narrow specialization in the title the resumes do not show (Cybersecurity, SAP, Hardware…) lowers it, every strength (q4-q7 yes) raises it (rules/questions.md).
In the panel every line is a `<details>` with the justification, collapsed unless confidence < 70% or it is a filter answered Нет (not q1: the banner below shows it; the strengths q4-q7 stay collapsed always).
When the vacancy is not mine at all (q1 Нет), the red banner «Вакансия совсем не моя» is an open `<details>`
with q1's justification under it.
In the copied report the filters (q1-q3, qs) show the justification on Нет, q4-q8 on Да (with quotes).
q2 "Нет" is orange in the panel (the answer stays strict; the user often applies anyway when the role fits). q3 fails only on
another required language (desirable is not required); required working Portuguese is the hidden `q3_pt` (`answers.q3_pt`;
older sessions `portuguese`): an orange «нужен PT» on line 3 and q9 shown, no failed filter.
qs "the stated pay reaches my minimum" (the minimum is in the configuration's `profile`; yes when a range's top
reaches it): shown only when the vacancy states the pay (the hidden `qs_stated`), otherwise no line and it decides nothing;
"Нет" is orange (as q2), red when the hidden `qs_far` says it is far below (the top under three quarters, never when only a floor "from X" is stated; `farLowPay`), shows q9 and fails no filter.
q8 "PM or Dir?" answers **PM**/**Dir** (Dir = the PMO template, masterCV\Director; the configuration's `templates[].label`) and links to the master resume: the click creates
`<root>\<Company> (<Position>) YYYY-MM-DD HHmm\` with a copy of it (the vacancy's text and the template's lines into the database), and opens it
in Word (never overwrites). q9 red flags: shown only when a filter failed, working Portuguese is required or the pay is below the minimum. q10 unique fit: shown only
when the role is mine and the model found something beyond q4-q7. No "Шаблон:" line on top. Text B starts with
"The company is looking for a" (or "an": `article` in shared/analysis.ts), plain text, no dashes, quotes, brackets, links. Keywords come only from
role and requirement sections, never from perks, hiring process, culture or about-us sections.
