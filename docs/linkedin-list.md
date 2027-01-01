# LinkedIn's job search analysed ahead (the user's request, 2027-01-01)

- While the panel is open on `/jobs/search-results/` (laptop only), every vacancy of the page is analysed, its next pages
  too, and each score is put on its card (attributes drawn by CSS, as LinkedIn redraws its cards): green from 60, orange
  from 40, red below; `…` on its way, `?` failed. The line above the analysis counts them, with "Stop" / "Go on".
- The cards: `[role=button][componentkey="job-card-component-ref-<job id>"]` (2027-01). The page is read every 3 s, and one
  vacancy is begun each time, at most 3 at once (the API from the browser) or 1 (the companion's `claude -p`).
- Not analysed here: one known already (by its address or its text: its score is shown), one marked "Applied" (in English only), and
  the one the panel itself is analysing. The vacancy open on the page goes first.
- The page holds the text of the open vacancy only. The others' comes from the public `/jobs/view/<id>`, asked for without the
  user's login; the card's own lines (the place with "Remote", the pay) go into the header, the public page lacks some of them.
  After a dozen or so LinkedIn answers 429 for a long while: tried again every 5 minutes, and the line offers "Open the
  vacancies in tabs": one background tab at a time, with the user's login, closed once read. Only on that click, for this
  panel: LinkedIn sees those views as the user's and may limit an account for automation.
- A closed vacancy (LinkedIn leads to a search instead) fails that one only; one refused goes after the others. "Stop" lets go also of those being read: only those already with the model are finished.
- The pages as they came are kept for a while, to tune the reading by when LinkedIn changes its markup (the user's request, 2027-01-01): the newest 200 in
  `~/.cache/jobpanic/linkedin` (companion/src/pages.ts; `/pages`): each public page with its HTTP status (refusals too), each read in a tab, and the search itself
  once an address, also when no card was found on it. The first line is the address it ended on. Look there first when a description, a card or a score is wrong; the page of
  a vacancy analysed in the panel is in its session (`page.html`). Without the companion nothing is kept.
- An error of the model (the key, a limit, the companion off) stops the list; "Go on" tries again.
- Such an analysis is `ahead` (as the Hirify queue's, docs/hirify.md): in the handoff, the meta and the browser's row, off the
  dashboard and History until the panel shows it (`shownNow`: pressing ↻ on the opened vacancy, a repeat that costs nothing).
