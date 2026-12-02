#!/usr/bin/env bash
# Copies the build to the companion's root folder (<Windows profile>\Downloads\JobPanic, or JOBPANIC_ROOT_DIR), into
# extension\, where Chrome loads it unpacked. The folder is worked out by companion/src/config.ts, in this shell's environment.
set -euo pipefail
root="$(node -e "import('../companion/src/config.ts').then((m) => console.log(m.DEFAULT_ROOT_DIR))")"
rm -rf "$root/extension"
mkdir -p "$root"
cp -r .output/chrome-mv3 "$root/extension"
echo "Copied to $root/extension"
