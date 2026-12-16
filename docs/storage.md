# Where the companion keeps its data (the user's decision, 2026-12-16)

One SQLite database on the Linux disk, `~/.local/state/jobpanic/jobpanic.db` (`companion/src/store.ts`, `node:sqlite`):
the master copy of what changes. Before it, each was a JSON file on the Windows disk, and `/mnt/c` costs 3-4 ms a file
from WSL (reading the ~200 vacancy folders' `application.json` took a second a request, and made the Hirify window wait).

- **In the database:** the vacancies' applications (docs/vacancies.md); the mail check's state (the letters seen a row each,
  the rest one document) and the audit journal of every change in Gmail, Telegram and Hirify (docs/mail.md); the user's marks of
  vacancies without a folder (`user-marks.ts`, docs/dashboard.md); the Hirify queue prepared ahead, an item a row, and the window's
  decisions (docs/hirify.md); and a cache of what is read of the saved analyses' `meta.json` and `vacancy.md` (`session_cache`:
  never the master copy, it may be emptied; with it the first search after a start takes 60 ms, not 15 s).
- **Files, as before:** what is written once and then read (the analyses' folders under `sessions\`, a vacancy folder's
  resume, `vacancy.md`, letters' texts and forms), and what is made to be read or edited: the configuration
  (`config\jobpanic.json`, docs/config.md), the problem log (`logs\problems.json`), the settings and secrets in
  `~/.config/jobpanic` (never copied to Documents).

How it works:
- Only the companion writes it, one process; `node:sqlite` is synchronous, so a read-change-write is never split, and
  `write()` makes one transaction of several changes (`joinFolders`). WAL, and a wait when someone reads it meanwhile.
- **The model** (the user's decision, 2026-12-16): what links things is in tables, so the database keeps it right; what belongs to
  one row and links nothing is its JSON `body` (a new field needs no migration).
  - `vacancy`: `id`, `folder` (its name under the root, unique), `duplicate_of` (the vacancy it was joined to, docs/dashboard.md), `body`
    (the rest of `Application`: company, title, resume, marks, notes, Telegram, drafts, meetings).
  - `vacancy_session`: an analysis's id is the key, so **an analysis belongs to one vacancy**; `vacancy_url` (with its canonical
    form, indexed, not unique: two folders of one vacancy happen until the user joins them), `vacancy_email`; each with its place `n`.
  - `letter`: Gmail's message id is the key, so **a letter belongs to one vacancy**; its thread and date as columns, the rest JSON.
  - The code sees one `Application` as before: `writeApplication` lays it out over the tables in one transaction, `readApplication`
    and `listApplications` put it together. A write that would give an analysis or a letter to a second vacancy is refused with
    an error, nothing changed: what moves one (a conversation linked elsewhere, two folders joined) takes it out first, in the same transaction.
  - The schema's versions are `MIGRATIONS` in store.ts (`PRAGMA user_version`): a change is a new one, never an edit.
- **A copy in Documents** (`<Documents>\JobPanic\jobpanic.db`, the folder Windows names, OneDrive's when it moved it;
  Downloads is not backed up): a minute after the last change and when the service stops, made with `VACUUM INTO` on the
  Linux disk, copied beside the old one and renamed over it. When the database is missing at the start, it is taken from
  that copy. The worst case is the last minute of changes.
- **The files of before** are read in at the companion's start, before anything looks for them, and removed:
  `<root>\mail\state.json`, `<root>\audit.jsonl` and `<root>\mail\audit.jsonl` (the older first), `<root>\user-marks.json`,
  `<root>\hirify\prepared.json` and `decisions.json` (`importState`, `importAudit`, `importUserMarks`, `importHirify`), and
  `application.json` of every folder of the root (`importApplications`; also a folder moved back from `deleted\`, which a removal
  writes there, its duplicates' folders moved along). One that cannot be read, or would give an analysis or a letter to a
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
