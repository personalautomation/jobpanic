# Updating the extension without disturbing the user (the user's decision, 2026-12-27)

Before, `build:win` replaced the files under the running extension: every page opened after it was new while the background was
old, and they refused each other (663 errors in the log of December 2026) until "⟳ Update", which closed every page.

1. **A build waits.** `extension/scripts/copy-win.sh` puts it into `<root>\extension-next`; Chrome's `<root>\extension` stays as it
   is (only the very first build goes right there). `POST /extension/next` (companion/src/extension-update.ts) names the build
   waiting for an extension whose own `build.json` has the build id asked about: one loaded from another folder (the test
   Chrome) is offered none. `POST /extension/apply` puts it in place: new files, those no longer in it removed, `build.json` last.
   The companion off: no update, the old version goes on. A build that changed only a script put into sites (`form-recorder.js`,
   `form-prep.js`) goes in at once, without a reload (`latestBuild`).
2. **"⟳ Update"** (`lib/BuildBadge.tsx`) applies it, then reloads the page (only its code changed) or the extension. For the
   extension it waits until the background's long work ends (`isBusy`, lib/unfinished.ts); a second click does not wait. The banner of a page that broke has the button
   with nothing waiting too (`always`): there it only reloads.
3. **By itself** (`updateQuietly`, lib/update.ts): the background's 10-minute timer applies it when no page and no side panel of
   the extension is open and nothing is at work.
4. **What comes back** (`reloadExtension`, `restorePlace`): the extension's tabs, at their places (one alone in its window: as a tab of another window), and storage.session (holds,
   where a vacancy was opened from). What was typed in a page and not saved does not, nor a side panel: Chrome opens one only
   on a click on the icon, which shows the analysis from the memory.

A zip unpacked over the folder (no companion, or no `extension-next`) works as before: the page sees the new `build.json`.

So the extension can stay older than the companion for hours: a changed route of the companion must go on answering the extension before it.
