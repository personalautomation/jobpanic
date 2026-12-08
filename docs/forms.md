# Recorded application forms (to learn to fill them in; filling is not built yet)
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
- What follows a press, collected to learn later how each site shows that an application was sent (the user's decision, 2026-12-08:
  nothing is concluded from it now, no "sent" mark is set by it; to be compared later with the marks and receipts): every press of a
  button once the form has begun, by the pointer or the keyboard (`presses` in form.json and form.md: time, text, address; a `submit`
  event right after one is the same press), the files put into its file fields with their SHA-256 (`files`; over 30 MB without it), and, read by the panel
  (`lib/forms.ts`) 2, 10 and 30 s after a press in the frame where it was (or the tab's own when that frame is gone),
  `after-<press>-<s>s.html.gz` (only when it differs from the one before: dedup; gzip, as it is for a script, ~10 times smaller)
  and `network.json`: the tab's requests from 5 s before to 30 s after (`lib/form-traffic.ts`, `webRequest`, only observed;
  documents, XHR/fetch, pings; without images, styles, scripts): method, address (the path and the query's keys as they are, of its values
  only an operation's name: `op`, `operation`, `operationName`, any case), status, content types, of the body its size, form field names, file names and GraphQL operations,
  never a value. Closing the panel before 30 s loses the rest.
