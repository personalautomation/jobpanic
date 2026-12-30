# The user's configuration (for other users; the plan of 2026-12-11)

JobPanic was built for one candidate: the questions, their short names, the master resumes PM/Dir, the Gmail label
«B Work», Lisbon time are in the code. This document is the design that moves them into one configuration per user;
the work goes in phases (below). Status: **phases 1–4 built (2026-12-11)**; phase 5 postponed.

## Where it lives (the user's decision, 2026-12-11)
Edited in the browser (the settings screens and the first-run wizard), stored on disk like everything else:
`<root>\config\jobpanic.json` (root = the applications root folder, `Downloads\JobPanic` by default), cached in the
browser (`storage.local`). Without the companion an edit is kept in the browser (`saveUserConfig`) and sent with the next
sync; the companion writes it when it is newer (`changedAt`; on a tie the disk's wins). The companion reads the file again
when it changed, on every request; the extension gets the one in effect with `POST /config` on every sync. A handoff
carries the configuration its prompt was built from: its answer is read by those questions. Export and import of the file on the settings page.

Moving the extension (the user's decision, 2026-12-18): Chrome knows an unpacked extension by its folder, so the manifest
has a `key` (id `khbiflcjmbkdflllnfkcompiepmgipbo`, whatever the folder). Moving an extension installed before it (or
installing it again) is another extension with empty storage: «Сохранить данные для переноса» (settings, by the folders)
leaves everything of `storage.local` and IndexedDB with the companion (`~/.config/jobpanic/browser-backup.json`, 600, never in
the synced root), and the new one takes it back at its install and deletes the file (`lib/transfer.ts`; no wizard then).
The companion always lets that id in (`OUR_ORIGIN` in server.ts), besides those in `allowed-origins.json`; `JOBPANIC_EXTENSION_IDS`, when set, replaces both (tests). `scripts/copy-win.sh` copies the
build into the root folder set in the settings (into `extension` the first time, then into `extension-next`: docs/updates.md): a new root means loading the extension from its `extension` folder.

What stays in `rules/*.md`: how to answer (format of a justification, quotes, the score, red flags and unique fit,
step A–F): generic, the same for everybody. What leaves `rules/`: everything about this one candidate (profile, what roles
are "mine", the text of each question). `rules/*.local.*` stay for those who edit prompts by hand.

## Shape
Fixed groups, the number of items in each is the user's. Each text that the user sees is `{ ru, en }`.

```jsonc
{
  "version": 1,
  "changedAt": "2026-12-11T10:00:00Z",
  "profile": "…",            // was rules/profile.local.md: who I am, city, languages, minimum pay
  "fit": "…",                // was rules/fit.md: which roles are "mine" (q1)
  "timezone": "Europe/Lisbon", // a meeting time in a letter that names none (mail-judge.ts)
  "gmailLabel": "B Work",
  "workAddress": "name+cv@gmail.com", // optional: every letter to it is about work (docs/mail.md)
  "filters": [
    { "id": "q1", "short": {…}, "question": {…}, "rule": "…", "notMine": true },          // "no" = not mine at all: the red banner
    { "id": "q2", "short": {…}, "question": {…}, "rule": "…", "fails": true, "orange": {…},  // its "no" orange, with this tooltip
      "disputes": [{…}, {…}, {…}] },                                                        // the 3 ready answers of a dispute
    { "id": "q3", "short": {…}, "question": {…}, "rule": "…", "fails": true,
      "warning": { "id": "q3_pt", "mark": { "ru": "нужен PT", "en": "PT required" }, "rule": "…" } }, // orange note + red flag, fails nothing
    { "id": "qs", "pay": true, "short": {…}, "question": {…}, "rule": "…", "orange": {…} } // asks qs_stated/qs_far itself; the minimum is in the profile
  ],
  "strengths": [
    { "id": "q4", "short": {…}, "question": {…}, "rule": "…", "disputes": […] },
    { "id": "q5", … }, { "id": "q6", … }, { "id": "q7_crypto", … }, { "id": "q7_banking", … }
  ],
  "templates": [                                     // 1…N master resumes; with one the question is not asked
    { "id": "standard", "label": "PM",  "folder": "PM" },
    { "id": "pmo",      "label": "Dir", "folder": "Director" }
  ],
  "templateQuestion": { "id": "q8", …, "rule": "…" }, // which master resume
  "redFlags": { "id": "q9", … }, "uniqueFit": { "id": "q10", … },
  "score": "…",                                      // the rules of the overall score
  "applicationFacts": "…",                           // the usual answers of application forms (docs/forms.md); older ones have none
  "urlRules": [{ "host": "acme.com", "first": "vacancy", "kind": "idParam", "param": "vid", "note": "…", "changedAt": "…" }, { "host": "acme.com", "pathIs": "/careers/engineering", "kind": "list" }]
                                                     // sites whose addresses the default reads wrong (docs/vacancies.md); older ones have none
}
```

- **Ids.** The user's present set keeps q1…q10 and its model ids, so old sessions show as before. A new item gets the
  next free id (`f5`, `s6`…); an id is never reused after a deletion, an old session's answer to an unknown id is shown
  under its id.
- **Special cases are properties of an item** (the user's decision, 2026-12-11): `notMine` (q1: the red banner, no
  resume), `fails`, `orange` (its "no" is orange, with this tooltip: q2, the pay), `warning` («нужен PT»: a hidden question,
  a mark on the line, the red flags shown), `pay` (the hidden `<id>_stated` and `<id>_far`). Crypto and banking are two
  plain lines (no more q7 joining two answers); an older session's `q7parts`, `portuguese`, `payFar` are read as
  q7_crypto, q7_banking, q3_pt, qs_far (`answerOf`).
- **The resume** stays in `rules/cv-tailoring(.local).json`, keyed by the template's id and the strength's id: the
  summary clause of the most confident strength that has one (≥ 50%; `summaryClauseWins`: crypto over banking), the
  title suffixes when a strength of `aiTitleSuffixesWhen` says yes.
- **Templates.** Two (as now): one question, yes = the first. More: the model answers with the template's id (the answer's
  enum gets the ids). One: not asked, its line is there all the same (answered "yes" by the code: its link makes the resume). ⇄ in the panel offers the next one.
- **The prompt.** `rules/questions.md` is generic, with places `{{filters}}`, `{{strengths}}`, `{{template}}`,
  `{{red_flags}}`, `{{red_flags_ids}}` (their two ids, "q9 and q10"), `{{score}}` filled from the configuration (`renderQuestionRules`), and `rules/ats-text.md` has `{{template_pick}}` (which
  `<resume>` block, by its folder, the template question picks: `templatePick`); the profile and the fit rules go
  into `<candidate_profile>` and `<fit_rules>`. The schema's ids come from it too (`resultSchema`, `modelIds`).
- **Gmail.** `workAddress` (optional): the address for applications, every letter to it is about work (docs/mail.md). The label is `gmailLabel`; the id found is kept with its name (`workLabelName` in the mail state): another
  name, another label. A meeting time without a zone is read in `timezone`.
- **Addresses.** `urlRules` (optional): a site whose addresses the default rule reads wrong — a list (`list`), one vacancy by
  its whole path (`job`), the vacancy's id in a parameter (`idParam`, `param`) or in the path up to a part (`idPath`, `part`),
  for the addresses of exactly `host`: a list or one vacancy for the very path `pathIs` ('' the root; with its hash route,
  `/vacatures#/overview`, when it has one that counts), the id under the path's first part `first`. The scope is the code's,
  from the page («Неверно» beside the vacancy's id, docs/vacancies.md): the model says only the kind; one rule a scope, the
  newest first, in place of the old; an id rule that finds its id in the address wins over the very path's rule, one that finds
  none gives way to the very path's rule, and without one makes the page a list (a wrong join is worse than a missed repeat); the host is compared without case and `www.` (everywhere: the rule in
  effect, the panel's replacing, the model's prompt: `userRules`); a rule of another shape (a `path` pattern, or a kind without
  its scope) is never read; none on a site of many companies.
  Added by the user, or by itself after a collision of ids (`collision: { costUsd }`, never in place of the user's own rule of that scope: docs/vacancies.md); they go
  before the built-in exceptions. A rule that decides a page is named beside its
  id with «✕ убрать», which removes it. Saving the settings page keeps the rules added in the panel meanwhile.
- **Thresholds** stay in the code (70% open, 50% clause, pay far below under 3/4 of the minimum; the score's caps of a failed filter: 15 when the location's, the id `q2`, is no at 90% or more, else 30; the 15 missing keywords for the Position section are a setting, `positionMinKeywords`): none is personal.

## The first configuration
The companion, finding no `config\jobpanic.json` (and the root folder there), writes one (`firstConfig`):
`shared/default-config.ts` (dated 1970: a browser's copy, newer, wins at the next sync, so a deleted file comes back from
the browser; a reset is the button on the Start tab) (the questions of 2026-12-11, their rules taken word for word from `rules/questions.md` of that
day) with `rules/profile(.local).md` and `rules/fit(.local).md`. Before the first sync the extension uses the same, built
in. The prompt built from it is the one of before but the line "The panel shows them as one line, 7." (checked against
the sessions of that day). `rules/profile.local.md` is no longer read after that: the profile is edited in the
configuration.

## Phases
1. **The configuration** (done 2026-12-11): the shape, the file and its sync, the prompt built from it, the panel, the
   report, the resume and the dispute presets read it; the first configuration from today's.
2. **Settings screens** (done 2026-12-11; lib/SettingsForm.tsx, lib/ConfigEditor.tsx) with a "?" hint at every field:
   Start (language, what is ready: the key, the companion, the profile, the resumes; what is prepared ahead: docs/hirify.md, docs/forms.md; the file: export, import, reset to
   the built-in one), Access (provider, keys, companion, Hirify, with an API key Gmail's login, Telegram), Profile and filters (profile, fit rules, the
   filters with their properties, strengths, red flags, unique fit, score), Resumes (templates, the question that picks
   one, the Position section), Mail and applications (Gmail label, time zone, the original posting search), Models and
   folders. One "Save" for the settings and the configuration; an edited configuration is checked first
   (`configProblems`, naming each question by its short name: ids unique, rules and names filled, one "not mine",
   templates with a label and a folder) and sent to the companion at once (`saveUserConfig`, then a sync). Ids are not edited: a new question, warning or
   template gets one made of the time (`freeId`), never one a deleted question had (older analyses keep answers under
   it); a warning checked again is the saved one. The templates keep their order (with two, older answers "yes"/"no" name
   them by it); removing a saved one asks. A question's `disputes` are kept, not edited.
3. **First-run wizard and quick start** (done 2026-12-11): the wizard is the settings' fields a step at a time
   (options.html#wizard: language, access, about you, questions, resumes, done with how to use it), opened by the
   background on the first install and from the Start tab; saved with the same Save. The guide: `docs/quick-start.md`
   (English and Russian), linked from the Start tab and the wizard's last step.
4. **Install options and the wiki** (done 2026-12-11): extension only (API key), companion in WSL (`docs/wiki/Install.md`,
   `Установка.md`); releases by `.github/workflows/release.yml` on a tag `v*` (the extension's zip, the companion's
   sources); `homepage_url` in the manifest and the repository's link on the Start tab; the wiki's source in `docs/wiki/`
   with `docs/quick-start.md`, copied by `.github/workflows/wiki.yml` on a push to main (the wiki's first page is made
   once by hand in GitHub's web UI).
5. **Companion on Windows** (postponed, the user's decision 2026-12-11) without WSL (paths, PowerShell, start without systemd). macOS and Linux: not supported
   (no Word).
