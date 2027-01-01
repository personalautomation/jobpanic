# JobPanic on the phone (the user's decisions, 2026-12-17/18)

The whole extension on the user's Android phone, as far as a phone allows. The laptop is on, the companion runs and
Tailscale is on (the user's word): the phone always works through the companion. Plan: `~/.claude/plans/jobpanic-mobile.md`.
Variants weighed (2026-12-18): a separate mobile UI (two interfaces to keep), the laptop's Chrome driven from the phone
(may be added later for LinkedIn only), a cloud server (no: no servers), a Telegram bot (no: no Bot API). Chosen: the
extension's own pages built as a website.

## Access
- `tailscale serve --bg --https=7878 http://127.0.0.1:7878` (once; it persists): `https://<node>.ts.net:7878`, the
  tailnet only (the node's root `/` is another service's). The companion still listens on 127.0.0.1.
- A request through serve carries `Tailscale-User-Login` (`viaTailnet` in `companion/src/phone.ts`): it passes only with
  the pinned login (`~/.config/jobpanic/phone.json`, the first one; delete it to re-pin) and from the app's own address.
  A request made on the laptop is checked as before (`allowed-origins.json`).
- `fromPhone(c)`: nothing is opened on the laptop's screen for the phone (Word on the q8 click, Explorer on accept).

## The app (`extension/web/`, `npm run build:web` into `.output/web`; `build:win` makes it too)
- The pages of `entrypoints/` built by Vite with `base: /app/`, served by the companion at `/app/` (`dashboard.html` is
  the start). The same code: `web/vite.config.ts` puts `import { browser } from 'web/browser.ts'` into every module that
  uses `browser.*` (as WXT does), and defines `ON_PHONE` (`lib/platform.ts`) true; it is false in the extension.
- `web/browser.ts`, the extension's API as the pages use it:
  - storage: local in IndexedDB (`web/kv.ts`), its changes to the app's other pages over a BroadcastChannel; session in
    the phone tab's sessionStorage (as Chrome's, gone with the tab);
  - no background: the engine (`lib/engine.ts`) runs in the page that asks; at a page's start what the background does
    at its own (the log of problems sent, a sync);
  - the paid calls (`analyze`, `web`) are left to the companion, as when the API refuses the browser: a page left for
    another app may be stopped, the companion finishes them. The chat streams in the page (its turns are kept anyway);
  - the settings are the companion's copy (`/settings/saved`, keys included) over the phone's own, the companion's address
    the page's;
  - tabs (`web/tabs.ts`): the panel's tab (`VACANCY_TAB`, 1 for a link shared) is its vacancy; a tab opened in the background (the original posting's candidates,
    Hirify's other links) is a page the companion fetched, in a hidden frame; Chrome's "complete" and webNavigation's
    "committed" come when it is there; brought to the front (the original posting found) it is opened in place as the
    panel on its address, under the tab's own id (what it was opened from is found by it, as in Chrome). A page of the app opens in place (the phone's Back returns; writes on their way are
    waited for; a page that would ask "Leave site?", as the Hirify window holding an undecided vacancy, opens it in a
    tab of its own instead, its sessionStorage going along; one the phone refuses, the tap's activation spent, in place, asking), the waiting page of a Hirify original as the panel on it, a window of its own (an earlier application)
    too; another address in front is a new browser tab; a link in the panel that moves the job tab on the laptop opens as
    a link;
  - cross-origin fetches the browser cannot make (Hirify API, ATS job lists, the vacancy's page) go through the companion's
    `/proxy` (the phone only; `web/proxy.ts`): https only, never an address of the laptop or its networks (the name
    resolved, its addresses checked: `outside`), each redirect checked before it is followed; the page decoded in its charset. The Anthropic API is called directly;
  - side panel, windows, form scripts: nothing; webRequest, alarms: undefined (the code checks them); the forms' recorder
    and the forms prepared ahead do nothing when `ON_PHONE`.
- No connection says why (the user's request, 2026-12-20): without Tailscale on the phone the tailnet's name is not found
  and the request fails at once (under 2.5 s); a laptop asleep or off is silent; a companion that is off, `tailscale serve`
  answers with 502. A page of the app says it in its "no connection" (`phoneOffline` in `lib/companion.ts`); a page that
  does not load at all, the service worker answers with a page of its own (both languages, the phone's first: the setting
  cannot be read there) in place of the phone's "cannot connect to the site".
- An installed PWA (`web/static/manifest.webmanifest`, a service worker that keeps nothing) with a share target, full
  screen without the status bar (`display: fullscreen`, the user's request, 2026-12-18).

## Analysing a vacancy
- "Share" in LinkedIn, Chrome, Telegram… → `share.html` (the link, else the first link in the text) → the panel,
  `sidepanel.html?tabId=1&url=…&text=…`. A vacancy is known by its address, so a text needs its link: shared without one,
  or opened by itself (🔎 «Разобрать вакансию» on the dashboard), the page asks for the link, the text optional.
- The panel's "tab" is the vacancy (`web/tabs.ts`): the companion fetches the page, scripts, links and frames dropped,
  it is laid out in a hidden sandboxed frame (no script of it runs; its CSP loads nothing, so the phone asks the site
  nothing), and the extension's own `capturePage` (found by its
  name: the build is not minified) reads it with the frame's document and the page's address in place of its globals.
  The text shared, when long enough to be the vacancy (300+ characters without links), is put into the frame and
  selected: the capture takes it as a selection. LinkedIn without a login: `.show-more-less-html__markup` (lib/extract.ts);
  it often answers 429, then the panel says to share the selected text.
- Then everything as in the side panel: a repeat at once, the analysis by the companion, the original posting looked for
  (its candidates in background tabs, above), a Hirify original revealed and checked, marks, the resume, letters.
  The score's card opens only when asked (no job page beside it; it would cover the answers).
- The Hirify queue's window: the vacancy and the panel do not fit side by side, so on the phone they are tabs,
  «Разбор» (the panel with its buttons, first) and «Вакансия» (the text); each keeps where it was scrolled to, a new
  vacancy starts on «Разбор», both at the top (the user's request, 2026-12-18; `HirifyWindow.tsx`, `web/phone.css`).
  The third, «Отклик» (the user's request, 2026-12-18), is where one applies, so the row has no "↗ Откликнуться" on the
  phone (`ApplyTab.tsx`). Opening it is that click: made once the tab is shown on a vacancy analysed (the tab chosen
  belongs to its vacancy, so → to the next one never makes it there), it reveals on Hirify (the first time takes one reveal;
  an original the search found needs none) and decides the vacancy revealed once that worked (a failed reveal decides
  nothing; «↻ Ещё раз»). Then, at once: the employer's site inside the tab when it lets itself be framed (the companion's
  `/proxy` says so, `frame`: every frame-ancestors with `*` or `https:`, else no X-Frame-Options DENY/SAMEORIGIN; a page that
  answered no page, or a check that failed, is not known and asked again next time), else a button opening it in the browser; above it its host ↗, «Отклик отправлен» (goes on to the
  next vacancy, as one sent from the laptop's tab) and the answers of a form the laptop prepared ahead (read from the
  companion by either id of the analysis, every 20 s for 5 minutes until there; the phone prepares none). Telegram or e-mail
  contacts: «✈ Отправить» there (once the resume's changes are accepted; before, the contacts as t.me / mailto links and
  what to do first). Neither link nor contact: the application on Hirify itself (`HirifyApply`). The
  original's page is not checked or analysed there (the laptop's tab does that); only whether it can be framed. A site known
  before the tap (found by the search, revealed before or by the last tap) and not framable is opened in the browser by the
  tap itself, once for the vacancy (`useSiteOutside`; the user's
  decision, 2026-12-18: a browser opens a site only on a tap). The frame is sandboxed without top navigation (dialogs, forms, windows of its own allowed): the framed
  site cannot move the app's page. The check is the companion's request, not the phone's: a site may answer the two
  differently (a bot check), so a blank frame can happen; the host ↗ above it opens the site anyway.
  The check stays simple (the user's decision, 2026-12-18): its rarer cases are not chased, the host ↗ is the way out.
  The counter reads «осталось N · i/M» (a narrow screen cuts the end); the score's card, opened by a tap on the ring,
  spans the screen under the tabs on «Разбор» and is hidden on «Вакансия».

## What the phone does otherwise
- Resume: the q8 link builds the copy on the laptop (no Word opens). When the root folder is in the user's personal
  OneDrive (synced by it on the laptop; the user's decision, 2026-12-18: optional, each user's own OneDrive), the line
  offers «📝 Открыть в Word» (in a new tab: the Hirify window would ask "Leave site?"): `ms-word:ofe|u|https://d.docs.live.net/<cid>/<path>` (`cvWordLink` of the application,
  companion/src/onedrive.ts, the account read from Windows' registry), Word on the phone edits the copy itself and OneDrive
  brings it back when the document is closed (a copy already accepted gets its PDF made again by itself, docs/resume.md) (tested 2026-12-18; a .docx made by hand opened read-only, Word's own did not).
  Otherwise the copy is there the line offers «⬇ .docx»
  (to Word on the phone, `/sessions/:id/cv/file`) and «⬆ Загрузить исправленный» (below); either way «Правки ↗», the vacancy's page in a tab of its own (the Hirify window
  holds an undecided vacancy: leaving it asks "Leave site?"), with the changes and ⬇ .docx / ⬇ PDF.
  «⬆ Загрузить исправленный» (there and on the vacancy's page, `lib/CvUpload.tsx`, without OneDrive) sends the copy edited in Word on the
  phone back (`/sessions/:id/cv/upload`, a .docx only): the one it replaces and its PDF go to old\, changes.md stays, and
  the copy is not accepted until «Принять все правки» again (the PDF is made then; the user's request, 2026-12-18). «Принять все правки» runs Word on the laptop as before.
- Forms: no recording or filling in the web app (the phone's own app fills them in Chrome: docs/android.md). The forms prepared ahead by the laptop's browser come through the companion (docs/forms.md)
  and are shown with 📋 at each answer and «Открыть форму ↗», and beside it «💻 Заполнить на компьютере» (the user's
  decision, 2026-12-20: an option, the copying stays): `/sessions/:id/fill-on-laptop` (companion/src/phone.ts) gives
  the laptop's Chrome, through PowerShell's `Start-Process chrome`, the address `sidepanel.html?fill=<form>&id=&page=<the
  analysis's>`; that page opens the form in a tab in front (`openFillTab`, lib/source.ts, linked to the analysis as
  «↗ Откликнуться» does) and becomes its panel in a tab of its own behind it (`?tabId=…&phone=<id>`: Chrome opens a side
  panel only on a click), which fills the required fields, the pay, the address, the start date, the phone with its country code, the education (not the school's name) and the gender, orientation, race and veteran status in, puts the buttons «✍ Вставить» beside the others and attaches the resume as always, and tells the companion
  (`/fill-on-laptop/state`: opened, the counts, the resume; kept in memory). The phone asks `/fill-on-laptop/status` every
  3 s for 3 minutes and shows it. Nothing is sent: the user sends it on the laptop (the user's decision, 2026-12-20: a
  «Отправить» from the phone maybe later). The answers are the laptop's browser's own (its IndexedDB), as the phone's list.
- Disputing a text: a long press selects it, «✍ Не согласен» under it opens the form.
- Not on the phone: «Продолжить в Claude», «Разобрать фидбек», the user's own score, the folder (📂), opening files on the laptop, the path to copy.

## Updates
`npm run build:web` (or `build:win`) is enough: the pages are read anew (no-cache), their scripts are named by content.
No «⟳ Обновить» there (`build.json` names no page), but in the banner of a page that broke, where it reloads the page. The companion is restarted only for its own changes.
