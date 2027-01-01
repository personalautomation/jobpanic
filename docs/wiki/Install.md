# Install

[Русский](Установка)

Pick one of the ways below. Each later one adds to the one before.

| | Extension only | Extension + companion in WSL | Companion on Windows without WSL |
|---|---|---|---|
| Analysis of a vacancy, the chat, the history, the marks | ✓ (API key) | ✓ (API key or Claude subscription) | not yet |
| Resume tailored in Word, application folders | — | ✓ | not yet |
| Gmail check of the letters, Telegram | — | ✓ | not yet |
| Systems | Chrome on Windows, macOS, Linux | Windows 10/11 with WSL (Ubuntu) and Word | planned |

## 1. Extension only

1. Get an Anthropic API key at [console.anthropic.com](https://console.anthropic.com).
2. Download `jobpanic-extension-<version>.zip` from the [releases](https://github.com/personalautomation/jobpanic/releases)
   and unzip it into a folder you keep (Chrome loads it from there).
3. Open `chrome://extensions`, turn on **Developer mode**, press **Load unpacked** and pick that folder.
4. The setup wizard opens: choose **Anthropic API (key)** and paste the key, write your profile, your questions and your
   resumes. Then see the [quick start](Quick-start#english).

Without the companion the resume, Word, Gmail and Telegram buttons stay unavailable; everything else works.

## 2. Extension and the companion in WSL (Windows)

1. Install WSL with Ubuntu (`wsl --install` in PowerShell) and, in Ubuntu, Node 22.18 or newer (it runs the TypeScript sources itself). Also install
   Claude Code: for the subscription log in (`claude`); with an API key only “Continue in Claude” needs it.
2. Download `jobpanic-companion-<version>.zip` from the [releases](https://github.com/personalautomation/jobpanic/releases)
   (or `git clone https://github.com/personalautomation/jobpanic`), unzip it in your Ubuntu home.
3. In the unzipped folder: `npm install`, then `cd companion && npm install && npm run service:install`. The companion now
   runs as a user service on `http://localhost:7878` (logs: `npm run service:logs`).
4. Install the extension as in way 1 (or build it: `cd extension && npm install && npm run build:win`, which puts it into
   `C:\Users\<you>\Downloads\JobPanic\extension`).
5. In the wizard choose the key or **Subscription**, check the companion. Put each master resume into its folder:
   `Downloads\JobPanic\masterCV\<template folder>\` (one `.docx` in each).
6. Gmail (optional). With an API key: connect it on the settings' Access tab with a Google client of your own (the steps are there).
   With the subscription: the check runs Claude Code in WSL with your Claude's Gmail connector, logged in with your claude.ai account.
7. Telegram (optional) needs its bridge built once: `companion/tg-bridge/build.sh` (apt packages and 20–40 minutes, see
   [docs/telegram.md](https://github.com/personalautomation/jobpanic/blob/main/docs/telegram.md)); then log in on the settings' Access tab.

The companion lets only this extension in (its id is fixed by the manifest; another build's id can be added to
`~/.config/jobpanic/allowed-origins.json`).

## 3. Companion on Windows without WSL

Planned. macOS and Linux will not get the companion (the resume needs Word).

## 4. On the phone (Android, with the companion)
The extension's pages on your phone, through your own [Tailscale](https://tailscale.com) network (the computer stays on, the companion runs):
1. Install Tailscale on the computer (in WSL) and on the phone, signed in to the same account; turn on HTTPS certificates in Tailscale's admin console (DNS → HTTPS).
2. In WSL: `cd ~/jobpanic/extension && npm run build:web`, then `tailscale serve --bg --https=7878 http://127.0.0.1:7878`.
3. On the phone, open `https://<computer>.<tailnet>.ts.net:7878/` in Chrome, then ⋮ → "Add to Home screen". The first login that opens it is the only one let in (`~/.config/jobpanic/phone.json`).
4. A vacancy: "Share" in LinkedIn or Chrome → JobPanic. When LinkedIn does not give the page, select the vacancy's text and share it.
On the phone Word and Explorer do not open: the resume's changes and files (.docx, PDF) are on the vacancy's page. A form's prepared answers can be copied one by one, or «💻 Fill in on the laptop» opens the form in Chrome on the computer with the required fields, the pay, the address, the start date, the phone with its country code, education, gender, orientation, race and veteran status filled in (the others have a button “✍ Insert”), to send there. Details: `docs/mobile.md`.

Optional, the phone's own app (fills the forms in Chrome on the phone, and says when Tailscale is off): build it on the computer with `android/build.sh` (it needs the JDK 17 and the Android SDK: `docs/android.md`), then on the phone open `https://<computer>.<tailnet>.ts.net:7878/app/jobpanic.apk`, allow Chrome to install it, on Android 13+ allow its restricted settings (App info → ⋮), and turn on Accessibility → "JobPanic: fill in forms". Open a form with «Open the form ↗» and tap ✍.

## Updates

Download the new zip and replace the folder's content (or `git pull` and build again); the panel then shows
**⟳ Update**. The companion: replace its files and `systemctl --user restart jobpanic-companion`; do it before building
the extension: a build you make waits in `extension-next` until the running companion puts it in place.
