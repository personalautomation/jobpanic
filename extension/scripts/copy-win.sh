#!/usr/bin/env bash
# Copies the build to the companion's root folder (the settings' own, else <Windows profile>\Downloads\JobPanic or JOBPANIC_ROOT_DIR), into
# extension\, where Chrome loads it unpacked. The folder is worked out by companion/src/config.ts, in this shell's environment.
set -euo pipefail
# The root folder set in the extension's settings (kept by the companion, ~/.config/jobpanic/settings.json) wins.
root="$(node -e "
const fs = require('fs'), os = require('os');
let set = '';
try { set = (JSON.parse(fs.readFileSync(os.homedir() + '/.config/jobpanic/settings.json', 'utf8')).rootDir || '').trim(); } catch {}
import('../companion/src/config.ts').then((m) => console.log(set ? m.toLinuxPath(set) : m.DEFAULT_ROOT_DIR));
")"
rm -rf "$root/extension"
mkdir -p "$root"
cp -r .output/chrome-mv3 "$root/extension"
echo "Copied to $root/extension"
