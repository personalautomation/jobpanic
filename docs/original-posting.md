# Original posting search
Before any analysis: a LinkedIn post's own page (`/posts/`, `/feed/update/`) that names one vacancy by its link is never
analysed; the panel takes the tab there and analyses the vacancy's page (the user's decision, 2026-12-08). The links: those of
the post itself, its text and link card (LinkedIn's redirect decoded; never the comments or the page around); of them the one
to an ATS, else the only one (often lnkd.in, followed to the page itself). Any other mix, a selected text, or a post analysed
earlier (recalled, or the tab opened from its analysis by «↗ Откликнуться», compared without the role in its address: it keeps its folder, status, marks) and the post is analysed as before; so is it when the link stops on
any LinkedIn page that is not a job (lnkd.in, the page before an outside link, a login: the tab comes back). A lone link that is plainly a site's home page (acme.com; not an ATS's, nor one behind lnkd.in) names no vacancy: the post stays. `postLinks` in extract.ts, `postJobLink` in shared/urls.ts.
After each new analysis (setting `findSource`; not in a tab opened from another analysis, `openedFrom`), right after the answer is shown and without waiting for the companion to save it (a repeat: only once the companion says it was not searched), `extension/lib/source.ts`: step 0 ATS host = already the
source (`shared/urls.ts` isAtsHost); step 1 LinkedIn external apply link (`extract.ts` applyUrl);
step 2 the company's ATS boards (`extension/lib/boards.ts`, no model, no companion): looked up in the vendored
company→board tables (`extension/public/ats-scrapers`, MIT, 9 ATS; a Workday board that refuses
the browser is asked by the companion's `/source/workday`, with curl, and skipped without it. The user's Chrome got 5 of
5 boards, a headless Chromium 1 of 5 (429): never judge Workday by a headless test), else slug
guesses on Greenhouse/Lever/Ashby/SmartRecruiters/Workable; competitors and API notes: docs/competitors.md; step 3 web search by Claude (a separate short prompt, not a
continued dialogue: other tools and schema would miss the cache; from the browser with an API key, else `runStructured(..., { web: true })`; setting
`sourceWebSearch`; its own model `sourceModel`, default claude-haiku-5-5, older web tool versions for Haiku). Every candidate is opened in a background tab and compared by text
(confident: similarity >= 0.8, or >= 0.5 with title overlap >= 0.5). Confirmed on the same site, or
this very page named by a board, or by the web search when it is on the company's own site (`isCompanySite`) =
already the source; otherwise a new tab opens with its own panel, which runs a
fresh analysis linked by `sourceOf` to the aggregator session: one application folder lists both and their addresses,
whichever page it was made from. `vacancyGroup` = the analyses joined by links and equal addresses, in any number of steps;
`applicationOf` is the only lookup of an analysis's folder, for the panel, its buttons and the vacancy's page: the one that
lists it, else has its address, lists one of its group, has its text, lists a copy of one of the group. (History rows
only use the lists in the application.) Unconfirmed candidates are plain links, never linked (but a link Hirify gave for the vacancy, below its `byLink`). What a tab was opened from is in `storage.session` by its id (`openedFrom`), not in the panel's path (a click on
the icon sets that again), and counts only while the tab shows that posting. An analysis made since the tab was opened (`since`,
in the browser and in `/analyze`, `/repeat`) is a repeat (any earlier one too when the analysis it was found from was made from the
employer's own text, a Hirify original: `sameText`, the user's decisions, 2026-12-03: then that analysis is the repeat, looked up by its
address and text whatever the texts' similarity, since Hirify says they are one; but one of a text under 200 characters gives way to a fuller page, docs/vacancies.md; and an analysis of this page made since the tab was opened, by «Проанализировать заново», goes before it, and a text selected on the page is looked up as it is), and one on its way is joined, so opening the panel again pays nothing; «↻ Проанализировать заново» has no `sourceOf`, nor has a text selected in a LinkedIn post opened from one of its roles (it may be another role, another vacancy). Result
saved as the analysis's `source.json` (in the database, docs/storage.md) and shown again on repeats. What is found in the browser waits in its own queue
(`searches` in IndexedDB): the paid web search as soon as the model answers (closing the panel does not lose it, and it
is not paid for twice), the result when the candidates are checked; `/sessions/:id/source` takes either, more than once.
The companion's `/source/candidates` pays once per analysis too (`searchOnce`, by the stable id: the search on
its way, else the saved `source-web.json`; the session is looked for again at the end, it may be saved meanwhile; one that ends
before its analysis is saved is not kept). When the companion is needed and off, nothing is saved: the next ↻ or panel searches again.
