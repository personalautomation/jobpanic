# Recorded application forms, and forms prepared ahead and filled in
Only while the panel is open (the user's decision) it records the forms in its tab: the questions, options and answers.
They belong to the vacancy (the user's decision), where `applicationOf` says; kept in the companion's database since 2026-12-16
(`form`: docs/storage.md; `companion/src/forms.ts`); its pages are files by the form's id, `<root>\forms\<id>\` (the user's decision, 2026-12-16: only to look at, large, and the database is copied after each change; linking a form to a vacancy moves no file). A form never makes a vacancy folder: until there is one (and
without an analysis) it waits with no vacancy, and `takeForms` gives it one after everything that makes or joins a folder, and at
the companion's start. Once with a vacancy it stays there, with its first analysis. A form is its record (`body`: sessionId, company and title of the analysis; each field with section, question, type, options, `attrs` to find it again,
and `byUser`: changed by the user, otherwise the site's own value), `page-N` (the markup of each step without typed values: look
here first when a question came out wrong), `after-…` and the requests (below). Read them all (`cd companion && npm run export`,
`forms`; the pages in `<root>\forms\<id>\`: `page-N.html`, `after-….html.gz` gzipped) when learning to fill forms in. A removed vacancy keeps them (its row stays,
marked removed): nothing is written into `deleted\`.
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
- Traps for robots are no fields (the user's request, 2026-12-24; `isTrap` in form-scan.ts, so for recording, preparing, ✍ and filling alike):
  a field a person does not see (see-through, a dot, cut to nothing, off the page, `aria-hidden`, or in such a block), one named as a
  honeypot (`HONEYPOT`), one in sight that says to leave it empty without a condition (`saysTrap`: "If you are a human, ignore this field"). Kept: a choice,
  a slider or a date hidden under its drawn copy or label, a block still fading in, a list's own input, an upload hidden under its button. An "Apply" out of sight is not followed. What
  only the text gives away is the model's (`FORM_SYSTEM`): words addressed to an AI are not followed, "I did not use AI" and the like is left to the
  user, a code word is given only where the field itself asks for it (yellow; one asked only in the ad is named in the reason), a tool the resumes do not name is never claimed.
- The form belongs to the analysis shown when it began, also on another site (the job and its form often differ), but never to
  another LinkedIn job; without an analysis it is saved without one. It waits in `forms` in IndexedDB and goes to
  `/forms` after its analysis, the whole record each time. The panel lists what was recorded ("📝", ✎ = by the user).
- What follows a press, collected to learn later how each site shows that an application was sent (the user's decision, 2026-12-08:
  nothing is concluded from it now, no "sent" mark is set by it; to be compared later with the marks and receipts): every press of a
  button once the form has begun, by the pointer or the keyboard (`presses` in the record: time, text, address; a `submit`
  event right after one is the same press), the files put into its file fields with their SHA-256 (`files`; over 30 MB without it), and, read by the panel
  (`lib/forms.ts`) 2, 10 and 30 s after a press in the frame where it was (or the tab's own when that frame is gone),
  `after-<press>-<s>s.html.gz` (only when it differs from the one before: dedup; gzip, as it is for a script, ~10 times smaller)
  and the requests (the form row's `network` column; `network.json` before the database): the tab's requests from 5 s before to 30 s after (`lib/form-traffic.ts`, `webRequest`, only observed;
  documents, XHR/fetch, pings; without images, styles, scripts): method, address (the path and the query's keys as they are, of its values
  only an operation's name: `op`, `operation`, `operationName`, any case), status, content types, of the body its size, form field names, file names and GraphQL operations,
  never a value. Closing the panel before 30 s loses the rest.
- A field JobPanic filled in (below) has `filled` in the record: the answer it put in; an answer not equal to it was corrected by the user.

## Forms prepared ahead and filled in (the user's decisions, 2026-12-15)
Why: the user should not wait while the form is thought over, nor spend a click on Hirify's contacts. Data enough? The
recorded forms (77, 531 answers then) showed the usual questions repeat (name, contacts, address, the right to work,
sponsorship, pay, notice, how heard, demographics: about 15%) and the rest are each asked once; so the usual ones come
from the configuration's `applicationFacts` (drafted once from the recorded answers, edited in the settings: "Answers for
application forms"), the rest are answered by the model from the facts, the profile, the resumes and the vacancy.
- Which: an analysis scoring more than 50 (`PREP_MIN_SCORE`, the user's "more than half"), however old (the user's
  decision, 2026-12-24: no limit of days any more), or, whatever its score, one the user applies to (the user's decision,
  2026-12-15; not checked against the Hirify window's `passed`): «↗ Откликнуться» in the Hirify window (`prepFor` →
  `wantPrep`, `prepWanted` in storage.local), a click that makes or opens the resume in Word, on any page of the laptop (`prepareCv` in
  engine-client.ts, the same `prepFor`, once the application is stored, so that the vacancy's other analyses are known, not waiting for Word to open it; the user's request, 2026-12-27: the form is ready by the time the changes are accepted), or, for a resume
  opened on the phone or before that, «Принять все правки», wherever pressed (`readyAt` in the
  browser's copy of the applications, `accepted` of `applications` in PrepDeps); one form a vacancy: its analyses
  are one by their application, any application, accepted or not (its `sessionIds`; the user's decision, 2026-12-15), or by their page (`jobKey`: `postingKey` when the posting's address names one job, `namesOneJob`), and only one is: the one the user clicked on (its resume, «↗ Откликнуться»), else, or when that one cannot be prepared (LinkedIn, a letter), the newest that can; the click on the resume counts for them all, as the accept («↗ Откликнуться» of the Hirify window for its own analysis alone); none once
  one of them has its form (ready: a failed or formless try lets a newer analysis try again, never an older one, unless the user clicked on it; a skipped one holds none back); neither sent nor with an outcome (its other analyses of the same page neither, unless the user applies again with one not in that application; else ✍), nor "Later", nor left in the Hirify window
  (`passed` in the companion's Hirify decisions, kept for good, the browser's copy `hirifyPassed`: `passedOver`), not LinkedIn (it fights scraping), not a letter. Each once
  (`preps` in IndexedDB, by the analysis's stable id): ready, contacts, noform, skipped or failed, never tried again by
  itself; one whose answer needs the companion while it is off is not stored, so tried again. `shared/form-prep.ts` (`wantsPrep`), `extension/lib/form-prep.ts` (`prepareForms`).
- «↗ Откликнуться» of the vacancy's page (the user's decisions, 2026-12-18): the page to apply on opens in a new tab in front with its
  panel, linked to an analysis (the page's own, else the vacancy's first with an address, never one kept apart) as one of the same text
  (`openApplyTab`, `OpenedFrom.sameText`: the panel shows it, found by its own address and text, no new analysis, unless its text is a short one of Hirify: docs/vacancies.md), and the form is read in that very tab, no window of its own,
  no reveal, whatever the score (`prepIn` → `prepareInTab`, for the address clicked), its answers kept for that analysis and filled in by the
  panel. Nothing on LinkedIn, nor when the vacancy (any analysis of its application) has a form for that page already; only a form found is kept, replacing its form of another page.
- ✍ in the panel's header, left of ✉ (the user's requests, 2026-12-24; laptop only, once an analysis is shown): fills in whatever form is on the tab
  for the analysis shown, whatever its score or an earlier `noform` (`fillNow` in FormsLine.tsx); a form not prepared on another page than the analysed one only after the
  question whether it is that vacancy's. What is prepared goes in at once (that analysis's, that of the one the tab was opened for or of another in the vacancy's application, or, on the analysed page whose address names one job, an
  earlier analysis's: ↻), every field empty now tried once more, also one the user cleared (`again`), of the required ones and those always filled in only, never a file's. Then the page is read
  (`answerHere`) and its empty fields without an answer, those of a later step or of a form not prepared, however few, are answered (one paid call for at most 80 of them,
  the rest with the next ✍; none when there are none, or only files) and added to the form's answers; the call has the vacancy, the resumes and the answers given before to this form (`before`, `<answered_before>`: the same question under another heading gets the same answer, another entry of a list does not; not what the user corrected on the page); the resume's field is the one known while it is on the page, else the one named among the new fields, else still the known one; a field the model did not know is not asked again. Fewer than three fields
  on a page of no known form (a sign-in, a subscription) are filled in but not kept (the next ✍ asks again for what is still empty), so they never replace the analysis's real form; three or more do, as with «↗ Откликнуться». ✍ presses and follows nothing on the page but the cover letter's "Enter manually" (below; the user's decision, 2026-12-24: an "Apply" may
  send): with no empty field it says to open the form first. On LinkedIn and in Gmail it says it does nothing there.
- A later step at its own address (SmartRecruiters' `…/screening`, `postingKey`) is the same form: ✍ adds its answers to it. On the pages of the prepared form of the analysis shown (or of the one the tab was opened for, or of another in the vacancy's application) the panel does not say that the tab shows another page.
- Forms are prepared one at a time, whoever asks (`inTurn`), so ✍ finds the one the background was just making and does not pay for it again.
- When: after an analysis made in the browser, after each sync, when the Hirify window moves to a vacancy (the analyses the
  companion made ahead are taken in first: `/memory`), and every 10 minutes (`alarms`). One at a time, in the background; what is left is looked for anew before each,
  so one the user applies to goes next and one decided meanwhile is left out.
- Its state is on the settings' Start tab (`lib/AheadStatus.tsx`, `formsStatus`; laptop only): the form on its way, those waiting, how those tried went,
  when the timer looks again. A form follows its analysis, so for Hirify's queue it goes no further ahead than the analyses do (docs/hirify.md: batches).
- Where: a Hirify vacancy is revealed by the background (its own reveal, `hirifyAutoRevealed:<slug>` in storage.local,
  its `hirify.json` only with `auto` once the window shows it: the user's reveal decides the vacancy in the queue, this
  one does not; the window shows it as revealed all the same: contacts at once, "Apply" one click; docs/hirify.md), and its first link not on LinkedIn is the page; only
  contacts = `contacts`. Otherwise the original posting found, else the analysis's own page. It is opened in a tab in the back of the current
  window (`openInBack`; not a minimized window of its own: that took the focus on Windows, the user's decision, 2026-12-18), its frames read with `form-scan.ts`
  (`entrypoints/form-prep.ts`, `lib/form-apply.ts`): 3 or more fields are a form; otherwise its "Apply" button is
  followed (a link opened, a button pressed, but never one in a form, one that may send by itself — "Submit", "Откликнуться" — or a mailto:/tel: link), at most twice. No form = `noform` (a login, Workday's account).
  Parts of the page that load only once seen (`loading="lazy"` of a turbo-frame or an iframe) are told to load first (`wake`): in a tab in the
  back they never would, so no Teamtailor form was found before 2026-12-24; each `noform` of 21-24 December is tried once more (`missedLazy`, the user's decision).
- Which fields (the user's decision, 2026-12-25): every field is answered, but only those the form marks as required (the star, the word, the field's own
  `required`: `required` of form-scan.ts) are filled in by themselves, with ✍ too, and those about the pay always, required or not (its amount, currency and period; the user's decision, 2026-12-27; the answer is always the facts' own expectation, never the vacancy's range, however much higher; the current pay too only from the facts; a cover letter names the pay only when asked for it: the user's decisions, 2026-12-29), and so the gender (transgender or not), the orientation, the race and the veteran status (the user's requests, 2026-12-27; not disability or pronouns), and the country code of the phone where it is a field of its own (SmartRecruiters does not mark it required; the user's request, 2026-12-27), and the education (level, degree, field and years of study; the user's request, 2026-12-27), but not which school it was: its name is filled in only where required, else it has the button. What a field is about the model says with its answer (`about`, `filledAlways`; the user's decision, 2026-12-27: word lists in the code missed wordings and languages; in a form prepared before, these have the button); the cover letter too, below; Greenhouse asks for the race only after "No" to Hispanic/Latino, so it is asked of the model ahead: `withRace`. An optional one that is empty and has an answer gets a button «✍ Вставить» beside it
  (`lib/form-offer.ts`; its hint shows the answer and why, its border how sure it is), which puts that answer in; so in a form that marks nothing every field but those has one. None for a box whose answer is
  "no", nor for a file (the resume goes in, required or not). The buttons are over the page, not in the form (nor in the markup saved), are hidden while the field is out of sight or covered, and go with the panel;
  there are none, and nothing is filled in either, while the tab is at an address that is neither the vacancy's nor its form's (`onVacancy`: the next vacancy of a one-page board may have a field of the same name; the user's decision, 2026-12-25), until ✍ is pressed: so on a form whose steps have addresses of their own too.
- The answers: one call (the analysis's model, effort low; from the browser with an API key, else the companion's
  `/forms/answer`), the rules generic in `FORM_SYSTEM` (every reasonable consent yes, required or not, a candidate account and a consent needed to send too, only optional marketing no: the user's decision, 2026-12-18; a checkbox stating a fact, as right to work or relocation, is answered from the facts; a free text or a cover letter ends with its last fact, no "I would welcome the chance to discuss…", thanks or hopes, in Hirify's letter too, `rules/hirify-cover.md`: the user's decision, 2026-12-25; why the role interests the candidate is still answered when asked; no fit is claimed that the resumes do not show, and what is missing is named only in `why`, unless a free-text question asks about it (in Hirify's letter too, without the `why`): the user's remark, 2026-12-25; a remark about an answer goes to `why`, never into it), at most 80 fields, files never answered by the model (the resume is attached
  by the panel once approved, below; the model names the file field that takes it, `resume_field` → `resumeKey`, the user's decision, 2026-12-15; in the panel's list that field's «приложите файл сами» (`AttachCv`, with the companion; a form prepared before, without `resumeKey`: the field named resume or CV, else the first file field that is not a letter's) copies the path of
  the vacancy folder's resume on a click, its PDF once the changes are accepted (and it was written, `noPdf`), else the .docx copy, with «Принять все
  правки» and «Отклик отправлен» under it in one row; without a copy the click makes it as the template line's link does (the folder, Word), the user's
  decision, 2026-12-15). Each answer has `confidence`: sure, unsure or unknown, and `why` in the interface language; a text is in the language of the employer's page with the form (the user's decision, 2026-12-24: Hirify's ad of a job may be in Russian, the employer's page in English), which the model tells first (`language`) by the text of the pages that led to the form (`form_page`), not by the form's labels, or the vacancy's when they hold little text (a Cyrillic one for a page in another language is asked for once more, only those fields and with the language named, `inRussian`, the user's decision, 2026-12-24; Cyrillic again: taken as unknown, `readFormAnswers`; a form prepared before that with Russian answers to questions in another language counts as not prepared, `wrongLanguage`, so it is prepared again: ahead by the rules above, else on «↗ Откликнуться»); a choice must be
  one of the field's options (`pickOption`), or it is unknown (in a `combobox` it stays, to be typed). Kept in the browser; the ready ones also go to the companion with each sync (`syncPreps` in engine.ts, `/form-preps` in companion/src/phone.ts), for the phone, which shows their answers with 📋 to copy and «Открыть форму ↗» (docs/mobile.md; it prepares none itself).
- Lists drawn only once opened (`combobox`: an input: react-select, Greenhouse, an autocomplete; a list that is a button, as MUI's Select, is not opened ahead; `lib/form-lists.ts`; the user's request, 2026-12-24): reading the form opens each
  empty one as the arrow-down key does, reads its options and closes it (no button is pressed, nothing chosen; ✍ too), so that the model
  chooses among the real ones (all up to 300: a list of countries); one that loads its options while one types (a city) has none, its answer is typed ("Lisbon, Portugal"; so is an answer missing from the options read: they may be a part of a long list) and the list's
  only match picked. Greenhouse opens its lists only on a key or a real click, not on text put in: before 2026-12-24 none was filled in.
  The options are looked for in the list the field names (`aria-controls`), shadow roots inside it too, their text through the slots (`ownOptions`, `optionText`): a question's text is read through slots too (`textOf`); SmartRecruiters draws each so, and before 2026-12-25 its city and country code stayed empty.
- Chrome's autofill over the prepared e-mail (`:autofill`, another address): ours is put back (`keepEmail`; the user's decision, 2026-12-24); one typed by the user stays.
- Filling: when the panel is open on a page whose address is the job's or its form's (`prepForUrl`, `postingKey`: `/apply`,
  `/application` cut off; when the panel shows an analysis, only that analysis's form, by its session id or clientId, or that of the analysis the tab was opened for (`OpenedFrom.id`: the page of Hirify's link whose text differs is analysed apart but is the same vacancy, its form prepared for the Hirify analysis; the user's request, 2026-12-17), or that of another analysis in the vacancy's application (`formPrep` in engine.ts): another vacancy's on the same address is never offered; not prepared yet: asked again every 10 s for 5 minutes, then with a change of a form), the first prepared form found is given to every frame's recorder (`watchForms(...).fill`),
  which fills the required fields and those always filled in that are empty (a list that shows its first option only because it has no empty one, "Barbados dollar" of careers-page.com, is empty until someone chooses in it, and a slider until it is moved; not before the page's `load`, at most 5 s: Contact Form 7 on a cached page resets its form then), each once, also those that appear later (a step, a dialog), matched by key only
  (`preparedFor`: section, question, type and number; the same question in another section, as "Name" of a reference, is another field, left for ✍), with `lib/form-fill.ts` (the native setter and the events React listens to; a
  list is typed into and its matching option picked; a select, radios, boxes, buttons by their options). Each is marked
  with an outline: green sure, yellow unsure or not taken by the page, red not known (only required ones and the resume's field: an empty optional one is not marked; the user's decision, 2026-12-27); a
  title says why. A field the user changes loses its mark; the marks go when the panel closes, and when the form is sent or refused, so that they do not hide the site's own errors (the user's decision, 2026-12-29): on `submit`, and after a press of a button (not one that is a field's answer) or Enter in a field (not one that picks an option) on the browser's `invalid` or a field that got `aria-invalid` (no guessing by the button's words; a form inside a shadow root is seen only by `aria-invalid`); a field with `aria-invalid` at any other time loses its own mark at the user's next action; the panel's list keeps every answer with its why. No button of the form is
  ever pressed (but the cover letter's "Enter manually", below). The panel shows "✍" with the counts and every prepared answer with its why.
  The resume (the user's decision, 2026-12-15: approved by the user, so attached): once its changes are accepted
  (`readyAt`, «Принять все правки» wherever pressed: each accept in this browser tells every open panel, `onAccepted`, one on the phone is seen when the panel reads the application again; also while the form is open; while there is no PDF, asked again for about 3 minutes, `RESUME_AGAIN_S`: the companion tries the export again meanwhile, `PDF_AGAIN_S`), the panel gets its PDF from the
  companion (`/sessions/:id/cv/pdf`, by the prepared form's own analysis, never another vacancy's shown in the panel; its folder found as the accept finds it: only that PDF and
  only when it is newer than the .docx copy, since a failed export leaves an older one; none before or without a
  folder) and the recorder puts it into the resume's file field (`resumeFieldOf`, by its own key only: a question such
  as "Attach" may be the letter's too; `attachFile`: a DataTransfer and the change event, as a file dropped; the
  record has its name as the field's answer), marked green, and the panel's ✍ line says «📎 Резюме вложено» (applytojob.com hides its file field, so the page does not show it); a field with a file already is left, but the PDF of a later accept is always put in, whatever is in the field then (the user's decision, 2026-12-22: many sites empty the field once they took the file, so what they have cannot be seen; two files or the user's own replaced is accepted): into the input used before, else the field of its key, now or when it is back; when that input is gone and the form has more file fields of that name (the letter's), it is not put in and the 📎 line goes. Only while the tab is on that vacancy's page or
  form (`prepForUrl`): when it leaves, the pages drop it and take the file they put in out of its field (a one-page
  board shows the next vacancy in the same page), and it is sent again when the tab comes back (fetched only on such a
  change, not on each change of the form); a form at an address not tied to the vacancy gets none
  (as every field there: until ✍). Before the accept, the field stays red with the
  copy of the path.
- The cover letter (the user's request, 2026-12-27): its field is the one the model names so (`about`; a file field, and any in a form prepared before, by its name; `letterFieldOf`: a text field, else a file one that does not take the
  resume too; a general "Message" is none, the model answers it) and takes the letter of the vacancy's folder (docs/resume.md) by itself, required or not.
  The panel asks for it (`attachLetter` in FormsLine.tsx) whenever it asks for the resume and once the panel has it (`onLetter`); not only after the accept. A form that requires a
  letter has it written whatever the score; before the vacancy has its resume the field has the form's own answer, replaced by the letter unless the user
  changed it. One in the other alphabet than the form's language gets a second letter in that language, `Cover letter (en).txt` (`letterFor`).
  A text field gets the text, yellow; one whose `maxlength` is too short, the form's own answer. A file field with a button that gives a text field in its place ("Enter manually" of Greenhouse, "Write it here instead": `asTextButton`): that button is
  pressed, the only one of a form JobPanic ever presses while filling it in, and the text goes there (the user's request, 2026-12-27: as text wherever the form allows it). Any other file field: never without the user having seen it, so a dialog on the page
  (`lib/form-letter.ts`, a closed shadow root, as the buttons) shows the text, to correct too (the correction goes only into the file attached); "Attach" makes a PDF of it (Helvetica; a
  `.txt`, marked yellow, for Cyrillic, which that font lacks), "Do not attach" or Esc leaves the button «✍ Вставить» there, which opens it again. Asked once. When the tab leaves the vacancy, or the letter is no longer in the folder (⇄, deleted), it goes from the form: the text unless the user changed it, the file as the resume's does.

