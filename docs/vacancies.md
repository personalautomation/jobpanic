# Vacancies, repeats and application status
- Same vacancy = same canonical URL (`shared/urls.ts`: LinkedIn job id from /jobs/view/<id> or currentJobId; other LinkedIn pages but a post (feed, saved items, searches) have no key, never the same; a text selected in a post of such a list is analysed with that post's own address, `/feed/update/<urn>/` from the post's block (`postUrl` in extract.ts); a post's own page that names one vacancy by its link is not analysed at all, the tab goes to that link (docs/original-posting.md); a post may offer several roles, so an analysis of a post is saved with the role the model named, `#role=<position>` (`withRole`, the user's decision 2026-12-04): one key per role, and a post without a role is no vacancy's key (namesOneJob); before the model call a post is a repeat only by its text; elsewhere
  the form's tab of an Ashby or Lever job (`/<org>/<uuid>/application`, `/apply`) is the job itself; an address names one job (`namesOneJob`): the whole address without its parameters and its form's suffix (`/apply`, `/application`) is the vacancy's id (`/careers/project-manager` too; the user's decision, 2026-12-16), except where a rule says otherwise. The rules are data: first the user's (the configuration's `urlRules`, learned with «Неверно», below), then a parameter naming the job (`/job?jobId=7`), then the built-in exceptions (`URL_RULES`): a site's root (a locale or an index page alone: `/en/`, `/index.html`), a last part that is a list word, whole parts only (`/careers`, `/jobs`, `/vagas`, `/pt/carreiras`, `/join-us`, `/job-openings`, `/open-positions`, `/search-results`, also before an index page; `/paid-search-manager` is a job), an ATS company's board, where a closed job's link leads (the company alone, or with a list word: `boards.greenhouse.io/acme`, Workday's `/en-US/External`, `join.com/companies/acme`), and LinkedIn's lists. A user's rule is a list (no vacancy), `idParam` (the vacancy is that parameter: the key keeps the path and it alone) or `idPath` (the path up to that part: the title after it may change). The id is shown under the analysis in the side panel and under the main link on the vacancy's page («ID вакансии: acme.com/careers/pm», or «список — не вакансия»; `lib/VacancyId.tsx`) with «Неверно»: the model gets only this page, its address and its text (`shared/url-id.ts`; from the browser with the API key, else the companion's `/url-id`; its cost is shown, not added to the session's), says whether it is one vacancy, where its id is and, when the default reads the site wrong, a rule for the site; the user adds it with «Добавить правило» (the configuration's `urlRules`, docs/config.md), never by itself. Keys are computed at each comparison, so a rule needs no migration; known tracking parameters are dropped, those that name a job (any ...id, jobCode, token) are kept, then those that look
  like the visitor's source by name or whole value are dropped; unknown ones are dropped only when the path names the
  job itself (a job part such as /jobs/, and a last part that starts with a 5+ digit id or a UUID): merging two jobs is
  worse than missing a repeat. A key is its own key, and saved keys are brought to the current rules) or text
  similarity >= 85% (sessions whose saved text is under 200 characters never count; Jaccard of 3-word shingles of the description; 60-85% = "similar", shown as a hint).
  Thresholds in `shared/match.ts`. A repeat is answered from the earlier session
  (`cached: true`, no LLM call); "↻ Проанализировать заново" under the analysis (beside the model) sends `force`. No banner says "analysed before"
  (the user's decision, 2026-12-09: it told nothing); only a repeat found from another address (the same vacancy from another
  source, `cachedBy.sameUrl` false) gets one line: the text's similarity (green when sure) and what became of that vacancy.
  An application to it is shown as before ("Уже откликались", the other applications to the company). "Дубль" of a repeat found by its text on another page
  (panel and Hirify window) marks that vacancy a duplicate and makes the page shown one of its folder's `urls` (`duplicateOfRepeat`,
  `/sessions/:id/address`; with the companion only, not queued; without a folder only the outcome is kept, on the page's address too). The user's likely next step pulses (`lib/likely.ts`, the user's decision
  2026-12-07): its outcome again (Не моё, Дубль, Снята), Дубль when sent or a repeat from another address (also over a failed filter: the user, 2026-12-07; a repeat of the same address never applied to is as a fresh analysis: 2026-12-09; but not when sent since the panel or window showed it (the click's or the waiting mark's time: back in the Hirify window after applying from the original, where "Следующая" pulses instead: the user, 2026-12-09; the window keeps the time an item was first shown in storage.session, so a reload of it changes nothing; sent before it was shown, a fresh analysis too, is Дубль), nor on the very page sent, a repeat by its address, nor on a repeat of a vacancy in work, its folder made and not sent: 2026-12-08), Не моё
  on a failed filter, else applying (the q8 resume link; "↗ Откликнуться" in the Hirify window); in Hirify's archive "Снята" after the outcome and those checks of a sending, unless sent (docs/hirify.md).
- Speed: `/mnt/c` is slow from WSL (3-4 ms per file, a stat costs as much as a read). The saved analyses are the database's
  rows (their meta and texts, `session_doc`, `session_text`, docs/storage.md), each kept in memory as it is compared once read
  (a meta never changes once saved), and each vacancy's text as the shingles it is compared by (forgotten when it is set anew,
  `setVacancyText`); the texts themselves are in the database (`vacancy_text`, `session_text`);
  the applications are in the database on the Linux disk (below). The memory is filled when the service starts. Before the model
  call only the sessions are searched; the vacancy folder is looked up for a repeat or after the answer.
- The panel reads the page every half second until its text has not grown for a second and holds 200 characters,
  up to 15 s: a page may draw its vacancy after loading (Oracle HCM). Not on LinkedIn or Gmail, not for a selection.
