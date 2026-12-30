# Earlier applications to the same company
The panel says when applications (status applied, except this vacancy's own) were sent to this company, and what each sent resume
changed against its template: `previous.sent`, `companion/src/cv-diff.ts`. The docx files are compared, never
`changes.md`: the user edits the copies in Word too. Everything from the "Position" paragraph on is left out (the
user's decision); renamed job titles are shown. The template's lines at the time of the copy are in the database
(`vacancy_master`, written by `prepareCv`); older folders are compared with today's master, and the panel says so if it
was edited after the copy. A resume that cannot be compared gives its reason, never an error of the analysis.
Same company = `sameCompany` in `shared/company.ts`: the whole name without legal forms and "Group" at the end,
or the other's abbreviation in brackets (BCG); never a part of the name, never a name that may be no name (`UNSURE`,
a short list of words, not to be grown: when a match is not certain there must be none, the user's decision). The other names
the user gave a vacancy (`companies`, docs/dashboard.md) count as its name (`shareCompany`).
The name in the vacancy's own application (it may be corrected by hand) counts beside the analysis's; the original posting's
analysis sets it there (never an aggregator's: an agency). Without the companion
(`link: 'offline'`): the same list from the last copy of `/history` and the waiting marks, without the resume changes.
Only the application shown as this vacancy's own is left out of the list; one sent for the same vacancy from another folder
is in it whatever its company (with the companion). When unsure, it stays (maybe of this same vacancy,
without the companion maybe twice): a sent application must never be shown nowhere (the user's decision).
