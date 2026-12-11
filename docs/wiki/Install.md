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

1. Install WSL with Ubuntu (`wsl --install` in PowerShell) and, in Ubuntu, Node 22.18 or newer (it runs the TypeScript sources itself). For the subscription also
   install Claude Code and log in (`claude`).
2. Download `jobpanic-companion-<version>.zip` from the [releases](https://github.com/personalautomation/jobpanic/releases)
   (or `git clone https://github.com/personalautomation/jobpanic`), unzip it in your Ubuntu home.
3. In the unzipped folder: `npm install`, then `cd companion && npm install && npm run service:install`. The companion now
   runs as a user service on `http://localhost:7878` (logs: `npm run service:logs`).
4. Install the extension as in way 1 (or build it: `cd extension && npm install && npm run build:win`, which puts it into
   `C:\Users\<you>\Downloads\JobPanic\extension`).
5. In the wizard choose the key or **Subscription**, check the companion. Put each master resume into its folder:
   `Downloads\JobPanic\masterCV\<template folder>\` (one `.docx` in each).
6. The Gmail check runs Claude Code in WSL with your Claude's Gmail connector: Claude Code must be logged in with your
   claude.ai account (the connector is not there with a Console API key), even when the extension uses an API key.
7. Telegram (optional) needs its bridge built once: `companion/tg-bridge/build.sh` (apt packages and 20–40 minutes, see
   [docs/telegram.md](https://github.com/personalautomation/jobpanic/blob/main/docs/telegram.md)); then log in on the settings' Access tab.

The companion lets only this extension in: the first extension that calls it is remembered
(`~/.config/jobpanic/allowed-origins.json`; delete the file to pin another one).

## 3. Companion on Windows without WSL

Planned. macOS and Linux will not get the companion (the resume needs Word).

## Updates

Download the new zip and replace the folder's content (or `git pull` and build again); the panel then shows
**⟳ Update**. The companion: replace its files and `systemctl --user restart jobpanic-companion`.