- A captured text under 200 characters (not a selection; any selection is the description) is refused
  before the model call and saved as an error session; its page.html shows what the page held.
- One folder per vacancy in the root: `<Company> (<Position>) YYYY-MM-DD HHmm`, with its resume and `changes.md`; its text,
  letters and forms are in the database. Its application (urls, sessionIds, notes, cvFile, status prepared -> ready -> applied, dates; `Application` in
  `companion/src/applications.ts`) is a row of the companion's database by the folder's name, not a file (the user's decision,
  2026-12-16: reading the ~200 `application.json` on /mnt/c took a second a request; `companion/src/store.ts`, `~/.local/state/jobpanic/jobpanic.db`,
  docs/storage.md). A folder renamed or deleted by hand keeps its row under the old name (the user's decision,
  2026-12-16): the companion says so at its start (the problem log, the names in its journal) and never makes a folder under that name
  again (a letter of it is listed without its text); rename folders only through the vacancy's page, or not at all. `npm run export` (companion) prints them all to read. Found as `applicationOf` says (below).
- One link of the vacancy is the main one, shown everywhere its link is (the user's decision, 2026-12-02): `mainUrl` in the application
  (`companion/src/main-url.ts`, `{ url, why }`): the confirmed original posting (`original`: the page of an analysis with `sourceOf`, not one another
  original was found from; a session's `source.json` found / already_source; a page on an ATS), else the page of the newest recorded form
  when it is one of `urls` (`applied`; a form's frame or step address is not), else the first of `urls` (`first`). Never an unconfirmed candidate. A confirmed original is also one of `urls`
  (`listOriginal`: when it becomes the main link; the folders made before were listed once, by hand, 2026-12-16): that page, opened in any way (not from the panel)
  and analysed again under another company name or with a text under 85% alike, joins this folder instead of making a second one. Not when another
  folder has that address (two folders of one vacancy: the user joins them or marks one Дубль), and a link the user took out by hand stays out. Its inputs are too many files
  for every list, so it is made again for one folder where they change: `ensureApplication`, a `/sessions/:id/source` result (written only when
  the link changes), a form that comes into the folder (`placed` of `moveForms` / `saveForm`); at the start for the folders without it. The extension
  orders the links by `vacancyLinks` (`shared/urls.ts`): a copy without `mainUrl` starts with the first of `urls`.
- Status: prepared (CV copy made), ready ("Принять все правки"), applied (user's "📨 Отклик отправлен"; it also closes every Explorer window showing the vacancy folder, matched by path, and saves and closes the copy if it is open in Word).
- History list (☰ in the panel): an analysis made ahead for the Hirify queue and not shown yet is not listed (docs/hirify.md). Each row shows the cost of the application, i.e. all analyses of the vacancy
  (every session in its application; a new analysis of a vacancy that has a folder joins it at once) plus their web searches for the original posting and chats in the browser (`companion/src/cost.ts`, prices in `shared/price.ts`:
  the API price from the response usage, list prices in the file; `≈` = claude -p's own API-equivalent estimate;
  saved as `costUsd` in the analysis's meta and web search (docs/storage.md), older sessions priced from response.json; no cost shown when any part is unknown). Button
  "🎤 Собес" / "Interview" (rows with status applied, or with the mark already set) sets `interviewAt` in the application.
  Rows with a folder but not sent yet (prepared, ready) show "📨 Отклик отправлен" / "Application sent" instead (same action as in the panel); after the click the row gets "🎤 Собес".
  Sent rows (status applied) also have "📂" (`OpenSentButton`): one click opens Explorer on the resume (`/open-folder`, clipboard untouched,
  just the folder when the file is missing) and the vacancy's page in a new Chrome tab (`entrypoints/vacancy`, `/vacancy`). On top: the statuses, every link of the vacancy (the main one first,
  larger and highlighted, with why: «оригинал вакансии», «с неё отправлен отклик»; the others smaller, by their site), the folder, the
  addresses, "Continue in Claude" (with the companion) and the chat. Then everything by date, the newest first (`lib/timeline.ts`, the user's
  decision): letters with their saved texts (Gmail may have them in the trash, or no more), marks above their letter, "sent" with the resume changes
  (else "ready"), the folder (its `createdAt` is not when the resume was made), notes, every question of an analysis's chat in the browser with its answer (its `chat.json`; the newest one has "Continue the chat"), and every analysis with its report and, but for the main one
  (the one asked for, else the newest), its own buttons. Everything opens by a click (`/open`, `companion/src/open.ts`; the page names
  a thing, never a path, and only .docx and .md are opened): the folder, the resume ("ready", "sent"; in Word, not for review), `changes.md`,
  the analysis's folder; a subject opens Gmail, an address a search there, a mark the letter it comes from. `changes.md` opens in
  Notepad: Windows has no program for .md. A letter's saved text is shown on the page, never a file. Always last: the vacancy's text
  (`vacancy_text`; changed with «✎ Изменить данные вакансии»; readable after the ad is gone; a text under 200 characters is replaced by the newest full one from
  the vacancy's sessions). It works for an analysis without a folder too, and from the browser's memory when the companion is off or fails (one analysis, no texts of letters, resume changes or "Continue in Claude", the status with its date).
  The panel opens it in a window of its own (`ApplicationLink`) from a similar vacancy (with its title, company and status) and from
  each earlier application to the company. Rows without a folder (successful analyses) show "📄 Резюме" / "Resume" instead: the same as the q8 link
  (`prepareCv`: folder, tailored copy, Word), then the list reloads and the row gets "📨 Отклик отправлен".
