# Resume tailoring (v2)
The master resumes: one .docx in `masterCV\PM` (standard) and one in `masterCV\Director` (PMO), any file name, the same in both
(the user's layout, 2026-12-08: the file sent never says PMO). The template is the folder: `masterFile` in the application is
the path in masterCV ("Director/CV_X.docx"); an older application names a bare file, its template by "PMO" in the name
(`templateOfFile`, `masterPath`).
On the q8 link click (`companion/src/cv.ts`), a fresh copy of the master resume is edited as Word
tracked changes (author JobPanic, `companion/src/docx-xml.ts`, pure XML edits, tested):
the title line "Name | Role" gets the clean position (`vacancy.position` from the model, fallback
`cleanPositionTitle`), cut to its standard name (`standardTitle`; the user's decision, 2026-12-24: "Engineering Manager, Error Tracking" -> "Engineering Manager", "Senior Manager, Software Engineering" -> "Senior Software Engineering Manager"; one the user typed on the vacancy's page stays as typed; the job titles below still go by the whole position); the "Position" section (bold paragraph at 20 pt + plain text, appended at
the end) gets text B when the resume lacks more than `positionMinKeywords` (setting, default 15) of the vacancy's specific keywords
(`position_section.missing`, step E in rules/ats-text.md: tools, methods, certifications, domains that the q8 master has in no form, synonyms counted as had,
generic words never counted, also ones the candidate does not have; listed by the model, counted by the code; the user, 2026-12-24; `positionWanted`, the list in changes.md;
an analysis before that goes by all its keywords and the model's own answer), otherwise an
old section is deleted; the summary gets an industry clause (`summaryClauses` by a strength's id: q6 pharma, q7_crypto,
q7_banking, lines 7 to 9; only when its strength is yes with confidence >= 50%, the most confident, crypto winning over
banking by `summaryClauseWins`; `summaryIndustry` in cv.ts) inserted right after an anchor, as one pinpoint insertion — anchors and clauses
in `rules/cv-tailoring.json`, keyed by the template's id (docs/config.md). When a strength of `aiTitleSuffixesWhen` (q4, AI, line 5) is yes, `aiTitleSuffixes` are appended to the 1st and 2nd job
titles (Heading2 paragraphs after the "Experience" heading — by structure, never by title text),
formatted by `aiTitleSuffixFormat` (not bold, 10 pt) on top of the title run's own formatting.
For the templates in `renameTitles` (standard: 2) the same first job titles are renamed to the core of the vacancy's position
(`coreTitle` in cv.ts; the user's practice from 100 applications, 2026-12-08): "Senior " + [AI] + [Technical|Tech|IT] + one family word
(Project, Program, Product, Delivery, Release, Account, Integration, Operations) + Manager or Lead; Coordinator becomes Manager.
The position is cut into pieces at a dash, comma, colon, bracket, "&" and "and", and the first piece with a core is kept (also one
in brackets: the user's choice, 2026-12-08). In it, qualifiers (Regional, Onboarding, Support, LIMS, Payment, Quality…), levels (Staff,
Principal, Lead, Associate), Senior inside the position ("Tech Projects Senior Manager") and what follows the role word or a "/" after it go;
a Tech, Technical or IT Manager without a family word is a Project one ("Payment Tech Manager" -> "Senior Tech Project Manager"; the user, 2026-12-08). "AI" only in the 1st title (SClaude, the user's own tool) and only
when an AI word (AI, Agentic, GenAI, ML, LLM) stands before the role word; the 2nd (a real past employer) gets the plain core. "/" alternatives
(`splitAlternatives`): next to Project or Program, Product and any other alternative are dropped, Project and Program split between the 1st
and 2nd title. No family word right before the role word (AI Engagement Lead, Scrum Master, Head of…, Director…):
the titles stay as in the master and the panel says so under line 10 (q8) (`titleEditsFor`), unless the role is close to a CTO or an
engineering manager or lead (`technicalTitles.standard`, the same triggers as below: Engineering Manager, Head of Product Engineering, a Tech Lead):
then both become "Senior Technical Program Manager"; such a role with a core gets Technical in it when it has no Technical, Tech or IT
("Engineering Project Manager" -> "Senior Technical Project Manager"; the user, 2026-12-08), but technology or architecture after the core, in brackets
or after a dash, comma or colon, is the area and adds none (a Chief Technology Officer there still counts; "Project Manager (Change & Technology Governance)" -> "Senior Project Manager"; `withoutTechArea`; the user, 2026-12-27). For the templates in `technicalTitles` (PMO),
when the role is close to a CTO, an engineering manager or lead (the position names CTO, chief technology officer, engineering, a tech lead,
a technical director, technology, an architect or architecture, head/director/VP of tech or R&D; the user, 2026-12-08; a technology or architect role never when commercial:
sales, presales, partnerships, technology transfer, business development, marketing, account (CTO, engineering, a tech lead, a technical director, head/director/VP of tech or R&D count always); Technology after a domain such as Health or Financial is the domain), the 1st title becomes "CTO" (not CEO) and the 2nd
"Senior Technical Program Manager", or "Senior Technical Delivery Manager" when the position is about delivery too (the user, 2026-12-08), and the summary's
first words "Director, Head of PMO, Project Director and Senior Project Manager with over (15 years)" become "Manager with technical background and over" (`summaryStart`; the user, 2026-12-25; words not found in the master: said in changes.md); otherwise, for those in `deliveryTitle` (PMO) only
the 2nd title changes: to "Senior Delivery Manager" when the position is about delivery or professional services.
Suffix first, then the rename, so the
two insertions never nest.
In bold (the user's request, 2027-01-01): the specific key words of this vacancy where the resume has them, and the proof (best with a number) of what it is about in particular, so that a recruiter sees them at a glance: mostly 4 to 8, 10 at most (`MAX_BOLD`), the most
important first. Technologies, tools, methods, certifications, kinds of client, domains it names, AI too though nearly every vacancy names it now; never the general duties of the role (teams,
stakeholders, several projects). The model chooses in the analysis itself (`highlights`, step G in rules/ats-text.md, from the step A keywords): the key word or the matter, and the phrase of the q8 master that
proves it best, copied from it. For an older analysis, or the other template taken by hand, `boldThemes` in `rules/cv-tailoring.json`:
14 themes, each with a regex for the vacancy's keywords and position, the strengths that count, and the phrases of each template; `boldFor` in cv.ts weighs them
(a keyword 1, the position 2, a strength 2), the general duties of a manager (`anyRole`) only when the position itself names them. A tracked change of formatting alone (`boldPhrases`, `w:rPrChange`), made after the other edits;
Word shows the bold but marks no change there (`ShowFormatChanges` off in `open-review.ps1`; the user's request, 2027-01-01), and "Принять все правки" accepts these too;
it goes to the first place where the phrase is not bold yet; one bold everywhere does not count, one not found is named in changes.md, where each has its quality beside it.
Tracked changes must stay minimal: only the changed characters/words.
`changes.md` in the vacancy folder says what changed and why. An existing copy is not touched again, except one built from an older analysis and not yet accepted or
sent (`cvSessionId` in the application): a re-analysis rebuilds it on the next q8 click (not the source tab's own analysis, `sourceOf`):
the old copy and its changes.md move to `old\` (with the vacancy's text it was built for, written there as `vacancy <tag>.md`:
it may have been edited by hand), position and master are decided again from
the new analysis, the vacancy's text (`vacancy_text`, in the database) is replaced by the new analysis's. Rejecting all changes must give back the master exactly.
A copy of an application sent is never built again: the q8 click opens it and says when it was sent. To apply once more (the vacancy posted again, or analysed again after the
sending) there is «＋ Новый отклик» under line 10 (q8) (the user's decision, 2027-01-01; `companion/src/again.ts`, `analysedAfterSent` in shared/marks.ts): the analyses made after the sending go, with their
addresses, text and forms, into an application of its own (`again`), with a fresh resume, not sent; the one sent keeps its folder, resume, date, letters and notes.
Only by the button: an analysis by itself joins the application sent, as before.
The small red "⇄Dir" / "⇄PM" right before the answer in line 10 (q8), always on its line (`template` in `/sessions/:id/cv`; not shown once the application is sent, and refused then)
does what the q8 link does, from the other template. The choice is `chosenTemplate` in the application: it wins over q8, also
of a newer analysis, until switched again; line 10 (q8) then shows the user's ("Dir ✓ выбрано", the model's answer in its tooltip; the user's request, 2026-12-24), the copied report the model's. An existing copy, accepted too, moves to `old\` with its
PDF and changes.md; the new one is built from the same analysis (`cvSessionId`), with the same position and vacancy text, unless the panel's is newer.
Word is driven via COM from Windows PowerShell (`companion/src/word.ts`, scripts written to
`%TEMP%\jobpanic`): `open-review.ps1` opens the copy with All Markup, the vertical Revisions pane and
the Review tab (UI Automation, id `TabReviewWord`; never by keys: Alt+R does nothing with the Russian keyboard) and the English keyboard (both best effort); `accept-all.ps1` = Accept All Changes and Stop Tracking + save + a PDF next to the copy (same name, overwritten on every click, best effort, tried 5 times 2 s apart, then again after 15, 30 and 60 s (not when the copy open in Word was edited since: the next click's): when it cannot be written (held by a viewer) the accept still succeeds, the panel says «PDF не обновлён» next to the button and the journal has Word's reason; moves to `old\` with the copy)
(panel button "Принять все правки" under line 10 (q8), next to "📨 Отклик отправлен"; it turns pale green with ✅ when done, no longer a call to act; then Explorer opens the folder with the PDF selected and its path goes to the clipboard, for the application form, as 📋 copies it: the .docx is open in Word, and Chrome's file dialog refuses it, "This file is in use"; the .docx only when no PDF was written, `noPdf`). After accepting and saving in Word no "JobPanic" trace is left
in the file (verified: no people.xml, core.xml author/lastModifiedBy stay the user's).
The PDF follows the copy (the user's decision, 2026-12-18; `companion/src/pdf-follow.ts`): a copy accepted and edited after it
(Word on the phone through OneDrive, docs/mobile.md, or Word here) is newer than its PDF, and once a minute the companion runs
`accept-all.ps1` on it again once it has been left alone for 3 minutes (Word on the phone saves as it goes; two writers of one
OneDrive file make a conflict; the script saves the copy only when it changed it, and closes a Word it started unseen; a copy
open in Word here waits until it is closed (asked every 2 minutes), Word's copy in memory may be older); a PDF Word could not write is tried again after 10 minutes; not
after "Отклик отправлен" (that PDF is the one sent). Never add a
customUI part to the copy: Word keeps it on save, and it would be a trace.

Retrospective: the rules were checked against the user's real applications on 2026-12-08 (107 applications: the proposed
edits kept, the titles changed by hand), again on 2026-12-24 (applications from 2026-12-08 on; the score and the forms too). The next one,
about 2027-01-24: the employers' answers by template (PM, Director), the score, the Position section.

## The cover letter (the user's request, 2026-12-27; GitHub issue 3)
Once the vacancy has its copy of the resume and is not sent, a score of 70 or more (`COVER_MIN_SCORE` in `extension/lib/CoverLetter.tsx`; the user's own
score, `lib/MyScore.tsx`, wins over the model's while it waits for the review) makes the panel ask for a letter by itself; below it there is a button. So nothing is paid for a
vacancy the user passes. `/sessions/:id/cover` (`companion/src/cover-letter.ts`): the model of the saved settings writes it from the master resumes (the template
in use named as chosen), the profile, the vacancy's text and `rules/cover-letter.md` (a `.local` copy wins), into `Cover letter.txt` in the vacancy's folder. A file there
is never written over: the user edits it there, or deletes it to have it written again. A resume of another template (⇄) sends it to `old\` with the copy it was written for. The panel shows and copies it, read again when the mouse comes to it; the form of the application takes it by itself (docs/forms.md), Telegram and the e-mail do not.
The style is the user's (2026-12-27): very short, not like an AI's, one line on who the candidate is and two or three "- " items of real things done; their own letter is in
`rules/cover-letter.local.md` (not in git): copied whole when the vacancy names AI anywhere, else a model of the voice. PMO is named only for a vacancy about it (the user, 2026-12-27). The pay is named only when the vacancy asks the letter for it, the profile's figure, never the vacancy's range (the user, 2026-12-29; Hirify's letter and the reply to a recruiter the same). Nothing the resume does not say: an item made to fit better by an invented circumstance was seen in the first tries.
Hirify's own letter (docs/hirify.md) shares `writeLetter` and has its own rules.
