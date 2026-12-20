# The phone's own app (Android; the user's decisions, 2026-12-20)

Why: the web app (docs/mobile.md) cannot touch another site's page, so an application form on the phone was answers to
copy; and a phone without Tailscale showed only "cannot connect to the site". The app is optional: the web app works
without it, as before.

## What it is (`android/`, Kotlin, no libraries)
- **The icon** (`LaunchActivity`): the companion's address (asked once; at first the one `build.sh` found with
  `tailscale status`), then why the laptop cannot be reached, as the web app says it (lib/companion.ts, web/static/sw.js),
  but surely: no VPN on the phone (Android says so) → «Открыть Tailscale»; `/health` silent → the laptop asleep or off;
  502 from `tailscale serve` → the companion off. Reached: the web app installed from the companion opened as it is
  (Chrome hands it its address). While the form filling is off, it says so first, with the accessibility settings.
- **✍ over Chrome** (`FillService`, an accessibility service the user turns on): a tap fills the form on the page in
  with the answers the laptop's browser prepared (docs/forms.md, `/form-preps/list`): which vacancy, pessimistic, as
  the matching of letters: of the vacancies with a form on the page's host (the address bar shows only the host, and a
  shared ATS host serves many companies) only those whose answered questions are mostly (60%) on the page (`covers`);
  of them the one «Открыть форму ↗» opened in the last 6 hours (`FillLinkActivity`, below), else the only one;
  otherwise it asks to open the form from JobPanic. The page is what Chrome shows to accessibility, in document order;
  `Filler.kt` (`plan`, tested on the JVM) finds each question's text after the one before, then its input (text set
  when empty; only right after its question, so a question missed on the page lends its input to none) or its
  options (clicked, by `pickOption`'s rules) before the next question found. An error is said, never a crash (the
  service would stop with it). Lists that open
  (select, combobox), files (the resume) and questions not found are the user's: the toast names them. Nothing that
  sends is pressed. A long press sends the page's nodes to the companion (`/android/dump`, the temp folder's
  `jobpanic-android-dump.json`, the last only): read it when a field was missed.
- **«Открыть форму ↗»** of the web app on Android is `intent://fill?id&url…;package=io.github.personalautomation.jobpanic;S.browser_fallback_url=<form>`
  (`formLink` in FormsLine.tsx): with the app, `FillLinkActivity` keeps the analysis and opens the form in Chrome;
  without it Chrome opens the form itself.

## Why not the web app inside the app (TWA)
A Trusted Web Activity shows the site full screen only when Google's servers read its `assetlinks.json`; the companion
is on the tailnet only, so it would show an address bar. The user's domain could carry the pages (static, public) with
the data still through Tailscale: a larger change (CORS, Chrome's local network access, the phone's storage moving to
another origin), kept for later (the user's hint, 2026-12-20: not ruled out).

## Next (planned, not built): a browser of its own (WebView)
What it would remove of the web app's limits: no `/proxy` (the phone fetches other sites itself); the vacancy's page
loaded for real (scripts, the user's LinkedIn login) and read by the extension's own `capturePage`; any employer's site
shown (no frame refused); the form filled in by the extension's own code (`form-scan`, `form-fill`) instead of labels;
the resume put into the file field by the app (it answers the file chooser). Against it: Google's sign-in refuses
WebViews (such forms stay in Chrome with ✍), bot checks may ask more, a login per site inside the app, and the
extension's API (`web/browser.ts`) to bridge.

## Build and install
`android/build.sh` (once: the JDK 17, the Android SDK in `~/Android/Sdk` and Gradle in `~/opt`; it makes the signing key
`~/.config/jobpanic/android.jks`, its password beside it, and `android/local.properties`, both out of git; an update must
be signed by the same key). It runs the tests and builds `app-release.apk`; the companion serves it at
`https://<node>.ts.net:7878/app/jobpanic.apk` (the phone only). On the phone: download, allow installing from Chrome,
on Android 13+ allow "restricted settings" for it (App info → ⋮), then Accessibility → «JobPanic: заполнение форм».
The language is the phone's (values/, values-ru/).
