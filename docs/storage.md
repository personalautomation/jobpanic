# Where the companion keeps its data (the user's decision, 2026-12-16)

One SQLite database on the Linux disk, `~/.local/state/jobpanic/jobpanic.db` (`companion/src/store.ts`, `node:sqlite`):
the master copy of what changes. Before it, each was a JSON file on the Windows disk, and `/mnt/c` costs 3-4 ms a file
from WSL (reading the ~200 vacancy folders' `application.json` took a second a request, and made the Hirify window wait).

- **In the database:** the vacancies' applications (docs/vacancies.md); the mail check's state (the letters seen a row each,
  the rest one document) and the audit journal of every change in Gmail, Telegram and Hirify (docs/mail.md); the user's marks of
  vacancies without a folder (`user-marks.ts`, docs/dashboard.md); the Hirify queue prepared ahead, an item a row, and the window's
  decisions (docs/hirify.md); the letters' texts (`letter_text`, below) and the recorded forms (`form`, docs/forms.md; their pages are files, `<root>\forms\<id>\`);
  the vacancies' texts and the analyses' (`vacancy_text`, `session_text`, below); each analysis's state (`session_doc`, below)
  and the template a vacancy's resume copy was made from (`vacancy_master`).
- **Files:** only what Word, a form or a chat in Claude opens, and records that never change: an analysis's folder under
  `sessions\` holds what the model got and gave (`prompt-system.md`, `prompt-user.md`, `page.html`, `response.json`,
  `result.json`, `report.md`, `rules-snapshot\`, `timings.json`, `error.txt`) and the chat's (`CLAUDE.md`, `continue.sh`,
  `chat.json`, `chat.md`, `feedback.md`); a vacancy folder its resume files (`old\` too) and `changes.md`. Then what is made to be read or
  edited: the configuration
  (`config\jobpanic.json`, docs/config.md), the problem log (`logs\problems.json`), the settings and secrets in
  `~/.config/jobpanic` (never copied to Documents).

How it works:
- Only the companion writes it, one process; `node:sqlite` is synchronous, so a read-change-write is never split, and
  `write()` makes one transaction of several changes (`joinFolders`). WAL, and a wait when someone reads it meanwhile.
- **The model** (the user's decision, 2026-12-16): what links things is in tables, so the database keeps it right; what belongs to
  one row and links nothing is its JSON `body` (a new field needs no migration).
  - `vacancy`: `id`, `folder` (its name under the root, unique), `duplicate_of` (the vacancy it was joined to, docs/dashboard.md),
    `removed_at` (removed from the dashboard: the row stays, out of every list), `body` (the rest of `Application`: company, title,
    its addresses `urls` and e-mail addresses `emails` (lists nothing looks up by SQL: in the body since migration 3), resume, marks,
    notes, Telegram, drafts, meetings; of a removed one also its analyses and letters, so that they are free for another vacancy).
  - `vacancy_session`: an analysis's id is the key, so **an analysis belongs to one vacancy**; with its place `n`.
  - `vacancy_text` (by the vacancy's id) and `session_text` (by the analysis's id): the text as captured, as vacancy.md had it
    (title, company, URL, «## Шапка», «## Описание»: what the readers split on), raw. The vacancy's is edited on its page
    (docs/dashboard.md); an analysis's is written once, when it is saved. A chat in Claude («Продолжить в Claude», the feedback
    review) reads the same text in the analysis's `prompt-user.md` (the page as sent to the model); no `vacancy.md` is written.
    To get one: `cd companion && npm run export -- text <session id>`.
  - `session_doc` (the user's decision, 2026-12-16): an analysis's state, what the companion reads or decides by, a row per
    file it was (`session-docs.ts`, by the analysis's id and the file's name, its JSON as it was): `meta.json` (provider,
    model, cost, `clientId`, `ahead`, `prompt`…; written last, with its text, in one transaction: **its row is what makes a
    saved analysis**, a folder without one is an analysis cut off, written over by the next of its name), `shown.json`,
    `source.json` and `source-web.json` (docs/original-posting.md), `hirify.json` (docs/hirify.md). The rule: what is read back to decide goes here; an immutable record of what the model got and gave
    stays a file. Of those files some are read back too, never changed: `result.json` (the resume, Telegram, the e-mail
    draft, the Hirify apply, `/repeat`), `response.json` (the cost of an older analysis, the chat's context), `report.md`
    (`/repeat`), `chat.json` (the chat's cost and turns). A removal (docs/dashboard.md) forgets the rows of the analyses
    it moves to `deleted\`. `npm run export` lists them (`sessions`).
  - `vacancy_master` (by the vacancy's id): the template's lines when the copy was made (docs/earlier-applications.md).
  - `letter`: Gmail's message id is the key, so **a letter belongs to one vacancy**; its thread and date as columns, the rest JSON.
  - `letter_text` (the user's decision, 2026-12-16): each letter's text as it is, the .md file of before (its head lines Subject,
    From, To, Date, Gmail, Attachments, then the body), by Gmail's message id alone, with no key to `letter` or `vacancy`: a
    letter not linked (`unlinked` in the mail state) or Hirify's (`trashLoose`) has one too, and moving or unlinking a thread
    never touches it. Nothing queries it (the matching goes by the vacancies' `emails` and the letters' fields); `readLetter` parses it.
    The vacancy's page shows it; it is never a file.
  - `form` (the record, form.json then; the requests around the presses; its vacancy, none while it waits). Its pages (each
    step's markup, what followed a press) are files by its id, `<root>\forms\<id>\` (the user's decision, 2026-12-16): only
    looked at, large and growing, and the database is copied to Documents a minute after a change, at most once a minute; linking moves no file.
  - The code sees one `Application` as before: `writeApplication` lays it out over the tables in one transaction, `readApplication`
    and `listApplications` put it together. A write that would give an analysis or a letter to a second vacancy is refused with
    an error, nothing changed: what moves one (a conversation linked elsewhere, two folders joined) takes it out first, in the same transaction.
  - The schema's versions are `MIGRATIONS` in store.ts (`PRAGMA user_version`): a change is a new one, never an edit.
- **A copy in Documents** (`<Documents>\JobPanic\jobpanic.db`, the folder Windows names, OneDrive's when it moved it;
  Downloads is not backed up): a minute after a change, at most once a minute, and when the service stops, made with `VACUUM INTO` on the
  Linux disk, copied beside the old one and renamed over it. When the database is missing at the start, it is taken from
  that copy. The worst case is the last minute of changes.
- **The files of before** are read in at the companion's start, once its port is open (a refused connection reads as "off"; a request waits
  meanwhile), before anything else looks for them, and removed:
  `<root>\mail\state.json`, `<root>\audit.jsonl` and `<root>\mail\audit.jsonl` (the older first), `<root>\user-marks.json`,
  `<root>\hirify\prepared.json` and `decisions.json` (`importState`, `importAudit`, `importUserMarks`, `importHirify`),
  `application.json` of every folder of the root (`importApplications`), then, at every start (with nothing to read in: a
  listing of the root, of the sessions folder and of each vacancy folder's `mail\` and `forms\`, a few seconds on `/mnt/c`), the `vacancy.md` and `master.json` of a vacancy folder whose vacancy has no text yet
  (`analysis-session.txt`, a list of its analyses, removed: `importVacancyTexts`), and `syncSessions`: one listing of the
  sessions folder; an analysis whose folder was deleted by hand is forgotten (analysed again, as CLAUDE.md says; a
  listing that fails, an empty one while rows exist, or one missing more than 10 of them or more than a tenth (another
  folder in the settings) forgets nothing, said in the journal and the problem log), and a folder without a row is read in whole or
  not at all: its `vacancy.md`, `meta.json` (last), `source.json`, `source-web.json`, `shown.json`, `hirify.json`; one
  whose meta.json cannot be read keeps its files for the next start (an old `form-prep.json` is left: nothing reads it).
  All in one transaction, the files removed after it (720 synthetic analyses: 0.45 s on the Linux disk; on `/mnt/c` the
  reading, ~3,000 files, takes some seconds, once); then the letters' texts (`<folder>\mail\*.md`, `<root>\mail\unlinked\`,
  `<root>\mail\hirify\`: `importLetters`, by the id each name ends with) and the forms (`<folder>\forms\*\`, `<root>\forms\*\`:
  `importForms`: the record into the database, the pages to `<root>\forms\<id>\`; a form's old folder that cannot be removed is renamed `*.imported`). A removal writes nothing into `deleted\`: the row
  keeps all (there is no undo). One that cannot be read, or would give an analysis or a letter to a
  second vacancy, is left and said in the service's journal.
- **It belongs to one root** (the user's decision, 2026-12-16, a simple check): written by the first request or start that
  names one, followed while the database holds no vacancy (a new install, before the wizard's root); then a request naming
  another root is refused (`ownRoot` in `rootDirOf`), not the start, the settings or the problem log. A moved root is set
  with `npm run root -- "<folder>"` (`scripts/root.ts`), then a restart (the start reads in what waits there). Settled by
  the first request that names a root: the problems sync and the configuration go by the settings' root, unchecked.
- A file of before is renamed `*.importing` while it is read in (`readIn`): one that cannot be removed afterwards is renamed
  `*.imported`, so nothing is read in twice (the journal refuses a deletion); one that cannot be read is left as it was and said.
  A mail state that cannot be read in stops the mail check (an error) rather than start it from nothing.
- To read it: `cd companion && npm run export` (JSON), or `sqlite3` on the file. A change goes through the extension.
- `JOBPANIC_DB` points a second companion (tests against a separate one) to a database of its own, without the copy in
  Documents. Tests use a new one in memory for each (`vitest.setup.ts`).
- `node:sqlite` needs Node 22.13 or newer (the wiki asks 22.18); before 23 it writes an "experimental" warning to the journal.
